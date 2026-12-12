package `in`.samtravels.app

import android.content.Context
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import kotlinx.coroutines.runBlocking
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

/**
 * Exercises the production Room batch transaction at the feature-event/chain-head
 * boundary. A SQLite trigger fails the second insert so the first insert must roll
 * back durably, not merely disappear from an in-memory view.
 */
@RunWith(AndroidJUnit4::class)
class RoomFeatureBatchAtomicRollbackTest {
    private fun envelope(id: String, data: JSONObject, now: String): JSONObject =
        JSONObject()
            .put("id", id)
            .put("schemaVersion", 1)
            .put("createdAt", now)
            .put("updatedAt", now)
            .put("source", "android")
            .put("revision", 1)
            .put("data", data)

    private fun database(context: Context, name: String): LocalDatabase =
        Room.databaseBuilder(context, LocalDatabase::class.java, name)
            .allowMainThreadQueries()
            .build()

    @Test
    fun complianceOverlapReviewAndChainHeadRollbackTogetherAcrossReopen() = runBlocking {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val name = "compliance-overlap-batch-rollback.db"
        context.deleteDatabase(name)
        val now = "2026-12-12T10:00:00.000Z"
        val firstId = "feature:compliance:policy-a"
        val secondId = "feature:compliance:policy-b"
        val eventId = "compliance-overlap-review:room-atomic-failure"
        val overlapKey = "$firstId|$secondId|2026-12-01|2026-12-31"
        val headId = "compliance-overlap-review-head:" +
            java.net.URLEncoder.encode(overlapKey, "UTF-8")
        val baselineFirst = envelope(firstId, JSONObject()
            .put("schemaVersion", 1).put("vehicleId", "vehicle-one")
            .put("complianceName", "Acceptance insurance")
            .put("validFrom", "2026-12-01").put("validTo", "2026-12-31"), now)
        val baselineSecond = envelope(secondId, JSONObject()
            .put("schemaVersion", 1).put("vehicleId", "vehicle-one")
            .put("complianceName", "Acceptance insurance")
            .put("validFrom", "2026-12-01").put("validTo", "2026-12-31"), now)
        val event = envelope(eventId, JSONObject()
            .put("schemaVersion", 1)
            .put("eventId", eventId)
            .put("sourceRecords", JSONArray()
                .put(JSONObject().put("recordId", firstId).put("recordRevision", 1))
                .put(JSONObject().put("recordId", secondId).put("recordRevision", 1)))
            .put("from", "2026-12-01").put("to", "2026-12-31")
            .put("decision", "confirmed").put("decisionRevision", 1)
            .put("actor", JSONObject().put("role", "business").put("actorId", "business"))
            .put("rationale", "Room atomic rollback regression")
            .put("recordedAt", now), now)
        val head = envelope(headId, JSONObject()
            .put("schemaVersion", 1).put("overlapKey", overlapKey)
            .put("decisionRevision", 1).put("headEventId", eventId), now)

        var db = database(context, name)
        try {
            db.records().put(StoredRecord(firstId, baselineFirst.toString(), 1, now))
            db.records().put(StoredRecord(secondId, baselineSecond.toString(), 1, now))
            db.openHelper.writableDatabase.execSQL(
                "CREATE TRIGGER fail_overlap_head BEFORE INSERT ON records " +
                    "WHEN NEW.id = '$headId' BEGIN " +
                    "SELECT RAISE(ABORT, 'injected_overlap_head_write_failure'); END",
            )
            val failure = runCatching {
                commitFeatureUpgradeBatch(
                    db,
                    JSONArray().put(event).put(head),
                    JSONArray(),
                    JSONObject().put(eventId, -1).put(headId, -1),
                )
            }.exceptionOrNull()
            assertTrue("Chain-head write must fail after the review event insert", failure != null)
            db.openHelper.writableDatabase.execSQL("DROP TRIGGER fail_overlap_head")
        } finally {
            db.close()
        }

        db = database(context, name)
        try {
            assertNull("Append-only review event must roll back after database reopen", db.records().get(eventId))
            assertNull("Chain head must remain absent after database reopen", db.records().get(headId))
            assertEquals(baselineFirst.toString(), db.records().get(firstId)!!.json)
            assertEquals(baselineSecond.toString(), db.records().get(secondId)!!.json)
        } finally {
            db.close()
            context.deleteDatabase(name)
        }
    }

