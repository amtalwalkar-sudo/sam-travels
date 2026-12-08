package `in`.samtravels.app

import android.location.Location
import android.location.LocationListener
import android.os.Looper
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

/** Exercises the real overlay gesture, service command path, GPS callback and Room commit. */
@RunWith(AndroidJUnit4::class)
class DriverOverlayWorkflowAcceptanceTest : DriverOverlayServicePresentationTestSupport() {
    @Test fun eachNativeOverlayTransitionRecordsImmediatelyWhileGpsEvidenceRunsIndependently() {
        val tripId = "overlay-six-event-gps-matrix"
        val locationSource = OverlayFakeLocationSource()
        val expected = listOf(
            "trip_create" to "going_to_pickup",
            "cancel_ride" to "shift_active",
            "trip_create" to "going_to_pickup",
            "start_ride" to "trip_active",
            "end_ride" to "shift_active",
        )
        try {
            InstrumentationRegistry.getInstrumentation().runOnMainSync {
                DriverLocationSourceFactory.overrideForTests = locationSource
            }
            withAttachedOverlay(
                tripId,
                { _, _ -> Unit },
                databaseName = "overlay-six-event-gps-matrix.db",
                expectedFormLabel = null,
            ) { ui, db ->
                val initialEventCount = DriverWorkflowStore.listEvents(db).size
                assertEquals(0, DriverWorkflowStore.listIntents(db).size)
                val eventIds = mutableListOf<String>()
                val transitionTimes = mutableListOf<Instant>()

                expected.forEachIndexed { index, (eventType, nextState) ->
                    val sliderReady = waitUntil(10_000) {
                        findOverlayNode(ui) {
                            it.className?.toString() == "android.widget.SeekBar" &&
                                it.contentDescription?.toString()?.startsWith("Swipe to ") == true && it.isEnabled
                        } != null
                    }
                    assertTrue("Overlay action must remain available while earlier GPS evidence is pending", sliderReady)
                    val slider = findOverlayNode(ui) {
                        it.className?.toString() == "android.widget.SeekBar" &&
                            it.contentDescription?.toString()?.startsWith("Swipe to ") == true && it.isEnabled
                    } ?: throw AssertionError("Overlay action node unavailable")
                    val bounds = android.graphics.Rect().also { slider.getBoundsInScreen(it) }
                    if (eventType == "cancel_ride") clickText(ui, "Cancel ride")
                    else swipeAt(ui, bounds.left + 6, bounds.centerY(), bounds.right - 6, bounds.centerY())

                    // The business transition, immutable event, outbox and pending
                    // evidence sidecar must be durable before any GPS callback.
                    assertTrue("$eventType must commit without waiting for GPS", waitUntil(10_000) {
                        DriverWorkflowStore.snapshot(db).optString("state") == nextState &&
                            DriverWorkflowStore.listEvents(db).size == initialEventCount + index + 1 &&
                            DriverWorkflowStore.listIntents(db).any { intent ->
                                intent.optJSONObject("command")?.optString("eventType") == eventType &&
                                    intent.optString("status") == "recorded"
                            }
                    })
                    val intent = DriverWorkflowStore.listIntents(db).last { row ->
                        row.optJSONObject("command")?.optString("eventType") == eventType
                    }
                    val command = intent.getJSONObject("command")
                    val eventId = command.getString("eventId")
                    assertTrue("Every action has a unique stable event ID", eventIds.add(eventId))
                    val transitionAt = Instant.parse(command.getString("transitionAt"))
                    transitionTimes.add(transitionAt)
                    assertEquals("pending", DriverWorkflowStore.getGpsEvidence(db, eventId)!!.getString("status"))
                    val committedEvent = DriverWorkflowStore.listEvents(db).single { it.optString("eventId") == eventId }
                    assertTrue("GPS must not be embedded in the business event", !committedEvent.has("gps"))

                    // A separate durable worker acquires location. The next driver
                    // action remains enabled while this event's listener is active.
                    assertTrue("$eventType must schedule its independent GPS worker", waitUntil(10_000) {
                        locationSource.requestCount >= index + 1 &&
                            locationSource.activeListenerCount() >= 1
                    })

                    if (index % 2 == 1 || index == expected.lastIndex) {
                        val fix = Location("gps").apply {
                            latitude = 19.076 + index * 0.0001
                            longitude = 72.8777 + index * 0.0001
                            accuracy = 8f
                            time = System.currentTimeMillis()
                            elapsedRealtimeNanos = SystemClock.elapsedRealtimeNanos()
                        }
                        InstrumentationRegistry.getInstrumentation().runOnMainSync {
                            locationSource.deliverAll(fix)
                        }
                        val batchStart = if (index % 2 == 1) index - 1 else index
                        assertTrue("Event-scoped evidence must verify without replaying any action", waitUntil(10_000) {
                            eventIds.subList(batchStart, index + 1).all { id ->
                                DriverWorkflowStore.getGpsEvidence(db, id)?.optString("status") == "verified"
                            }
                        })
                        assertTrue("Every accepted fix remains inside its own event window", transitionTimes
                            .subList(batchStart, index + 1).all {
                                kotlin.math.abs(System.currentTimeMillis() - it.toEpochMilli()) <= 30_000L
                            })
                    }

                    if (eventType == "cancel_ride") {
                        setText(ui, "Required cancellation fee in rupees", "0")
                        clickText(ui, "SAVE CANCELLATION FEE")
                        assertTrue("Cancellation fee obligation is resolved", waitUntil {
                            DriverCancellationFeeStore.pendingObligation(db) == null
                        })
                    }
                }

                assertEquals("Every supported transition schedules one event-scoped background capture",
                    expected.size, locationSource.requestCount)
                assertTrue("All background listeners are cleaned up",
                    waitUntil(5_000) { locationSource.activeListenerCount() == 0 && locationSource.listener == null })
                assertEquals(expected.size, DriverWorkflowStore.listEvents(db).size - initialEventCount)
                eventIds.forEach { id ->
                    assertEquals("verified", DriverWorkflowStore.getGpsEvidence(db, id)!!.getString("status"))
                    assertEquals(id, DriverWorkflowStore.getGpsEvidence(db, id)!!.getString("subjectId"))
                }
                assertEquals("No action was duplicated", expected.size,
                    DriverWorkflowStore.listIntents(db).count { it.optString("status") == "recorded" })
                assertEquals("Every action has one outbox row", expected.size,
                    db.records().list().count { it.id.startsWith("driver-outbox:") })
            }
        } finally {
            DriverLocationSourceFactory.overrideForTests = null
            DriverOverlayDatabaseFactory.databaseNameOverrideForTests = null
        }
    }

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
                            "financialObligationPresent" to (DriverTripFinancialStore.pendingObligations(db).isNotEmpty() ||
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

                    assertTrue("A real overlay swipe must queue a native workflow command; hierarchy=${describeNodes(ui)}", waitUntil {
                        DriverWorkflowStore.listIntents(db).size == intentsBefore + 1 &&
                            locationSource.listener != null
                    })
                    val intent = DriverWorkflowStore.listIntents(db).single { row ->
                        row.optJSONObject("command")?.optString("eventType") == "trip_create"
                    }
                    val command = intent.getJSONObject("command")
                    assertEquals("native_overlay", command.getString("originSurface"))
                    assertEquals("pending_location", intent.getString("status"))
                    assertEquals(revisionBefore, DriverWorkflowStore.snapshot(db).optInt("revision"))

                    val transitionAt = Instant.parse(command.getString("transitionAt"))
                    val fix = Location("gps").apply {
                        latitude = 19.076
                        longitude = 72.8777
                        accuracy = 8f
                        time = transitionAt.toEpochMilli()
                        elapsedRealtimeNanos = SystemClock.elapsedRealtimeNanos()
                    }
                    InstrumentationRegistry.getInstrumentation().runOnMainSync {
                        locationSource.deliver(fix)
                    }

                    assertTrue("Valid GPS evidence must commit the trip transition", waitUntil(10_000) {
                        DriverWorkflowStore.snapshot(db).optString("state") == "going_to_pickup" &&
                            DriverWorkflowStore.listEvents(db).size == eventsBefore + 1
                    })
                    val event = DriverWorkflowStore.listEvents(db).single { it.optString("eventId") == command.getString("eventId") }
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
