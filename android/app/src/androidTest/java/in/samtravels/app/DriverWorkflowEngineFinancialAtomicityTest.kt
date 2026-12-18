package `in`.samtravels.app

import android.content.Context
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Failure-boundary coverage for the single Room transaction that submits financial forms. */
class DriverWorkflowEngineFinancialAtomicityTest {
    private val db = Room.inMemoryDatabaseBuilder(
        ApplicationProvider.getApplicationContext<Context>(), LocalDatabase::class.java,
    ).allowMainThreadQueries().build()

    @After fun closeDatabase() = db.close()

    @Test fun completedTripSubmissionRollsBackEveryWriteWhenContinuationCannotBeCreated() {
        val now = java.time.Instant.now().toString()
        val tripId = "atomic-trip-financial"
        DriverWorkflowIdentityTestFixtures.seed(db, "atomic-trip-driver")
        DriverCancellationFeeStore.createPendingCompletedRideObligation(db, tripId, "atomic-trip-end-event", now, null)
        val engine = DriverWorkflowEngine(db)
        engine.ensureTripFinancialDraft(tripId)
        val values = JSONObject().put("farePaise", 0L).put("tollPaise", 250L).put("tollPayer", "customer")
        engine.updateTripFinancialDraft(tripId, values)

        val obligationId = "work:trip-financial-obligation:$tripId"
        val copyId = "__sam_travels_form_working_copy__:work.trip-completed-financials:$tripId"
        val continuationId = "work:trip-financial-continuation:$tripId"
        val obligationBefore = db.records().get(obligationId)!!.json
        val copyBefore = db.records().get(copyId)!!.json
        val operationId = JSONObject(copyBefore).getJSONObject("data").getString("operationId")
        val conflictingContinuation = StoredRecord(
            continuationId,
            JSONObject().put("id", continuationId).put("schemaVersion", 1)
                .put("createdAt", now).put("updatedAt", now).put("source", "test")
                .put("revision", 1).put("data", JSONObject().put("kind", "conflicting-fixture"))
                .toString(),
            1,
            now,
        )
        db.records().put(conflictingContinuation)

        val failed = runCatching { engine.submitTripFinancials(tripId, values) }
        assertFalse("A continuation identity collision must fail the submission", failed.isSuccess)
        assertEquals("The obligation update must roll back", obligationBefore, db.records().get(obligationId)!!.json)
        assertEquals("The submitted-form acknowledgement must roll back", copyBefore, db.records().get(copyId)!!.json)
        assertEquals("The pre-existing conflicting row must remain untouched",
            conflictingContinuation.json, db.records().get(continuationId)!!.json)
        assertEquals("No second continuation may be written", 1,
            db.records().list().count { it.id.startsWith("work:trip-financial-continuation:") })

        db.records().remove(continuationId)
        val retried = DriverWorkflowEngine(db).submitTripFinancials(tripId, values)
        assertEquals("submitted", retried.getJSONObject("data").getString("status"))
        assertEquals(operationId, retried.getJSONObject("data").getString("operationId"))
        assertEquals("submitted", JSONObject(db.records().get(copyId)!!.json)
            .getJSONObject("data").getString("status"))
        assertEquals(1, db.records().list().count { it.id.startsWith("work:trip-financial-continuation:") })
        assertNotNull(db.records().get(continuationId))
    }

    @Test fun cancellationFeeSubmissionRollsBackEveryWriteWhenContinuationCannotBeCreated() {
        val now = java.time.Instant.now().toString()
        val tripId = "atomic-cancellation-fee"
        DriverWorkflowIdentityTestFixtures.seed(db, "atomic-fee-driver")
        DriverCancellationFeeStore.createPendingObligation(
            db, tripId, "atomic-cancel-event", now,
            JSONObject().put("shiftId", "atomic-fee-shift").put("driverId", "atomic-fee-driver")
                .put("assignmentId", "atomic-fee-assignment").put("vehicleId", "feature:vehicle:atomic-fee")
                .put("operationalDate", "2026-12-15"),
        )
        val engine = DriverWorkflowEngine(db)
        engine.ensureCancellationFeeDraft(tripId)
        engine.updateCancellationFeeDraft(tripId, 0L)

        val obligationId = "work:trip-financial-obligation:$tripId"
        val copyId = "__sam_travels_form_working_copy__:work.trip-cancellation-fee:$tripId"
        val continuationId = "work:trip-financial-continuation:$tripId"
        val obligationBefore = db.records().get(obligationId)!!.json
        val copyBefore = db.records().get(copyId)!!.json
        val operationId = JSONObject(copyBefore).getJSONObject("data").getString("operationId")
        val conflictingContinuation = StoredRecord(
            continuationId,
            JSONObject().put("id", continuationId).put("schemaVersion", 1)
                .put("createdAt", now).put("updatedAt", now).put("source", "test")
                .put("revision", 1).put("data", JSONObject().put("kind", "conflicting-fixture"))
                .toString(),
            1,
            now,
        )
        db.records().put(conflictingContinuation)

        val failed = runCatching { engine.submitCancellationFee(tripId, 0L) }
        assertFalse("A continuation identity collision must fail the submission", failed.isSuccess)
        assertEquals("The obligation update must roll back", obligationBefore, db.records().get(obligationId)!!.json)
        assertEquals("The submitted-form acknowledgement must roll back", copyBefore, db.records().get(copyId)!!.json)
        assertEquals("The pre-existing conflicting row must remain untouched",
            conflictingContinuation.json, db.records().get(continuationId)!!.json)
        assertEquals("No second continuation may be written", 1,
            db.records().list().count { it.id.startsWith("work:trip-financial-continuation:") })

        db.records().remove(continuationId)
        val retried = DriverWorkflowEngine(db).submitCancellationFee(tripId, 0L)
        assertEquals("submitted", retried.getJSONObject("data").getString("status"))
        assertEquals(operationId, retried.getJSONObject("data").getString("operationId"))
        assertEquals("submitted", JSONObject(db.records().get(copyId)!!.json)
            .getJSONObject("data").getString("status"))
        assertEquals(1, db.records().list().count { it.id.startsWith("work:trip-financial-continuation:") })
        assertNotNull(db.records().get(continuationId))
    }
}
