package `in`.samtravels.app

import android.content.Context
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Test

/** Cross-client recovery of durable pending form intents through the real Room adapter. */
class DriverWorkflowEnginePendingFormRecoveryTest {
    private val db = Room.inMemoryDatabaseBuilder(
        ApplicationProvider.getApplicationContext<Context>(), LocalDatabase::class.java,
    ).allowMainThreadQueries().build()
    private val workflow = DriverWorkflowEngine(db)

    @After fun closeDatabase() = db.close()

    private fun canonicalJson(value: Any?): String = when (value) {
        null, JSONObject.NULL -> "null"
        is JSONObject -> value.keys().asSequence().toList().sorted().joinToString(prefix = "{", postfix = "}") { key ->
            JSONObject.quote(key) + ":" + canonicalJson(value.get(key))
        }
        is org.json.JSONArray -> (0 until value.length()).joinToString(prefix = "[", postfix = "]") { index ->
            canonicalJson(value.get(index))
        }
        is String -> JSONObject.quote(value)
        is Number -> JSONObject.numberToString(value)
        is Boolean -> value.toString()
        else -> error("unsupported canonical test value")
    }

    private fun submissionFingerprint(formId: String, tripId: String, values: JSONObject): String =
        canonicalJson(JSONObject().put("formId", formId).put("formVersion", 1)
            .put("instanceId", tripId).put("action", "submit").put("values", values))

    @Test fun nativeRoomResumesTheExactPendingPwaCompletedTripSubmission() {
        val now = "2026-12-15T12:00:00.000Z"
        val tripId = "pwa-pending-completed-trip"
        val operationId = "pwa-pending-completed-operation"
        DriverWorkflowIdentityTestFixtures.seed(db, "pwa-pending-completed-driver")
        DriverCancellationFeeStore.createPendingCompletedRideObligation(db, tripId, "pwa-pending-completed-end", now, null)
        workflow.ensureTripFinancialDraft(tripId)
        val copyId = "__sam_travels_form_working_copy__:work.trip-completed-financials:$tripId"
        val row = db.records().get(copyId)!!
        val envelope = JSONObject(row.json)
        val copy = envelope.getJSONObject("data")
        val values = JSONObject().put("farePaise", 1250L).put("tripId", tripId)
        val fingerprint = submissionFingerprint("work.trip-completed-financials", tripId, values)
        copy.put("revision", 1).put("status", "pending").put("values", values)
            .put("operationId", operationId)
            .put("submission", JSONObject().put("action", "submit").put("payloadFingerprint", fingerprint)
                .put("submittedAt", now).put("values", values))
            .put("updatedAt", now)
        envelope.put("revision", envelope.optInt("revision") + 1).put("updatedAt", now).put("data", copy)
        db.records().put(StoredRecord(copyId, envelope.toString(), row.schemaVersion, now))

        val submitted = workflow.submitTripFinancialForm(tripId, JSONObject().put("farePaise", 1250L), 0)

        assertEquals("submitted", submitted.getJSONObject("data").getString("status"))
        assertEquals(operationId, submitted.getJSONObject("data").getString("operationId"))
        assertEquals(now, submitted.getJSONObject("data").getString("submittedAt"))
        val completedCopy = JSONObject(db.records().get(copyId)!!.json).getJSONObject("data")
        assertEquals("submitted", completedCopy.getString("status"))
        assertEquals(operationId, completedCopy.getString("operationId"))
        assertEquals(2, completedCopy.getInt("revision"))
        assertEquals(1, db.records().list().count { it.id == "work:trip-financial-continuation:$tripId" })
        val replay = workflow.submitTripFinancialForm(tripId, JSONObject().put("farePaise", 1250L), 0)
        assertEquals(now, replay.getJSONObject("data").getString("submittedAt"))
        assertEquals(operationId, replay.getJSONObject("data").getString("operationId"))
    }

