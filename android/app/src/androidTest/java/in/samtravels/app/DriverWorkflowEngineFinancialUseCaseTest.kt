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

    @Test fun tripFinancialUseCaseValidatesThenCommitsThroughExistingAtomicStore() {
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
        val submitted = workflow.submitTripFinancials("engine-financial-trip", values)
        assertEquals("submitted", submitted.getJSONObject("data").getString("status"))
        assertEquals(0L, submitted.getJSONObject("data").getLong("farePaise"))
        assertEquals(250L, submitted.getJSONObject("data").getLong("tollPaise"))
        assertEquals("pending", JSONObject(
            db.records().get("work:trip-financial-continuation:engine-financial-trip")!!.json,
        ).getJSONObject("data").getString("status"))
    }

    @Test fun cancellationFeeUseCaseRejectsInvalidAmountsAndAllowsZero() {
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
        val submitted = workflow.submitCancellationFee("engine-fee-trip", 0L)
        assertEquals("submitted", submitted.getJSONObject("data").getString("status"))
        assertEquals(0L, submitted.getJSONObject("data").getLong("feePaise"))
    }
}
