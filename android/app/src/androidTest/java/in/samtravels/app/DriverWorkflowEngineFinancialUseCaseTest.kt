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
        DriverCancellationFeeStore.createPendingCompletedRideObligation(db, "engine-financial-trip", "engine-end-event", now, null)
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

    @Test fun nativeTripFinancialDraftRejectsAStalePwaRevisionWithoutOverwritingNewerValues() {
        val now = java.time.Instant.now().toString()
        DriverWorkflowIdentityTestFixtures.seed(db, "engine-trip-revision-driver")
        DriverCancellationFeeStore.createPendingCompletedRideObligation(db, "engine-trip-revision", "engine-trip-revision-event", now, null)
        val initial = workflow.ensureTripFinancialDraft("engine-trip-revision")
        assertEquals(0, initial.getInt("revision"))

        val latestValues = JSONObject().put("farePaise", 1200L).put("tollPaise", 300L).put("tollPayer", "driver")
        assertEquals(1, workflow.updateTripFinancialDraft("engine-trip-revision", latestValues, initial.getInt("revision")))

        val staleValues = JSONObject().put("farePaise", 500L)
        val staleWrite = runCatching {
            workflow.updateTripFinancialDraft("engine-trip-revision", staleValues, initial.getInt("revision"))
        }
        assertFalse("A stale Android panel must not overwrite a newer PWA draft", staleWrite.isSuccess)

        val recovered = DriverWorkflowEngine(db).ensureTripFinancialDraft("engine-trip-revision")
        assertEquals(1, recovered.getInt("revision"))
        assertEquals(1200L, recovered.getJSONObject("values").getLong("farePaise"))
        assertEquals(300L, recovered.getJSONObject("values").getLong("tollPaise"))
        assertEquals("driver", recovered.getJSONObject("values").getString("tollPayer"))
    }

    @Test fun nativeCancellationFeeDraftRejectsAStalePwaRevisionWithoutOverwritingNewerValue() {
        val now = java.time.Instant.now().toString()
        DriverWorkflowIdentityTestFixtures.seed(db, "engine-fee-revision-driver")
        DriverCancellationFeeStore.createPendingObligation(
            db, "engine-fee-revision", "engine-fee-revision-event", now,
            JSONObject().put("shiftId", "engine-fee-revision-shift").put("driverId", "engine-fee-revision-driver")
                .put("assignmentId", "engine-fee-revision-assignment").put("vehicleId", "feature:vehicle:engine-fee-revision")
                .put("operationalDate", "2026-12-15"),
        )
        val initial = workflow.ensureCancellationFeeDraft("engine-fee-revision")
        assertEquals(0, initial.getInt("revision"))
        assertEquals(1, workflow.updateCancellationFeeDraft("engine-fee-revision", 1234L, initial.getInt("revision")))

        val staleWrite = runCatching {
            workflow.updateCancellationFeeDraft("engine-fee-revision", 500L, initial.getInt("revision"))
        }
        assertFalse("A stale Android panel must not overwrite a newer PWA cancellation fee", staleWrite.isSuccess)

        val recovered = DriverWorkflowEngine(db).ensureCancellationFeeDraft("engine-fee-revision")
        assertEquals(1, recovered.getInt("revision"))
        assertEquals(1234L, recovered.getJSONObject("values").getLong("cancellationFeePaise"))
    }


    @Test fun tripFinancialSubmissionSurvivesRoomCloseAndReopenWithStableIdentityAndSingleContinuation() {
        val app = ApplicationProvider.getApplicationContext<Context>()
        val databaseName = "trip-financial-room-recovery.db"
        app.deleteDatabase(databaseName)
        var durableDb = openFinancialRecoveryDatabase(app, databaseName)
        try {
            val now = java.time.Instant.now().toString()
            DriverWorkflowIdentityTestFixtures.seed(durableDb, "room-trip-financial-driver")
            DriverCancellationFeeStore.createPendingCompletedRideObligation(
                durableDb, "room-trip-financial-trip", "room-trip-financial-end-event", now, null,
            )
            val firstEngine = DriverWorkflowEngine(durableDb)
            firstEngine.ensureTripFinancialDraft("room-trip-financial-trip")
            val values = JSONObject().put("farePaise", 0L).put("tollPaise", 250L).put("tollPayer", "customer")
            firstEngine.updateTripFinancialDraft("room-trip-financial-trip", values)
            val submitted = firstEngine.submitTripFinancials("room-trip-financial-trip", values)
            val copyId = "__sam_travels_form_working_copy__:work.trip-completed-financials:room-trip-financial-trip"
            val obligationId = "work:trip-financial-obligation:room-trip-financial-trip"
            val continuationId = "work:trip-financial-continuation:room-trip-financial-trip"
            val submittedCopyBeforeClose = JSONObject(durableDb.records().get(copyId)!!.json)
            val obligationBeforeClose = JSONObject(durableDb.records().get(obligationId)!!.json)
            val continuationBeforeClose = JSONObject(durableDb.records().get(continuationId)!!.json)
            val operationId = submittedCopyBeforeClose.getJSONObject("data").getString("operationId")
            assertEquals(operationId, obligationBeforeClose.getJSONObject("data").getString("operationId"))
            assertEquals("submitted", submittedCopyBeforeClose.getJSONObject("data").getString("status"))
            assertEquals("submitted", obligationBeforeClose.getJSONObject("data").getString("status"))
            assertEquals(1, durableDb.records().list().count { it.id.startsWith("work:trip-financial-continuation:") })
            durableDb.close()

            durableDb = openFinancialRecoveryDatabase(app, databaseName)
            val recoveredEngine = DriverWorkflowEngine(durableDb)
            val recoveredCopy = recoveredEngine.ensureTripFinancialDraft("room-trip-financial-trip")
            assertEquals("submitted", recoveredCopy.getString("status"))
            assertEquals(operationId, recoveredCopy.getString("operationId"))
            assertEquals(0L, recoveredCopy.getJSONObject("values").getLong("farePaise"))
            assertEquals(250L, recoveredCopy.getJSONObject("values").getLong("tollPaise"))
            assertEquals("customer", recoveredCopy.getJSONObject("values").getString("tollPayer"))
            assertEquals(submittedCopyBeforeClose.toString(), durableDb.records().get(copyId)!!.json)
            assertEquals(obligationBeforeClose.toString(), durableDb.records().get(obligationId)!!.json)
            assertEquals(continuationBeforeClose.toString(), durableDb.records().get(continuationId)!!.json)

            val replayed = recoveredEngine.submitTripFinancials("room-trip-financial-trip", values)
            assertEquals(submitted.getJSONObject("data").getString("submittedAt"),
                replayed.getJSONObject("data").getString("submittedAt"))
            assertEquals(operationId, replayed.getJSONObject("data").getString("operationId"))
            assertEquals(submittedCopyBeforeClose.toString(), durableDb.records().get(copyId)!!.json)
            assertEquals(obligationBeforeClose.toString(), durableDb.records().get(obligationId)!!.json)
            assertEquals(continuationBeforeClose.toString(), durableDb.records().get(continuationId)!!.json)
            assertEquals(1, durableDb.records().list().count { it.id.startsWith("work:trip-financial-continuation:") })
            assertFalse(runCatching {
                recoveredEngine.updateTripFinancialDraft("room-trip-financial-trip", values)
            }.isSuccess)
        } finally {
            if (!durableDb.isOpen) durableDb = openFinancialRecoveryDatabase(app, databaseName)
            durableDb.close()
            app.deleteDatabase(databaseName)
        }
    }

    @Test fun cancellationFeeSubmissionSurvivesRoomCloseAndReopenWithStableIdentityAndSingleContinuation() {
        val app = ApplicationProvider.getApplicationContext<Context>()
        val databaseName = "cancellation-fee-room-recovery.db"
        app.deleteDatabase(databaseName)
        var durableDb = openFinancialRecoveryDatabase(app, databaseName)
        try {
            val now = java.time.Instant.now().toString()
            DriverWorkflowIdentityTestFixtures.seed(durableDb, "room-fee-driver")
            DriverCancellationFeeStore.createPendingObligation(
                durableDb, "room-fee-trip", "room-fee-cancel-event", now,
                JSONObject().put("shiftId", "room-fee-shift").put("driverId", "room-fee-driver")
                    .put("assignmentId", "room-fee-assignment").put("vehicleId", "feature:vehicle:room-fee")
                    .put("operationalDate", "2026-12-15"),
            )
            val firstEngine = DriverWorkflowEngine(durableDb)
            firstEngine.ensureCancellationFeeDraft("room-fee-trip")
            firstEngine.updateCancellationFeeDraft("room-fee-trip", 0L)
            val submitted = firstEngine.submitCancellationFee("room-fee-trip", 0L)
            val copyId = "__sam_travels_form_working_copy__:work.trip-cancellation-fee:room-fee-trip"
            val obligationId = "work:trip-financial-obligation:room-fee-trip"
            val continuationId = "work:trip-financial-continuation:room-fee-trip"
            val submittedCopyBeforeClose = JSONObject(durableDb.records().get(copyId)!!.json)
            val obligationBeforeClose = JSONObject(durableDb.records().get(obligationId)!!.json)
            val continuationBeforeClose = JSONObject(durableDb.records().get(continuationId)!!.json)
            val operationId = submittedCopyBeforeClose.getJSONObject("data").getString("operationId")
            assertEquals(operationId, obligationBeforeClose.getJSONObject("data").getString("operationId"))
            assertEquals("submitted", submittedCopyBeforeClose.getJSONObject("data").getString("status"))
            assertEquals("submitted", obligationBeforeClose.getJSONObject("data").getString("status"))
            assertEquals(1, durableDb.records().list().count { it.id.startsWith("work:trip-financial-continuation:") })
            durableDb.close()

            durableDb = openFinancialRecoveryDatabase(app, databaseName)
            val recoveredEngine = DriverWorkflowEngine(durableDb)
            val recoveredCopy = recoveredEngine.ensureCancellationFeeDraft("room-fee-trip")
            assertEquals("submitted", recoveredCopy.getString("status"))
            assertEquals(operationId, recoveredCopy.getString("operationId"))
            assertEquals(0L, recoveredCopy.getJSONObject("values").getLong("cancellationFeePaise"))
            assertEquals(submittedCopyBeforeClose.toString(), durableDb.records().get(copyId)!!.json)
            assertEquals(obligationBeforeClose.toString(), durableDb.records().get(obligationId)!!.json)
            assertEquals(continuationBeforeClose.toString(), durableDb.records().get(continuationId)!!.json)

            val replayed = recoveredEngine.submitCancellationFee("room-fee-trip", 0L)
            assertEquals(submitted.getJSONObject("data").getString("submittedAt"),
                replayed.getJSONObject("data").getString("submittedAt"))
            assertEquals(operationId, replayed.getJSONObject("data").getString("operationId"))
            assertEquals(submittedCopyBeforeClose.toString(), durableDb.records().get(copyId)!!.json)
            assertEquals(obligationBeforeClose.toString(), durableDb.records().get(obligationId)!!.json)
            assertEquals(continuationBeforeClose.toString(), durableDb.records().get(continuationId)!!.json)
            assertEquals(1, durableDb.records().list().count { it.id.startsWith("work:trip-financial-continuation:") })
            assertFalse(runCatching {
                recoveredEngine.updateCancellationFeeDraft("room-fee-trip", 0L)
            }.isSuccess)
        } finally {
            if (!durableDb.isOpen) durableDb = openFinancialRecoveryDatabase(app, databaseName)
            durableDb.close()
            app.deleteDatabase(databaseName)
        }
    }

    @Test fun tripFinancialFormUseCaseSavesCurrentValuesBeforeAtomicSubmission() {
        val now = java.time.Instant.now().toString()
        DriverWorkflowIdentityTestFixtures.seed(db, "engine-form-driver")
        DriverCancellationFeeStore.createPendingCompletedRideObligation(db, "engine-form-trip", "engine-form-end-event", now, null)
        val initial = workflow.ensureTripFinancialDraft("engine-form-trip")
        val values = JSONObject().put("farePaise", 0L).put("parkingPaise", 125L).put("parkingPayer", "driver")

        val submitted = workflow.submitTripFinancialForm("engine-form-trip", values, initial.getInt("revision"))
        assertEquals("submitted", submitted.getJSONObject("data").getString("status"))
        assertEquals(0L, submitted.getJSONObject("data").getLong("farePaise"))
        assertEquals(125L, submitted.getJSONObject("data").getLong("parkingPaise"))
        assertEquals("driver", submitted.getJSONObject("data").getString("parkingPayer"))
        assertEquals("submitted", workflow.ensureTripFinancialDraft("engine-form-trip").getString("status"))
        assertEquals(1, db.records().list().count { it.id.startsWith("work:trip-financial-continuation:") })

        val replay = workflow.submitTripFinancialForm("engine-form-trip", values)
        assertEquals(submitted.getJSONObject("data").getString("submittedAt"), replay.getJSONObject("data").getString("submittedAt"))
        assertEquals(1, db.records().list().count { it.id.startsWith("work:trip-financial-continuation:") })
    }

    @Test fun cancellationFeeFormUseCaseSavesCurrentValueBeforeAtomicSubmission() {
        val now = java.time.Instant.now().toString()
        DriverWorkflowIdentityTestFixtures.seed(db, "engine-cancel-form-driver")
        DriverCancellationFeeStore.createPendingObligation(
            db, "engine-cancel-form-trip", "engine-cancel-form-event", now,
            JSONObject().put("shiftId", "engine-cancel-form-shift").put("driverId", "engine-cancel-form-driver")
                .put("assignmentId", "engine-cancel-form-assignment").put("vehicleId", "feature:vehicle:engine-cancel-form")
                .put("operationalDate", "2026-12-15"),
        )
        val initial = workflow.ensureCancellationFeeDraft("engine-cancel-form-trip")
        val submitted = workflow.submitCancellationFeeForm(
            "engine-cancel-form-trip", 0L, initial.getInt("revision"),
        )
        assertEquals("submitted", submitted.getJSONObject("data").getString("status"))
        assertEquals(0L, submitted.getJSONObject("data").getLong("feePaise"))
        assertEquals("submitted", workflow.ensureCancellationFeeDraft("engine-cancel-form-trip").getString("status"))
        assertEquals(1, db.records().list().count { it.id.startsWith("work:trip-financial-continuation:") })

        val replay = workflow.submitCancellationFeeForm("engine-cancel-form-trip", 0L)
        assertEquals(submitted.getJSONObject("data").getString("submittedAt"), replay.getJSONObject("data").getString("submittedAt"))
        assertEquals(1, db.records().list().count { it.id.startsWith("work:trip-financial-continuation:") })
    }

    private fun openFinancialRecoveryDatabase(context: Context, name: String): LocalDatabase =
        Room.databaseBuilder(context, LocalDatabase::class.java, name)
            .addMigrations(LocalDatabase.MIGRATION_1_2, LocalDatabase.MIGRATION_2_3)
            .allowMainThreadQueries()
            .build()

}
