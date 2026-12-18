package `in`.samtravels.app

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.concurrent.Executor
import java.util.concurrent.RejectedExecutionException

/** Verifies rejected active-component work is visible and leaves forms retryable. */
class DriverFinancialPanelExecutorRejectionTest {
    private fun allViews(parent: ViewGroup): List<View> =
        (0 until parent.childCount).flatMap { index ->
            val child = parent.getChildAt(index)
            listOf(child) + if (child is ViewGroup) allViews(child) else emptyList()
        }

    @Test
    fun rejectedCompletedTripDraftAndSubmissionRemainVisibleAndRetryable() {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val db = Room.inMemoryDatabaseBuilder(context, LocalDatabase::class.java)
            .allowMainThreadQueries().build()
        val rejectingExecutor = Executor { throw RejectedExecutionException("simulated executor rejection") }
        try {
            val now = java.time.Instant.now().toString()
            DriverWorkflowIdentityTestFixtures.seed(db, "reject-driver", "reject-person")
            val active = JSONObject().put("schemaVersion", 1).put("revision", 1)
                .put("state", "shift_active").put("shiftStartedAt", now).put("lastEventId", "reject-shift")
                .put("shiftContext", JSONObject().put("schemaVersion", 1).put("driverId", "reject-driver")
                    .put("assignmentId", "reject-assignment").put("vehicleId", "feature:vehicle:reject-vehicle"))
            db.records().put(StoredRecord("driver-state", JSONObject().put("value", active).toString(), 1, now))
            DriverCancellationFeeStore.createPendingCompletedRideObligation(
                db, "reject-trip-financials", "reject-trip-end", now, null,
            )
            val obligation = DriverCancellationFeeStore.pendingCompletedRideFinancialObligations(db).single()
            val draft = DriverCancellationFeeStore.ensureCompletedTripFinancialDraft(db, "reject-trip-financials")
            val root = LinearLayout(context).apply { orientation = LinearLayout.VERTICAL }
            val panel = DriverTripFinancialPanel(
                context, DriverWorkflowEngine(db), rejectingExecutor, Handler(Looper.getMainLooper()),
            ) {}
            val window = context.getSystemService(Context.WINDOW_SERVICE) as WindowManager
            InstrumentationRegistry.getInstrumentation().runOnMainSync {
                panel.attach(root)
                panel.render(listOf(JSONObject().put("obligation", obligation).put("draft", draft)), false, window, root, null)
            }
            lateinit var fare: EditText
            lateinit var submit: Button
            lateinit var status: TextView
            InstrumentationRegistry.getInstrumentation().runOnMainSync {
                val views = allViews(root)
                fare = views.filterIsInstance<EditText>().single { it.hint == "Fare (₹)" }
                submit = views.filterIsInstance<Button>().single { it.text == "Submit trip financials" }
                status = views.filterIsInstance<TextView>().single { it.contentDescription == "Trip financial status" }
                fare.setText("0")
            }
            InstrumentationRegistry.getInstrumentation().waitForIdleSync()
            assertTrue("Rejected draft save must be visible", status.text.toString().contains("Draft not saved"))
            InstrumentationRegistry.getInstrumentation().runOnMainSync {
                assertTrue("Valid values should remain submit-ready after a rejected draft save", submit.isEnabled)
                submit.performClick()
            }
            InstrumentationRegistry.getInstrumentation().waitForIdleSync()
            assertTrue("Rejected submission must leave an actionable error, not a stuck spinner", status.text.toString().contains("Not submitted"))
            assertTrue("Form must be re-enabled after rejected submission", submit.isEnabled)
            val storedDraft = JSONObject(db.records().get("__sam_travels_form_working_copy__:work.trip-completed-financials:reject-trip-financials")!!.json)
                .getJSONObject("data")
            assertEquals("in_progress", storedDraft.getString("status"))
        } finally {
            db.close()
        }
    }

    @Test
    fun rejectedCancellationFeeDraftAndSubmissionRemainVisibleAndRetryable() {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val db = Room.inMemoryDatabaseBuilder(context, LocalDatabase::class.java)
            .allowMainThreadQueries().build()
        val rejectingExecutor = Executor { throw RejectedExecutionException("simulated executor rejection") }
        val tripId = "reject-cancellation-fee"
        try {
            val now = java.time.Instant.now().toString()
            DriverCancellationFeeStore.createPendingObligation(
                db, tripId, "reject-cancel-event", now,
                JSONObject().put("schemaVersion", 1).put("shiftId", "reject-shift")
                    .put("driverId", "reject-driver").put("assignmentId", "reject-assignment")
                    .put("vehicleId", "feature:vehicle:reject-vehicle").put("operationalDate", "2026-12-16"),
            )
            DriverCancellationFeeStore.ensureCancellationFeeDraft(db, tripId)
            val root = LinearLayout(context).apply { orientation = LinearLayout.VERTICAL }
            val panel = DriverCancellationFeePanel(
                context, DriverWorkflowEngine(db), rejectingExecutor, Handler(Looper.getMainLooper()),
            ) {}
            val window = context.getSystemService(Context.WINDOW_SERVICE) as WindowManager
            InstrumentationRegistry.getInstrumentation().runOnMainSync {
                panel.attach(root)
                panel.render(tripId, null, 0, true, true, window, root, null)
            }
            lateinit var fee: EditText
            lateinit var save: Button
            lateinit var status: TextView
            InstrumentationRegistry.getInstrumentation().runOnMainSync {
                val views = allViews(root)
                fee = views.filterIsInstance<EditText>().single()
                save = views.filterIsInstance<Button>().single { it.text == "Save cancellation fee" }
                status = views.filterIsInstance<TextView>().last()
                fee.setText("1.00")
            }
            InstrumentationRegistry.getInstrumentation().waitForIdleSync()
            assertTrue("Rejected cancellation draft save must be visible", status.text.toString().contains("Draft not saved"))
            InstrumentationRegistry.getInstrumentation().runOnMainSync {
                assertTrue("Valid cancellation fee must remain retryable", save.isEnabled)
                save.performClick()
            }
            InstrumentationRegistry.getInstrumentation().waitForIdleSync()
            assertTrue("Rejected cancellation submission must be visible", status.text.toString().contains("Not submitted"))
            assertTrue("Cancellation form must be re-enabled after rejection", fee.isEnabled && save.isEnabled)
            val obligation = JSONObject(db.records().get("work:trip-financial-obligation:$tripId")!!.json).getJSONObject("data")
            assertEquals("pending", obligation.getString("status"))
        } finally {
            db.close()
        }
    }
}
