package `in`.samtravels.app

import android.location.Location
import android.os.SystemClock
import android.view.accessibility.AccessibilityNodeInfo
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.time.Instant

/** Verifies the native swipe commits Work once and captures GPS in an independent durable sidecar. */
@RunWith(AndroidJUnit4::class)
class DriverOverlayGpsSidecarAcceptanceTest : DriverOverlayServicePresentationTestSupport() {
    @Test fun actualOverlaySwipeCommitsAttributedTripEventAfterGpsEvidence() {
        val databaseName = "overlay-native-workflow-acceptance.db"
        val tripId = "overlay-native-workflow-acceptance"
        val locationSource = OverlayFakeLocationSource()
        try {
            InstrumentationRegistry.getInstrumentation().runOnMainSync {
                DriverLocationSourceFactory.overrideForTests = locationSource
            }
            withAttachedOverlay(
                tripId,
                { _, _ -> Unit },
                databaseName = databaseName,
                expectedFormLabel = null,
            ) { ui, db ->
                    val revisionBefore = DriverWorkflowStore.snapshot(db).optInt("revision")
                    val eventsBefore = DriverWorkflowStore.listEvents(db).size
                    val intentsBefore = DriverWorkflowStore.listIntents(db).size
                    assertEquals("Isolated overlay fixture starts without queued workflow intents", 0, intentsBefore)
                    assertEquals("Overlay must not request GPS before an explicit swipe", 0, locationSource.requestCount)
                    val removalsBefore = locationSource.removeCount
                    val sliderReady = waitUntil(10_000) {
                        findOverlayNode(ui) {
                            it.className?.toString() == "android.widget.SeekBar" &&
                                it.contentDescription?.toString()?.startsWith("Swipe to ") == true && it.isEnabled
                        } != null
                    }
                    if (!sliderReady) {
                        val intents = DriverWorkflowStore.listIntents(db)
                        val snapshot = DriverWorkflowStore.snapshot(db)
                        val diagnostic = listOf(
                            "shiftContextPresent" to snapshot.has("shiftContext"),
                            "recoverableIntentPresent" to (DriverWorkflowStore.firstRecoverableIntent(db) != null),
                            "pendingLocationPresent" to (DriverWorkflowStore.firstPendingLocation(db) != null),
                            "financialObligationPresent" to (DriverCancellationFeeStore.pendingCompletedRideFinancialObligations(db).isNotEmpty() ||
                                DriverCancellationFeeStore.pendingObligation(db) != null),
                            "intentSetEmpty" to intents.isEmpty(),
                            "swipeContractActionPresent" to (DriverSwipePresentationContract.fromAssets(
                                InstrumentationRegistry.getInstrumentation().targetContext,
                            ).action(snapshot.optString("state")) != null),
                        ).joinToString(" ") { "${it.first}=${it.second}" }
                        val serviceDiagnostics = shell(ui, "logcat -d -s DriverOverlayService:I").takeLast(2500)
                        assertTrue("Overlay action did not become enabled; $diagnostic service=$serviceDiagnostics", sliderReady)
                    }
                    val slider = findOverlayNode(ui) {
                        it.className?.toString() == "android.widget.SeekBar" &&
                            it.contentDescription?.toString()?.startsWith("Swipe to ") == true && it.isEnabled
                    }
                    assertNotNull("Active native overlay must expose its enabled workflow swipe", slider)
                    val bounds = android.graphics.Rect().also { slider!!.getBoundsInScreen(it) }
                    swipeAt(ui, bounds.left + 6, bounds.centerY(), bounds.right - 6, bounds.centerY())

                    assertTrue("A real overlay swipe must commit a native workflow command and start sidecar capture; hierarchy=${describeNodes(ui)}", waitUntil(15_000) {
                        val intent = DriverWorkflowStore.listIntents(db).lastOrNull {
                            it.optJSONObject("command")?.optString("eventType") == "trip_create"
                        }
                        val id = intent?.optJSONObject("command")?.optString("eventId").orEmpty()
                        DriverWorkflowStore.listIntents(db).size == intentsBefore + 1 &&
                            DriverWorkflowStore.listEvents(db).size == eventsBefore + 1 &&
                            intent?.optString("status") == "recorded" &&
                            LocationEvidenceStore.getDriverEvent(db, id)?.optString("status") == "pending" &&
                            locationSource.listener != null
                    })
                    val intent = DriverWorkflowStore.listIntents(db).single { row ->
                        row.optJSONObject("command")?.optString("eventType") == "trip_create"
                    }
                    val command = intent.getJSONObject("command")
                    val eventId = command.getString("eventId")
                    assertEquals("native_overlay", command.getString("originSurface"))
                    assertEquals("recorded", intent.getString("status"))
                    assertEquals(revisionBefore + 1, DriverWorkflowStore.snapshot(db).optInt("revision"))

                    val transitionAt = Instant.parse(command.getString("transitionAt"))
                    val fix = Location("gps").apply {
                        latitude = 19.076
                        longitude = 72.8777
                        accuracy = 8f
                        time = transitionAt.toEpochMilli()
                        elapsedRealtimeNanos = SystemClock.elapsedRealtimeNanos()
                    }
                    InstrumentationRegistry.getInstrumentation().runOnMainSync { locationSource.deliver(fix) }

                    assertTrue("Valid GPS evidence verifies the sidecar without replaying the trip transition", waitUntil(15_000) {
                        LocationEvidenceStore.getDriverEvent(db, eventId)?.optString("status") == "verified"
                    })
                    assertEquals("GPS verification must not append a second Work event", eventsBefore + 1,
                        DriverWorkflowStore.listEvents(db).size)
                    val event = DriverWorkflowStore.listEvents(db).single { it.optString("eventId") == eventId }
                    assertTrue("Immutable Work event must not contain asynchronously acquired GPS", !event.has("gps"))
                    assertEquals("native_overlay", event.getJSONObject("command").getString("originSurface"))
                    assertEquals("overlay-person", event.getJSONObject("createdBy").getString("personId"))
                    assertEquals("driver", event.getJSONObject("createdBy").getString("role"))
                    assertEquals("overlay-shift-$tripId", event.getJSONObject("command")
                        .getJSONObject("tripContext").getString("shiftId"))
                    assertEquals(revisionBefore + 1, DriverWorkflowStore.snapshot(db).optInt("revision"))
                    assertEquals("recorded", DriverWorkflowStore.listIntents(db).single()
                        .getString("status"))
                    assertNotNull("Committed native action must have a durable outbox row",
                        db.records().get("driver-outbox:${revisionBefore + 1}"))
                    val listenerReleased = waitUntil(5_000) {
                        locationSource.removeCount == removalsBefore + 1 &&
                            locationSource.activeListenerCount() == 0 &&
                            locationSource.listener == null
                    }
                    if (!listenerReleased) {
                        val diagnostic = listOf(
                            "removeCountAdvanced" to (locationSource.removeCount == removalsBefore + 1),
                            "activeListenerSetEmpty" to (locationSource.activeListenerCount() == 0),
                            "listenerReferenceCleared" to (locationSource.listener == null),
                            "requestCountAdvanced" to (locationSource.requestCount == 1),
                            "requestCountIsSingle" to (locationSource.requestCount == 1),
                            "activeListenerCountIsSingle" to (locationSource.activeListenerCount() == 1),
                        ).joinToString(" ") { "${it.first}=${it.second}" } +
                            " requestCount=${locationSource.requestCount} activeListenerCount=${locationSource.activeListenerCount()}"
                        val serviceDiagnostics = shell(ui, "logcat -d -s DriverOverlayService:I").takeLast(5000)
                        assertTrue("Completed GPS request must release its listener; $diagnostic requests=${locationSource.requestTraces.joinToString(" || ")} service=$serviceDiagnostics", listenerReleased)
                    }
            }
        } finally {
            DriverLocationSourceFactory.overrideForTests = null
            DriverOverlayDatabaseFactory.databaseNameOverrideForTests = null
        }
    }
}
