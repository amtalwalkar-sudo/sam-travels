package `in`.samtravels.app

import android.location.Location
import android.os.SystemClock
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.time.Instant

/** Exercises immediate overlay commits and independent event-scoped background GPS evidence. */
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
                    val evidenceStatus = DriverWorkflowStore.getGpsEvidence(db, eventId)!!.getString("status")
                    assertTrue("Evidence may still be pending or may already have verified from the independent provider",
                        evidenceStatus == "pending" || evidenceStatus == "verified")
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

    @Test fun actualOverlaySwipeCommitsBusinessEventBeforeBackgroundGpsEvidence() {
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
                assertEquals(0, intentsBefore)
                val sliderReady = waitUntil(10_000) {
                    findOverlayNode(ui) {
                        it.className?.toString() == "android.widget.SeekBar" &&
                            it.contentDescription?.toString()?.startsWith("Swipe to ") == true && it.isEnabled
                    } != null
                }
                assertTrue("Active native overlay must expose its enabled workflow swipe", sliderReady)
                val slider = findOverlayNode(ui) {
                    it.className?.toString() == "android.widget.SeekBar" &&
                        it.contentDescription?.toString()?.startsWith("Swipe to ") == true && it.isEnabled
                } ?: throw AssertionError("Overlay swipe not attached")
                val bounds = android.graphics.Rect().also { slider.getBoundsInScreen(it) }
                swipeAt(ui, bounds.left + 6, bounds.centerY(), bounds.right - 6, bounds.centerY())

                assertTrue("A real overlay swipe must commit before GPS returns", waitUntil(10_000) {
                    DriverWorkflowStore.snapshot(db).optString("state") == "going_to_pickup" &&
                        DriverWorkflowStore.snapshot(db).optInt("revision") == revisionBefore + 1 &&
                        DriverWorkflowStore.listEvents(db).size == eventsBefore + 1
                })
                val intent = DriverWorkflowStore.listIntents(db).single { row ->
                    row.optJSONObject("command")?.optString("eventType") == "trip_create"
                }
                val command = intent.getJSONObject("command")
                val eventId = command.getString("eventId")
                assertEquals("native_overlay", command.getString("originSurface"))
                assertEquals("recorded", intent.getString("status"))
                assertEquals("pending", DriverWorkflowStore.getGpsEvidence(db, eventId)!!.getString("status"))
                assertNotNull("Committed native action must have a durable outbox row",
                    db.records().get("driver-outbox:${revisionBefore + 1}"))

                assertTrue("Background GPS worker must be independent of the overlay action lock", waitUntil(10_000) {
                    locationSource.requestCount == 1 && locationSource.activeListenerCount() == 1
                })
                assertEquals("The action remains recorded while evidence is pending",
                    "recorded", DriverWorkflowStore.getIntent(db, eventId)!!.getString("status"))
                assertEquals(revisionBefore + 1, DriverWorkflowStore.snapshot(db).optInt("revision"))

                val fix = Location("gps").apply {
                    latitude = 19.076
                    longitude = 72.8777
                    accuracy = 8f
                    time = System.currentTimeMillis()
                    elapsedRealtimeNanos = SystemClock.elapsedRealtimeNanos()
                }
                InstrumentationRegistry.getInstrumentation().runOnMainSync {
                    locationSource.deliverAll(fix)
                }
                assertTrue("GPS evidence must verify independently after the action is already recorded",
                    waitUntil(10_000) {
                        DriverWorkflowStore.getGpsEvidence(db, eventId)?.optString("status") == "verified"
                    })

                val event = DriverWorkflowStore.listEvents(db).single { it.optString("eventId") == eventId }
                assertEquals("native_overlay", event.getJSONObject("command").getString("originSurface"))
                assertEquals("overlay-person", event.getJSONObject("createdBy").getString("personId"))
                assertEquals("driver", event.getJSONObject("createdBy").getString("role"))
                assertEquals("overlay-shift-$tripId", event.getJSONObject("command")
                    .getJSONObject("tripContext").getString("shiftId"))
                assertTrue("The immutable business event remains GPS-independent", !event.has("gps"))
                assertEquals("recorded", DriverWorkflowStore.getIntent(db, eventId)!!.getString("status"))
                assertTrue("The worker releases its provider listener",
                    waitUntil(5_000) { locationSource.activeListenerCount() == 0 && locationSource.listener == null })
            }
        } finally {
            DriverLocationSourceFactory.overrideForTests = null
            DriverOverlayDatabaseFactory.databaseNameOverrideForTests = null
        }
    }
}
