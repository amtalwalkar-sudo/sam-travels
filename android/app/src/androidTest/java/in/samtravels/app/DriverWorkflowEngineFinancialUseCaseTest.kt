package `in`.samtravels.app

import android.content.Context
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class DriverWorkflowEngineFinancialUseCaseTest {
    private val db = Room.inMemoryDatabaseBuilder(
        ApplicationProvider.getApplicationContext<Context>(), LocalDatabase::class.java,
    ).allowMainThreadQueries().build()
    private val workflow = DriverWorkflowEngine(db)

    @After fun closeDatabase() = db.close()

    @Test fun engineOwnsCurrencyConversionAndTripSubmissionDecision() {
        assertEquals(0L, workflow.parseFinancialAmountToPaise("0"))
        assertEquals(1234L, workflow.parseFinancialAmountToPaise("12.34"))
        assertEquals(null, workflow.parseFinancialAmountToPaise("-1"))
        assertEquals(null, workflow.parseFinancialAmountToPaise("1.234"))
        assertEquals(0L, workflow.parseCancellationFeeToPaise("0.00"))
        assertEquals(null, workflow.parseCancellationFeeToPaise("90071992547409.92"))

        assertTrue(workflow.canSubmitTripFinancials("trip-engine-1", JSONObject().put("farePaise", 0L)))
        assertFalse(workflow.canSubmitTripFinancials("trip-engine-1", JSONObject()))
        assertFalse(workflow.canSubmitTripFinancials(
            "trip-engine-1", JSONObject().put("farePaise", 100L).put("tollPaise", 25L),
        ))
        assertTrue(workflow.canSubmitTripFinancials(
            "trip-engine-1",
            JSONObject().put("farePaise", 100L).put("tollPaise", 25L).put("tollPayer", "customer"),
        ))
    }

    @Test fun tripFinancialDraftRecoversAcrossFreshEngineAndSubmissionReplayIsIdempotent() {
        val now = java.time.Instant.now().toString()
        DriverWorkflowIdentityTestFixtures.seed(db, "engine-financial-driver")
        DriverTripFinancialStore.createPendingObligation(db, "engine-financial-trip", "engine-end-event", now, null)
        workflow.ensureTripFinancialDraft("engine-financial-trip")

        assertFalse(runCatching {
            workflow.updateTripFinancialDraft(
                "engine-financial-trip", JSONObject().put("farePaise", -1L),
            )
        }.isSuccess)
        val values = JSONObject().put("farePaise", 0L).put("tollPaise", 250L).put("tollPayer", "customer")
        workflow.updateTripFinancialDraft("engine-financial-trip", values)

        // A newly constructed application client must recover the durable form working copy.
        val recovered = DriverWorkflowEngine(db).ensureTripFinancialDraft("engine-financial-trip")
        assertEquals("in_progress", recovered.getString("status"))
        assertEquals(0L, recovered.getJSONObject("values").getLong("farePaise"))
        assertEquals(250L, recovered.getJSONObject("values").getLong("tollPaise"))
        assertEquals("customer", recovered.getJSONObject("values").getString("tollPayer"))

        val submitted = workflow.submitTripFinancials("engine-financial-trip", values)
        assertEquals("submitted", submitted.getJSONObject("data").getString("status"))
        assertEquals(0L, submitted.getJSONObject("data").getLong("farePaise"))
        assertEquals(250L, submitted.getJSONObject("data").getLong("tollPaise"))
        val continuationId = "work:trip-financial-continuation:engine-financial-trip"
        val continuationBefore = JSONObject(db.records().get(continuationId)!!.json)
        val submittedAt = submitted.getJSONObject("data").getString("submittedAt")
        val revision = submitted.getInt("revision")

        val replayed = DriverWorkflowEngine(db).submitTripFinancials("engine-financial-trip", values)
        val continuationAfter = JSONObject(db.records().get(continuationId)!!.json)
        assertEquals(submittedAt, replayed.getJSONObject("data").getString("submittedAt"))
        assertEquals(revision, replayed.getInt("revision"))
        assertEquals(continuationBefore.getInt("revision"), continuationAfter.getInt("revision"))
        assertFalse(runCatching {
            workflow.updateTripFinancialDraft("engine-financial-trip", values)
        }.isSuccess)
    }

    @Test fun cancellationFeeDraftRecoversAndSubmissionReplayDoesNotDuplicateContinuation() {
        val now = java.time.Instant.now().toString()
        DriverWorkflowIdentityTestFixtures.seed(db, "engine-fee-driver")
        DriverCancellationFeeStore.createPendingObligation(
            db, "engine-fee-trip", "engine-cancel-event", now,
            JSONObject().put("shiftId", "engine-fee-shift").put("driverId", "engine-fee-driver")
                .put("assignmentId", "engine-fee-assignment").put("vehicleId", "feature:vehicle:engine-fee")
                .put("operationalDate", "2026-12-15"),
        )
        workflow.ensureCancellationFeeDraft("engine-fee-trip")
        assertFalse(runCatching { workflow.updateCancellationFeeDraft("engine-fee-trip", -1L) }.isSuccess)
        workflow.updateCancellationFeeDraft("engine-fee-trip", 0L)

        val recovered = DriverWorkflowEngine(db).ensureCancellationFeeDraft("engine-fee-trip")
        assertEquals("in_progress", recovered.getString("status"))
        assertEquals(0L, recovered.getJSONObject("values").getLong("cancellationFeePaise"))

        val submitted = workflow.submitCancellationFee("engine-fee-trip", 0L)
        assertEquals("submitted", submitted.getJSONObject("data").getString("status"))
        assertEquals(0L, submitted.getJSONObject("data").getLong("feePaise"))
        val continuationId = "work:trip-financial-continuation:engine-fee-trip"
        val continuationBefore = JSONObject(db.records().get(continuationId)!!.json)
        val submittedAt = submitted.getJSONObject("data").getString("submittedAt")
        val revision = submitted.getInt("revision")

        val replayed = DriverWorkflowEngine(db).submitCancellationFee("engine-fee-trip", 0L)
        val continuationAfter = JSONObject(db.records().get(continuationId)!!.json)
        assertEquals(submittedAt, replayed.getJSONObject("data").getString("submittedAt"))
        assertEquals(revision, replayed.getInt("revision"))
        assertEquals(continuationBefore.getInt("revision"), continuationAfter.getInt("revision"))
        assertFalse(runCatching {
            workflow.updateCancellationFeeDraft("engine-fee-trip", 0L)
        }.isSuccess)
    }
}
