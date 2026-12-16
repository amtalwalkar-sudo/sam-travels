package `in`.samtravels.app

import android.content.Context
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class TimelineEnrichmentReconciliationRecoveryTest {
    private val timestamp = "2026-11-08T03:00:00.000Z"

    private fun legacyEnvelope(id: String, eventId: String, updatedAt: String): StoredRecord {
        val json = JSONObject()
            .put("id", id).put("schemaVersion", 1)
            .put("createdAt", updatedAt).put("updatedAt", updatedAt)
            .put("source", "integration").put("revision", 1)
            .put("data", JSONObject().put("eventId", eventId)
                .put("latitude", 19.076).put("longitude", 72.8777)
                .put("status", "network_disabled").put("provider", "geoapify").put("attempts", 1))
        return StoredRecord(id, json.toString(), 1, updatedAt)
    }

    @Test fun eventLocationQueueRecoversPartialBatchAfterRoomReopenAndRetry() {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val databaseName = "timeline-enrichment-partial-queue-recovery.db"
        context.deleteDatabase(databaseName)
        val builder = Room.databaseBuilder(context, LocalDatabase::class.java, databaseName)
            .addMigrations(LocalDatabase.MIGRATION_1_2, LocalDatabase.MIGRATION_2_3)
            .allowMainThreadQueries()
        var database = builder.build()
        try {
            for (id in listOf("event-a", "event-b")) {
                val event = JSONObject()
                    .put("eventId", id)
                    .put("command", JSONObject().put("eventType", "trip_create"))
                    .put("gps", JSONObject().put("latitude", 19.076).put("longitude", 72.8777)
                        .put("horizontalAccuracyM", 8.0).put("fixAt", timestamp).put("provider", "gps"))
                    .put("committedAt", timestamp)
                database.logBookEvents().put(LogBookEventRecord(id, event.toString(), 1, timestamp))
            }
            database.openHelper.writableDatabase.execSQL(
                "CREATE TRIGGER fail_second_timeline_enqueue BEFORE INSERT ON records " +
                    "WHEN NEW.id = 'timeline-enrichment:event-b' " +
                    "BEGIN SELECT RAISE(ABORT, 'injected_second_timeline_enqueue_failure'); END",
            )
            val store = TimelineEnrichmentStore(database)
            val failure = runCatching { store.enqueueDriverEventLocations() }.exceptionOrNull()
            assertTrue("the second independent queue insert must fail", failure != null)
            database.openHelper.writableDatabase.execSQL("DROP TRIGGER fail_second_timeline_enqueue")

            assertTrue(store.getRecord("timeline-enrichment:event-a") != null)
            assertTrue(store.getRecord("timeline-enrichment:event-b") == null)
            val first = JSONObject(store.getRecord("timeline-enrichment:event-a")!!.json)
            assertEquals(1, first.getInt("revision"))
            assertEquals("pending", first.getJSONObject("data").getString("status"))
            database.close()
            database = builder.build()
            val reopenedStore = TimelineEnrichmentStore(database)
            assertTrue(reopenedStore.getRecord("timeline-enrichment:event-a") != null)
            assertTrue(reopenedStore.getRecord("timeline-enrichment:event-b") == null)

            assertEquals(1, reopenedStore.enqueueDriverEventLocations())
            assertEquals(2, database.records().list().count { it.id.startsWith("timeline-enrichment:event-") })
            assertEquals(1, JSONObject(reopenedStore.getRecord("timeline-enrichment:event-a")!!.json).getInt("revision"))
            assertEquals(1, JSONObject(reopenedStore.getRecord("timeline-enrichment:event-b")!!.json).getInt("revision"))
            assertEquals(0, reopenedStore.enqueueDriverEventLocations())
        } finally {
            database.close()
            context.deleteDatabase(databaseName)
        }
    }

    @Test fun legacyTimelineRowNormalizationRecoversAfterPartialBatchFailureAndReopen() {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val databaseName = "timeline-enrichment-partial-normalization-recovery.db"
        context.deleteDatabase(databaseName)
        val builder = Room.databaseBuilder(context, LocalDatabase::class.java, databaseName)
            .addMigrations(LocalDatabase.MIGRATION_1_2, LocalDatabase.MIGRATION_2_3)
            .allowMainThreadQueries()
        var database = builder.build()
        try {
            val older = "2026-11-08T02:00:00.000Z"
            val newer = "2026-11-08T03:00:00.000Z"
            database.records().put(legacyEnvelope("timeline-enrichment:legacy-a", "legacy-a", older))
            database.records().put(legacyEnvelope("timeline-enrichment:legacy-b", "legacy-b", newer))
            database.openHelper.writableDatabase.execSQL(
                "CREATE TRIGGER fail_second_timeline_normalization BEFORE INSERT ON records " +
                    "WHEN NEW.id = 'timeline-enrichment:legacy-a' " +
                    "BEGIN SELECT RAISE(ABORT, 'injected_second_timeline_normalization_failure'); END",
            )
            val store = TimelineEnrichmentStore(database)
            val failure = runCatching { store.normalizeLegacyNetworkDisabledRows() }.exceptionOrNull()
            assertTrue("the second independent legacy-row update must fail", failure != null)
            database.openHelper.writableDatabase.execSQL("DROP TRIGGER fail_second_timeline_normalization")

            val newerAfterFailure = JSONObject(store.getRecord("timeline-enrichment:legacy-b")!!.json)
            assertEquals("pending", newerAfterFailure.getJSONObject("data").getString("status"))
            val olderAfterFailure = JSONObject(store.getRecord("timeline-enrichment:legacy-a")!!.json)
            assertEquals("network_disabled", olderAfterFailure.getJSONObject("data").getString("status"))
            database.close()
            database = builder.build()

            val reopenedStore = TimelineEnrichmentStore(database)
            assertEquals("pending", JSONObject(reopenedStore.getRecord("timeline-enrichment:legacy-b")!!.json)
                .getJSONObject("data").getString("status"))
            assertEquals("network_disabled", JSONObject(reopenedStore.getRecord("timeline-enrichment:legacy-a")!!.json)
                .getJSONObject("data").getString("status"))
            assertEquals(1, reopenedStore.normalizeLegacyNetworkDisabledRows())
            assertEquals("pending", JSONObject(reopenedStore.getRecord("timeline-enrichment:legacy-a")!!.json)
                .getJSONObject("data").getString("status"))
            assertEquals(0, reopenedStore.normalizeLegacyNetworkDisabledRows())
        } finally {
            database.close()
            context.deleteDatabase(databaseName)
        }
    }
}
