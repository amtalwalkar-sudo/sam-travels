package `in`.samtravels.app

import android.content.Context
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class RoomTripFinancialSubmissionAtomicityTest {
    private fun builder(context: Context, name: String) =
        Room.databaseBuilder(context, LocalDatabase::class.java, name)
            .addMigrations(LocalDatabase.MIGRATION_1_2, LocalDatabase.MIGRATION_2_3)
            .allowMainThreadQueries()

    @Test fun completedRideFinancialSubmissionRollsBackAndRetriesAcrossRoomReopen() {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val name = "room-completed-financial-submission-atomicity.db"
        context.deleteDatabase(name)
        val builder = builder(context, name)
        var db = builder.build()
        val now = java.time.Instant.now().toString()
        val tripId = "completed-financial-atomic-trip"
        val obligationId = "work:trip-financial-obligation:$tripId"
        val draftId = "__sam_travels_form_working_copy__:work.trip-completed-financials:$tripId"
        val continuationId = "work:trip-financial-continuation:$tripId"
        val values = JSONObject().put("farePaise", 7500L)
        try {
            DriverWorkflowIdentityTestFixtures.seed(db, "completed-financial-driver", "completed-financial-person")
            DriverCancellationFeeStore.createPendingCompletedRideObligation(db, tripId, "completed-financial-end", now, null)
            DriverCancellationFeeStore.ensureCompletedTripFinancialDraft(db, tripId)
            DriverCancellationFeeStore.updateCompletedTripFinancialDraft(db, tripId, values)
            db.openHelper.writableDatabase.execSQL(
                "CREATE TRIGGER fail_completed_financial_continuation BEFORE INSERT ON records " +
                    "WHEN NEW.id = '$continuationId' " +
                    "BEGIN SELECT RAISE(ABORT, 'injected_completed_financial_continuation_failure'); END",
            )

            assertTrue(runCatching { DriverCancellationFeeStore.submitCompletedTripFinancials(db, tripId, values) }.isFailure)
            db.openHelper.writableDatabase.execSQL("DROP TRIGGER fail_completed_financial_continuation")

            fun assertRolledBack() {
                val obligation = JSONObject(db.records().get(obligationId)!!.json).getJSONObject("data")
                val draft = JSONObject(db.records().get(draftId)!!.json).getJSONObject("data")
                assertEquals("pending", obligation.getString("status"))
                assertFalse(obligation.has("farePaise"))
                assertEquals("in_progress", draft.getString("status"))
                assertEquals(7500L, draft.getJSONObject("values").getLong("farePaise"))
                assertNull(db.records().get(continuationId))
            }
            assertRolledBack()
            db.close()
            db = builder.build()
            assertRolledBack()

            val submitted = DriverCancellationFeeStore.submitCompletedTripFinancials(db, tripId, values)
            assertEquals("submitted", submitted.getJSONObject("data").getString("status"))
            assertEquals(7500L, submitted.getJSONObject("data").getLong("farePaise"))
            assertEquals("submitted", JSONObject(db.records().get(draftId)!!.json)
                .getJSONObject("data").getString("status"))
            val continuation = JSONObject(db.records().get(continuationId)!!.json).getJSONObject("data")
            assertEquals("pending", continuation.getString("status"))
            assertEquals("completed_ride_financials", continuation.getString("sourceKind"))
            assertEquals("completed-financial-end", continuation.getString("sourceEventId"))
        } finally {
            db.close()
            context.deleteDatabase(name)
        }
    }

    @Test fun cancellationFeeSubmissionRollsBackAndRetriesAcrossRoomReopen() {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val name = "room-cancellation-financial-submission-atomicity.db"
        context.deleteDatabase(name)
        val builder = builder(context, name)
        var db = builder.build()
        val now = java.time.Instant.now().toString()
        val tripId = "cancellation-financial-atomic-trip"
        val obligationId = "work:trip-financial-obligation:$tripId"
        val draftId = "__sam_travels_form_working_copy__:work.trip-cancellation-fee:$tripId"
        val continuationId = "work:trip-financial-continuation:$tripId"
        try {
            DriverWorkflowIdentityTestFixtures.seed(db, "cancellation-financial-driver", "cancellation-financial-person")
            val tripContext = JSONObject().put("schemaVersion", 1)
                .put("shiftId", "cancellation-financial-shift")
                .put("driverId", "cancellation-financial-driver")
                .put("assignmentId", "cancellation-financial-assignment")
                .put("vehicleId", "feature:vehicle:CANCEL123")
                .put("operationalDate", DriverWorkflowStore.operationalDateAt(now))
            DriverCancellationFeeStore.createPendingCompletedRideObligation(
                db, tripId, "cancellation-financial-cancel", now, tripContext,
            )
            DriverCancellationFeeStore.ensureCancellationFeeDraft(db, tripId)
            DriverCancellationFeeStore.updateCancellationFeeDraft(db, tripId, 500L)
            db.openHelper.writableDatabase.execSQL(
                "CREATE TRIGGER fail_cancellation_financial_continuation BEFORE INSERT ON records " +
                    "WHEN NEW.id = '$continuationId' " +
                    "BEGIN SELECT RAISE(ABORT, 'injected_cancellation_financial_continuation_failure'); END",
            )

            assertTrue(runCatching { DriverCancellationFeeStore.submitCancellationFee(db, tripId, 500L) }.isFailure)
            db.openHelper.writableDatabase.execSQL("DROP TRIGGER fail_cancellation_financial_continuation")

            fun assertRolledBack() {
                val obligation = JSONObject(db.records().get(obligationId)!!.json).getJSONObject("data")
                val draft = JSONObject(db.records().get(draftId)!!.json).getJSONObject("data")
                assertEquals("pending", obligation.getString("status"))
                assertFalse(obligation.has("feePaise"))
                assertEquals("in_progress", draft.getString("status"))
                assertEquals(500L, draft.getJSONObject("values").getLong("cancellationFeePaise"))
                assertNull(db.records().get(continuationId))
            }
            assertRolledBack()
            db.close()
            db = builder.build()
            assertRolledBack()

            val submitted = DriverCancellationFeeStore.submitCancellationFee(db, tripId, 500L)
            assertEquals("submitted", submitted.getJSONObject("data").getString("status"))
            assertEquals(500L, submitted.getJSONObject("data").getLong("feePaise"))
            assertEquals("submitted", JSONObject(db.records().get(draftId)!!.json)
                .getJSONObject("data").getString("status"))
            val continuation = JSONObject(db.records().get(continuationId)!!.json).getJSONObject("data")
            assertEquals("pending", continuation.getString("status"))
            assertEquals("cancellation_fee", continuation.getString("sourceKind"))
            assertEquals("cancellation-financial-cancel", continuation.getString("sourceEventId"))
        } finally {
            db.close()
            context.deleteDatabase(name)
        }
    }
}
