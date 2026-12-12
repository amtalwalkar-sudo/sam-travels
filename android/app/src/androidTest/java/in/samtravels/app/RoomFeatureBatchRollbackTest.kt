package `in`.samtravels.app

import android.content.Context
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import kotlinx.coroutines.runBlocking
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class RoomFeatureBatchRollbackTest {
    @Test fun twoRecordBatchFailureRollsBackEveryWriteAcrossReopen() = runBlocking {
        assertBatchRollbackAcrossReopen("two-record", listOf("batch-two-first", "batch-two-second"))
    }

    @Test fun threeRecordBatchFailureRollsBackEveryWriteAcrossReopen() = runBlocking {
        assertBatchRollbackAcrossReopen(
            "three-record",
            listOf("batch-three-first", "batch-three-second", "batch-three-third"),
        )
    }

    private suspend fun assertBatchRollbackAcrossReopen(label: String, ids: List<String>) {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val databaseName = "feature-batch-rollback-$label.db"
        context.deleteDatabase(databaseName)
        val builder = Room.databaseBuilder(context, LocalDatabase::class.java, databaseName)
            .addMigrations(LocalDatabase.MIGRATION_1_2, LocalDatabase.MIGRATION_2_3)
            .allowMainThreadQueries()
        var db = builder.build()
        val now = java.time.Instant.now().toString()
        val failingId = ids.last()
        val triggerName = "fail_feature_batch_${label.replace('-', '_')}"
        try {
            val records = JSONArray()
            val expectedRevisions = JSONObject()
            ids.forEachIndexed { index, id ->
                records.put(
                    JSONObject()
                        .put("id", id)
                        .put("schemaVersion", 1)
                        .put("createdAt", now)
                        .put("updatedAt", now)
                        .put("source", "android-test")
                        .put("revision", 1)
                        .put("data", JSONObject().put("schemaVersion", 1).put("ordinal", index + 1)),
                )
                expectedRevisions.put(id, -1)
            }
            db.openHelper.writableDatabase.execSQL(
                "CREATE TRIGGER $triggerName BEFORE INSERT ON records " +
                    "WHEN NEW.id = '$failingId' " +
                    "BEGIN SELECT RAISE(ABORT, 'injected_feature_batch_write_failure'); END",
            )

            val failure = runCatching {
                commitFeatureUpgradeBatch(db, records, JSONArray(), expectedRevisions)
            }.exceptionOrNull()
            assertTrue(
                "the injected $label write must be the failure",
                failure?.let { error ->
                    generateSequence(error) { it.cause }
                        .any { it.message?.contains("injected_feature_batch_write_failure") == true }
                } == true,
            )

            db.openHelper.writableDatabase.execSQL("DROP TRIGGER $triggerName")
            ids.forEach { id ->
                assertNull("failed $label batch must not retain $id", db.records().get(id))
            }

            db.close()
            db = builder.build()
            ids.forEach { id ->
                assertNull("failed $label batch must remain absent after reopen: $id", db.records().get(id))
            }
        } finally {
            db.close()
            context.deleteDatabase(databaseName)
        }
    }
}
