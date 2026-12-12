package `in`.samtravels.app

import android.content.Context
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import kotlinx.coroutines.runBlocking
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

/**
 * Exercises the Room batch path used by FeatureRecordService's durable operation
 * receipt. The target record is written before its receipt; aborting the receipt
 * write must roll back the target create/update across a database reopen.
 */
@RunWith(AndroidJUnit4::class)
class RoomFeatureRecordOperationReceiptAtomicityTest {
    private fun envelope(
        id: String,
        revision: Int,
        data: JSONObject,
        now: String,
    ): JSONObject = JSONObject()
        .put("id", id)
        .put("schemaVersion", 1)
        .put("createdAt", now)
        .put("updatedAt", now)
        .put("source", "android")
        .put("revision", revision)
        .put("data", data)

    private fun database(context: Context, name: String): LocalDatabase =
        Room.databaseBuilder(context, LocalDatabase::class.java, name)
            .allowMainThreadQueries()
            .build()

    private fun receipt(
        operationId: String,
        fingerprint: String,
        action: String,
        targetId: String,
        result: JSONObject,
        now: String,
    ): JSONObject {
        val receiptId = "__sam_travels_feature_operation__:$operationId"
        return envelope(
            receiptId,
            1,
            JSONObject()
                .put("schemaVersion", 1)
                .put("kind", "feature_record_operation_receipt")
                .put("operationId", operationId)
                .put("payloadFingerprint", fingerprint)
                .put("action", action)
                .put("targetRecordId", targetId)
                .put("result", result),
            now,
        )
    }

    @Test
    fun featureRecordCreateAndOperationReceiptRollbackTogetherAcrossReopenAndRetry() = runBlocking {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val name = "feature-record-create-receipt-atomicity.db"
        context.deleteDatabase(name)
        val now = "2026-12-12T10:00:00.000Z"
        val targetId = "feature:vehicle:RECEIPT001"
        val operationId = "room-create-receipt-001"
        val receiptId = "__sam_travels_feature_operation__:$operationId"
        val target = envelope(
            targetId, 1,
            JSONObject().put("schemaVersion", 1).put("registrationNumber", "RECEIPT001"),
            now,
        )
        val receipt = receipt(operationId, "fingerprint-create-001", "create", targetId, target, now)

        var db = database(context, name)
        try {
            db.openHelper.writableDatabase.execSQL(
                "CREATE TRIGGER fail_feature_create_receipt BEFORE INSERT ON records " +
                    "WHEN NEW.id = '$receiptId' BEGIN " +
                    "SELECT RAISE(ABORT, 'injected_feature_create_receipt_failure'); END",
            )
            val failure = runCatching {
                commitFeatureUpgradeBatch(
                    db,
                    JSONArray().put(target).put(receipt),
                    JSONArray(),
                    JSONObject().put(targetId, -1).put(receiptId, -1),
                )
            }.exceptionOrNull()
            assertTrue("Receipt insert must fail after the target create", failure != null)
            db.openHelper.writableDatabase.execSQL("DROP TRIGGER fail_feature_create_receipt")
        } finally {
            db.close()
        }

        db = database(context, name)
        try {
            assertNull("Created feature record must roll back after reopen", db.records().get(targetId))
            assertNull("Operation receipt must roll back after reopen", db.records().get(receiptId))

            assertTrue(
                "The identical create operation must be retryable after rollback",
                commitFeatureUpgradeBatch(
                    db,
                    JSONArray().put(target).put(receipt),
                    JSONArray(),
                    JSONObject().put(targetId, -1).put(receiptId, -1),
                ),
            )
            assertEquals(target.toString(), db.records().get(targetId)!!.json)
            assertEquals(receipt.toString(), db.records().get(receiptId)!!.json)
            assertFalse(
                "A repeated batch cannot create a second effect",
                commitFeatureUpgradeBatch(
                    db,
                    JSONArray().put(target).put(receipt),
                    JSONArray(),
                    JSONObject().put(targetId, -1).put(receiptId, -1),
                ),
            )
            assertEquals(target.toString(), db.records().get(targetId)!!.json)
            assertEquals(receipt.toString(), db.records().get(receiptId)!!.json)
        } finally {
            db.close()
            context.deleteDatabase(name)
        }
    }

    @Test
    fun featureRecordUpdateAndOperationReceiptRollbackTogetherAcrossReopenAndRetry() = runBlocking {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val name = "feature-record-update-receipt-atomicity.db"
        context.deleteDatabase(name)
        val now = "2026-12-12T10:00:00.000Z"
        val targetId = "feature:vehicle:RECEIPT002"
        val operationId = "room-update-receipt-002"
        val receiptId = "__sam_travels_feature_operation__:$operationId"
        val original = envelope(
            targetId, 1,
            JSONObject().put("schemaVersion", 1).put("registrationNumber", "RECEIPT002")
                .put("make", "Original"),
            now,
        )
        val updated = envelope(
            targetId, 2,
            JSONObject().put("schemaVersion", 1).put("registrationNumber", "RECEIPT002")
                .put("make", "Corrected"),
            now,
        )
        val receipt = receipt(operationId, "fingerprint-update-002", "update", targetId, updated, now)

        var db = database(context, name)
        try {
            db.records().put(StoredRecord(targetId, original.toString(), 1, now))
            db.openHelper.writableDatabase.execSQL(
                "CREATE TRIGGER fail_feature_update_receipt BEFORE INSERT ON records " +
                    "WHEN NEW.id = '$receiptId' BEGIN " +
                    "SELECT RAISE(ABORT, 'injected_feature_update_receipt_failure'); END",
            )
            val failure = runCatching {
                commitFeatureUpgradeBatch(
                    db,
                    JSONArray().put(updated).put(receipt),
                    JSONArray(),
                    JSONObject().put(targetId, 1).put(receiptId, -1),
                )
            }.exceptionOrNull()
            assertTrue("Receipt insert must fail after the target update", failure != null)
            db.openHelper.writableDatabase.execSQL("DROP TRIGGER fail_feature_update_receipt")
        } finally {
            db.close()
        }

        db = database(context, name)
        try {
            assertEquals("Failed update must preserve the original target after reopen",
                original.toString(), db.records().get(targetId)!!.json)
            assertNull("Failed update must not leave an operation receipt", db.records().get(receiptId))

            assertTrue(
                "The identical update operation must be retryable after rollback",
                commitFeatureUpgradeBatch(
                    db,
                    JSONArray().put(updated).put(receipt),
                    JSONArray(),
                    JSONObject().put(targetId, 1).put(receiptId, -1),
                ),
            )
            assertEquals(updated.toString(), db.records().get(targetId)!!.json)
            assertEquals(receipt.toString(), db.records().get(receiptId)!!.json)
            assertFalse(
                "A repeated update batch cannot apply a second revision",
                commitFeatureUpgradeBatch(
                    db,
                    JSONArray().put(updated).put(receipt),
                    JSONArray(),
                    JSONObject().put(targetId, 1).put(receiptId, -1),
                ),
            )
            assertEquals(updated.toString(), db.records().get(targetId)!!.json)
            assertEquals(receipt.toString(), db.records().get(receiptId)!!.json)
        } finally {
            db.close()
            context.deleteDatabase(name)
        }
    }
}