    @Test
    fun historicalCorrectionAndChainHeadRollbackTogetherAndPreserveTargetAcrossReopen() = runBlocking {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val name = "historical-correction-batch-rollback.db"
        context.deleteDatabase(name)
        val now = "2026-12-12T10:00:00.000Z"
        val vehicleId = "feature:vehicle:MH01AB1234"
        val targetId = "feature:maintenance:expense:room-atomic-target"
        val correctionId = "historical-correction:room-atomic-failure"
        val chainId = "historical-correction-chain:" +
            java.net.URLEncoder.encode(targetId, "UTF-8")
        val vehicle = envelope(vehicleId, JSONObject()
            .put("schemaVersion", 1).put("registrationNumber", "MH01AB1234")
            .put("make", "Tata").put("model", "Ace").put("vehicleType", "LCV")
            .put("fuelType", "CNG").put("yearOfManufacture", 2022)
            .put("ownership", "Owned").put("lifecycleState", "active"), now)
        val target = envelope(targetId, JSONObject()
            .put("schemaVersion", 1).put("kind", "expense")
            .put("vehicleId", vehicleId).put("expenseDate", "2026-11-01")
            .put("expenseName", "Tyre repair").put("description", "Receipt amount")
            .put("amountPaise", 10000L), now)
        val correction = envelope(correctionId, JSONObject()
            .put("schemaVersion", 1)
            .put("correctionId", "room-atomic-failure")
            .put("targetRecordId", targetId).put("targetRecordRevision", 1)
            .put("featureId", "maintenance").put("chainRevision", 1)
            .put("fieldPath", "amountPaise").put("beforeValue", 10000L)
            .put("afterValue", 12500L)
            .put("reason", "Receipt amount was entered incorrectly")
            .put("actor", JSONObject().put("role", "driver").put("actorId", "driver-room"))
            .put("recordedAt", now).put("businessEffectiveDate", "2026-11-01"), now)
        val head = envelope(chainId, JSONObject()
            .put("schemaVersion", 1).put("targetRecordId", targetId)
            .put("chainRevision", 1).put("headCorrectionId", "room-atomic-failure"), now)

        var db = database(context, name)
        try {
            db.records().put(StoredRecord(vehicleId, vehicle.toString(), 1, now))
            db.records().put(StoredRecord(targetId, target.toString(), 1, now))
            db.openHelper.writableDatabase.execSQL(
                "CREATE TRIGGER fail_correction_head BEFORE INSERT ON records " +
                    "WHEN NEW.id = '$chainId' BEGIN " +
                    "SELECT RAISE(ABORT, 'injected_correction_head_write_failure'); END",
            )
            val failure = runCatching {
                commitFeatureUpgradeBatch(
                    db,
                    JSONArray().put(correction).put(head),
                    JSONArray(),
                    JSONObject().put(correctionId, -1).put(chainId, -1),
                )
            }.exceptionOrNull()
            assertTrue("Chain-head write must fail after the correction event insert", failure != null)
            db.openHelper.writableDatabase.execSQL("DROP TRIGGER fail_correction_head")
        } finally {
            db.close()
        }

        db = database(context, name)
        try {
            assertNull("Append-only correction must roll back after database reopen", db.records().get(correctionId))
            assertNull("Correction chain head must remain absent after database reopen", db.records().get(chainId))
            assertEquals("Original target envelope must remain byte-for-byte unchanged",
                target.toString(), db.records().get(targetId)!!.json)
            assertEquals("Vehicle prerequisite remains unchanged",
                vehicle.toString(), db.records().get(vehicleId)!!.json)
        } finally {
            db.close()
            context.deleteDatabase(name)
        }
    }
}