    @Test fun nativeRoomResumesTheExactPendingPwaCancellationFeeSubmission() {
        val now = "2026-12-15T12:05:00.000Z"
        val tripId = "pwa-pending-cancellation-fee"
        val operationId = "pwa-pending-cancellation-operation"
        DriverWorkflowIdentityTestFixtures.seed(db, "pwa-pending-cancellation-driver")
        DriverCancellationFeeStore.createPendingObligation(
            db, tripId, "pwa-pending-cancellation-event", now,
            JSONObject().put("shiftId", "pwa-pending-shift").put("driverId", "pwa-pending-cancellation-driver")
                .put("assignmentId", "pwa-pending-assignment").put("vehicleId", "feature:vehicle:pwa-pending")
                .put("operationalDate", "2026-12-15"),
        )
        workflow.ensureCancellationFeeDraft(tripId)
        val copyId = "__sam_travels_form_working_copy__:work.trip-cancellation-fee:$tripId"
        val row = db.records().get(copyId)!!
        val envelope = JSONObject(row.json)
        val copy = envelope.getJSONObject("data")
        val values = JSONObject().put("cancellationFeePaise", 987L).put("tripId", tripId)
        val fingerprint = submissionFingerprint("work.trip-cancellation-fee", tripId, values)
        copy.put("revision", 1).put("status", "pending").put("values", values)
            .put("operationId", operationId)
            .put("submission", JSONObject().put("action", "submit").put("payloadFingerprint", fingerprint)
                .put("submittedAt", now).put("values", values))
            .put("updatedAt", now)
        envelope.put("revision", envelope.optInt("revision") + 1).put("updatedAt", now).put("data", copy)
        db.records().put(StoredRecord(copyId, envelope.toString(), row.schemaVersion, now))

        val submitted = workflow.submitCancellationFeeForm(tripId, 987L, 0)

        assertEquals("submitted", submitted.getJSONObject("data").getString("status"))
        assertEquals(operationId, submitted.getJSONObject("data").getString("operationId"))
        assertEquals(now, submitted.getJSONObject("data").getString("submittedAt"))
        val completedCopy = JSONObject(db.records().get(copyId)!!.json).getJSONObject("data")
        assertEquals("submitted", completedCopy.getString("status"))
        assertEquals(operationId, completedCopy.getString("operationId"))
        assertEquals(2, completedCopy.getInt("revision"))
        assertEquals(1, db.records().list().count { it.id == "work:trip-financial-continuation:$tripId" })
        val replay = workflow.submitCancellationFeeForm(tripId, 987L, 0)
        assertEquals(now, replay.getJSONObject("data").getString("submittedAt"))
        assertEquals(operationId, replay.getJSONObject("data").getString("operationId"))
    }

    @Test fun nativeRoomRejectsAChangedPayloadWhenResumingPendingPwaSubmission() {
        val now = "2026-12-15T12:10:00.000Z"
        val tripId = "pwa-pending-payload-conflict"
        DriverWorkflowIdentityTestFixtures.seed(db, "pwa-pending-conflict-driver")
        DriverCancellationFeeStore.createPendingCompletedRideObligation(db, tripId, "pwa-pending-conflict-end", now, null)
        workflow.ensureTripFinancialDraft(tripId)
        val copyId = "__sam_travels_form_working_copy__:work.trip-completed-financials:$tripId"
        val row = db.records().get(copyId)!!
        val envelope = JSONObject(row.json)
        val copy = envelope.getJSONObject("data")
        val submittedValues = JSONObject().put("farePaise", 1250L).put("tripId", tripId)
        val fingerprint = submissionFingerprint("work.trip-completed-financials", tripId, submittedValues)
        copy.put("revision", 1).put("status", "pending").put("values", submittedValues)
            .put("operationId", "pwa-pending-conflict-operation")
            .put("submission", JSONObject().put("action", "submit").put("payloadFingerprint", fingerprint)
                .put("submittedAt", now).put("values", submittedValues))
            .put("updatedAt", now)
        envelope.put("revision", envelope.optInt("revision") + 1).put("updatedAt", now).put("data", copy)
        db.records().put(StoredRecord(copyId, envelope.toString(), row.schemaVersion, now))

        val failure = runCatching {
            workflow.submitTripFinancialForm(tripId, JSONObject().put("farePaise", 1251L), 0)
        }.exceptionOrNull()

        assertEquals("form_copy_pending_payload_conflict", failure?.message)
        assertEquals("pending", JSONObject(db.records().get(copyId)!!.json)
            .getJSONObject("data").getString("status"))
        assertEquals("pending", JSONObject(db.records().get("work:trip-financial-obligation:$tripId")!!.json)
            .getJSONObject("data").getString("status"))
        assertEquals(0, db.records().list().count { it.id.startsWith("work:trip-financial-continuation:") })
    }
}
