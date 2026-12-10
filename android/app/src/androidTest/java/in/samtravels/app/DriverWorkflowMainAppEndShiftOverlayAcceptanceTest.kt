package `in`.samtravels.app

import android.content.Intent
import android.os.SystemClock
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

/**
 * Proves the production main-app End Shift path stops the native overlay and
 * that a fresh MainActivity does not resurrect the completed shift.
 */
@RunWith(AndroidJUnit4::class)
class DriverWorkflowMainAppEndShiftOverlayAcceptanceTest : DriverOverlayServicePresentationTestSupport() {
    @Test
    fun mainAppEndShiftCommitsIdleStopsOverlayAndStaysIdleAfterAppReopen() {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val app = instrumentation.targetContext
        val tripId = "main-app-end-shift-overlay"
        val databaseName = "main-app-end-shift-overlay-acceptance.db"
        val preferences = app.getSharedPreferences("sam_travels_driver_overlay", android.content.Context.MODE_PRIVATE)

        try {
            withAttachedOverlay(
                tripId = tripId,
                prepare = { db, _ ->
                    val row = requireNotNull(db.records().get("driver-state"))
                    val envelope = org.json.JSONObject(row.json)
                    val state = envelope.getJSONObject("value")
                    state.put("shiftStartOdometerKm", 1_000)
                    state.put("lastConfirmedOdometerKm", 1_000)
                    envelope.put("value", state)
                    db.records().put(StoredRecord(row.id, envelope.toString(), row.schemaVersion, row.updatedAt))
                    // withAttachedOverlay seeds an active shift directly. Mirror the
                    // lock that production shift_start writes atomically so shift_end
                    // exercises a valid production state rather than a partial fixture.
                    val selectedRow = requireNotNull(db.records().get("work:selected-driver"))
                    val selectedEnvelope = org.json.JSONObject(selectedRow.json)
                    selectedEnvelope.getJSONObject("data").put("lockedShiftId", "overlay-shift-$tripId")
                    db.records().put(StoredRecord(
                        selectedRow.id, selectedEnvelope.toString(), selectedRow.schemaVersion, selectedRow.updatedAt,
                    ))
                },
                databaseName = databaseName,
                expectedFormLabel = null,
                exerciseWebView = { activity, db ->
                    assertTrue(
                        "The production Work screen must render the active shift before End Shift",
                        awaitMainAppJavascript(activity, "document.querySelector('.driver-card .driver-head h2')?.textContent?.trim() === 'Shift Active'"),
                    )
                    assertTrue(
                        "The native overlay must be running before the main-app End Shift action",
                        waitUntil(10_000) { isOverlayServiceRunning(app) },
                    )

                    val endShiftReady = awaitMainAppJavascript(activity,
                        "(() => { const input = [...document.querySelectorAll('.driver-card input')].find(node => node.closest('label')?.textContent?.includes('Shift-end odometer')); const button = [...document.querySelectorAll('.driver-card button')].find(node => node.textContent?.trim() === 'End shift'); return input instanceof HTMLInputElement && button instanceof HTMLButtonElement && !button.disabled; })()")
                    assertTrue(
                        "The main-app End Shift control must finish loading and become enabled; " +
                            "ui=" + mainAppJavascriptValue(activity, "JSON.stringify({message:document.querySelector('.driver-card .driver-message')?.textContent,inputs:[...document.querySelectorAll('.driver-card input')].map(n=>({label:n.closest('label')?.textContent,disabled:n.disabled,value:n.value})),buttons:[...document.querySelectorAll('.driver-card button')].map(n=>({text:n.textContent,disabled:n.disabled}))})"),
                        endShiftReady,
                    )
                    val dispatchEndShift = """
                        (() => {
                          const button = [...document.querySelectorAll('.driver-card button')]
                            .find(node => node.textContent?.trim() === 'End shift');
                          if (!(button instanceof HTMLButtonElement) || button.disabled) {
                            window.__mainAppEndShift = 'control_not_ready';
                            return;
                          }
                          window.__mainAppEndShift = 'dispatched';
                          button.click();
                        })()
                    """.trimIndent()
                    evaluateMainAppJavascript(activity, dispatchEndShift)
                    assertTrue(
                        "The main app must dispatch its real End Shift action",
                        awaitMainAppJavascript(activity, "window.__mainAppEndShift === 'dispatched'"),
                    )
                    // End Shift commits its business state immediately; GPS evidence is a separate sidecar.
                    val becameIdle = waitUntil(20_000) { DriverWorkflowStore.snapshot(db).optString("state") == "idle" }
                    val intentSummary = DriverWorkflowStore.listIntents(db).joinToString { intent ->
                        val command = intent.optJSONObject("command")
                        "${command?.optString("eventType")}:${intent.optString("status")}:${intent.optString("reason")}"
                    }
                    assertTrue(
                        "The committed Room projection must become idle after main-app End Shift; " +
                            "snapshot=${DriverWorkflowStore.snapshot(db)} intents=$intentSummary " +
                            "ui=${mainAppJavascriptValue(activity, "document.querySelector('.driver-card .driver-message')?.textContent || 'no-message'")}",
                        becameIdle,
                    )
                    assertEquals("The final Room event must be shift_end", "shift_end",
                        DriverWorkflowStore.listEvents(db).last().optJSONObject("command")?.optString("eventType"))
                    assertEquals("The shift-end intent must be durably recorded", "recorded",
                        DriverWorkflowStore.listIntents(db).last().optString("status"))

                    assertTrue(
                        "The overlay preference must be cleared by the committed shift_end",
                        waitUntil(10_000) { !preferences.getBoolean("overlay_enabled", true) &&
                            !preferences.getBoolean("overlay_activation_pending", false) },
                    )
                    assertTrue(
                        "The native overlay service must stop after Room becomes idle",
                        waitUntil(15_000) { !isOverlayServiceRunning(app) },
                    )
                    assertTrue(
                        "The actual overlay panel must be detached, not merely hidden behind the app",
                        waitUntil(10_000) {
                            findNode(instrumentation.uiAutomation) {
                                it.text?.toString()?.startsWith("Sam Travels · ") == true
                            } == null
                        },
                    )

                    // Recreate the actual app Activity. Its onResume path is the
                    // production auto-resume path that previously could resurrect
                    // an enabled overlay after a completed shift.
                    instrumentation.runOnMainSync { activity.finish() }
                    SystemClock.sleep(1_000)
                    val reopened = instrumentation.startActivitySync(
                        Intent(app, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
                    ) as MainActivity
                    try {
                        assertTrue(
                            "The reopened Work screen must restore the committed idle projection",
                            awaitMainAppJavascript(reopened,
                                "document.querySelector('.driver-card .driver-head h2')?.textContent?.trim() === 'Idle'"),
                        )
                        assertEquals("Room must remain idle after Activity recreation", "idle",
                            DriverWorkflowStore.snapshot(db).getString("state"))
                        assertFalse("Reopening the app must not re-enable the overlay",
                            preferences.getBoolean("overlay_enabled", false))
                        assertTrue("Reopening the app must not restart the ended shift overlay",
                            waitUntil(5_000) { !isOverlayServiceRunning(app) })
                        assertTrue(
                            "The reopened Work screen must offer Start Shift, not End Shift",
                            awaitMainAppJavascript(reopened,
                                "[...document.querySelectorAll('.driver-card button')].some(node => node.textContent?.trim() === 'Start shift') && ![...document.querySelectorAll('.driver-card button')].some(node => node.textContent?.trim() === 'End shift')"),
                        )
                    } finally {
                        instrumentation.runOnMainSync { reopened.finish() }
                    }
                },
                exercise = { _, _ -> Unit },
            )
        } finally {
            DriverOverlayDatabaseFactory.databaseNameOverrideForTests = null
        }
    }

    private fun evaluateMainAppJavascript(activity: MainActivity, expression: String) {
        instrumentationRunOnMain {
            activity.getBridge().getWebView().evaluateJavascript(expression, null)
        }
    }

    private fun mainAppJavascriptValue(activity: MainActivity, expression: String): String? {
        val result = java.util.concurrent.atomic.AtomicReference<String?>()
        val latch = java.util.concurrent.CountDownLatch(1)
        instrumentationRunOnMain {
            activity.getBridge().getWebView().evaluateJavascript(expression) {
                result.set(it)
                latch.countDown()
            }
        }
        return if (latch.await(2, java.util.concurrent.TimeUnit.SECONDS)) result.get() else null
    }

    private fun awaitMainAppJavascript(activity: MainActivity, expression: String): Boolean {
        val deadline = SystemClock.uptimeMillis() + 20_000
        while (SystemClock.uptimeMillis() < deadline) {
            val result = java.util.concurrent.atomic.AtomicReference<String?>()
            val latch = java.util.concurrent.CountDownLatch(1)
            instrumentationRunOnMain {
                activity.getBridge().getWebView().evaluateJavascript("Boolean($expression)") {
                    result.set(it)
                    latch.countDown()
                }
            }
            if (latch.await(2, java.util.concurrent.TimeUnit.SECONDS) && result.get() == "true") return true
            SystemClock.sleep(100)
        }
        return false
    }

    private fun instrumentationRunOnMain(block: () -> Unit) {
        InstrumentationRegistry.getInstrumentation().runOnMainSync(block)
    }
}
