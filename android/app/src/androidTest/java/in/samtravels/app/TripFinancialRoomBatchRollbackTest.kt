package `in`.samtravels.app

import android.content.Context
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.time.Instant

@RunWith(AndroidJUnit4::class)
class TripFinancialRoomBatchRollbackTest {
    private fun assertSubmissionRollback(kind: String) {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val tripId = "trip-financial-$kind"
        val databaseName = "trip-financial-$kind-rollback.db"
        val continuationId = "work:trip-financial-continuation:$tripId"
        val obligationId = "work:trip-financial-obligation:$tripId"
        val draftId = if (kind == "cancellation") {
            "__sam_travels_form_working_copy__:work.trip-cancellation-fee:$tripId"
        } else {
            "__sam_travels_form_working_copy__:work.trip-completed-financials:$tripId"
        }
        context.deleteDatabase(databaseName)
        val builder = Room.databaseBuilder(context, LocalDatabase::class.java, databaseName)
            .addMigrations(LocalDatabase.MIGRATION_1_2, LocalDatabase.MIGRATION_2_3)
            .allowMainThreadQueries()
        var db = builder.build()
        val now = Instant.now().toString()
        try {
            DriverWorkflowIdentityTestFixtures.seed(db, "trip-financial-driver")
            if (kind == "cancellation") {
                val tripContext = JSONObject().put("schemaVersion", 1)
                    .put("shiftId", "trip-financial-shift").put("driverId", "trip-financial-driver")
                    .put("assignmentId", "trip-financial-assignment")
                    .put("vehicleId", "feature:vehicle:trip-financial-vehicle")
                    .put("operationalDate", "2026-12-12")
                DriverCancellationFeeStore.createPendingCompletedRideObligation(
                    db, tripId, "cancel-$tripId", now, tripContext,
                )
                DriverCancellationFeeStore.ensureCancellationFeeDraft(db, tripId)
                DriverCancellationFeeStore.updateCancellationFeeDraft(db, tripId, 500L)
            } else {
                DriverCancellationFeeStore.createPendingCompletedRideObligation(
                    db, tripId, "end-$tripId", now, null,
                )
                DriverCancellationFeeStore.ensureCompletedTripFinancialDraft(db, tripId)
                DriverCancellationFeeStore.updateCompletedTripFinancialDraft(db, tripId, JSONObject().put("farePaise", 0L))
            }

            db.openHelper.writableDatabase.execSQL(
                "CREATE TRIGGER fail_financial_continuation BEFORE INSERT ON records " +
                    "WHEN NEW.id = '$continuationId' " +
                    "BEGIN SELECT RAISE(ABORT, 'injected_financial_continuation_write_failure'); END",
            )
            val failure = runCatching {
                if (kind == "cancellation") {
                    DriverCancellationFeeStore.submitCancellationFee(db, tripId, 500L)
                } else {
                    DriverCancellationFeeStore.submitCompletedTripFinancials(db, tripId, JSONObject().put("farePaise", 0L))
                }
            }.exceptionOrNull()
            assertTrue("$kind submission must fail at continuation append", failure != null)
            db.openHelper.writableDatabase.execSQL("DROP TRIGGER fail_financial_continuation")

            fun assertUnsubmitted() {
                val obligation = JSONObject(db.records().get(obligationId)!!.json).getJSONObject("data")
                val draft = JSONObject(db.records().get(draftId)!!.json).getJSONObject("data")
                assertEquals("pending", obligation.getString("status"))
                assertEquals("in_progress", draft.getString("status"))
                assertNull(db.records().get(continuationId))
                if (kind == "cancellation") {
                    assertEquals(500L, draft.getJSONObject("values").getLong("cancellationFeePaise"))
                    assertTrue(!obligation.has("feePaise"))
                } else {
                    assertEquals(0L, draft.getJSONObject("values").getLong("farePaise"))
                    assertTrue(!obligation.has("farePaise"))
                }
            }
            assertUnsubmitted()
            db.close()
            db = builder.build()
            assertUnsubmitted()
        } finally {
            db.close()
            context.deleteDatabase(databaseName)
        }
    }

    @Test fun cancellationFeeSubmissionRollsBackObligationDraftAndContinuationAcrossReopen() =
        assertSubmissionRollback("cancellation")

    @Test fun completedRideFinancialSubmissionRollsBackObligationDraftAndContinuationAcrossReopen() =
        assertSubmissionRollback("completed-ride")
}
