package `in`.samtravels.app

import android.location.Location
import android.os.SystemClock
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.time.Instant

/**
 * Exercises the production foreground service restart boundary while a valid
 * event-scoped GPS request is pending in the shared Room workflow.
 */
@RunWith(AndroidJUnit4::class)
class DriverOverlayServiceGpsRestartAcceptanceTest : DriverOverlayServicePresentationTestSupport() {
    @Test fun serviceRestartReacquiresPersistedGpsCommandAndCommitsExactlyOnce() {
        val tripId = "overlay-service-gps-restart"
        val source = OverlayFakeLocationSource()
        try {
            InstrumentationRegistry.getInstrumentation().runOnMainSync {
                DriverLocationSourceFactory.overrideForTests = source
            }
            withAttachedOverlay(
                tripId = tripId,
                prepare = { db, _ ->
                    val pending = DriverWorkflowEngine(db).queueOverlayTripTransition("trip_create")
                    assertEquals("pending_location", pending.getString("status"))
                    assertEquals("trip_create", pending.getJSONObject("command").getString("eventType"))
                },
                databaseName = "overlay-service-gps-restart.db",
                expectedFormLabel = null,
            ) { ui, db ->
                assertTrue("Initial service host must acquire the already-persisted command",
                    waitUntil(10_000) {
                        source.requestCount == 1 && source.activeListenerCount() == 1 &&
                            DriverWorkflowStore.firstPendingLocation(db) != null
                    })
                val originalIntent = DriverWorkflowStore.firstPendingLocation(db)!!
                val command = originalIntent.getJSONObject("command")
                val eventId = command.getString("eventId")
                val transitionAt = Instant.parse(command.getString("transitionAt"))
                val eventsBefore = DriverWorkflowStore.listEvents(db).map { it.toString() }
                val outboxBefore = db.records().list().filter { it.id.startsWith("driver-outbox:") }
                    .associate { it.id to it.json }

                restartOverlayService(InstrumentationRegistry.getInstrumentation().targetContext)

                assertTrue("Old host must release its GPS listener before the new host registers",
                    waitUntil(10_000) {
                        source.requestCount == 2 && source.removeCount >= 1 &&
                            source.activeListenerCount() == 1 && source.listener != null
                    })
                val fix = Location("gps").apply {
                    latitude = 19.076
                    longitude = 72.8777
                    accuracy = 8f
                    time = transitionAt.toEpochMilli()
                    elapsedRealtimeNanos = SystemClock.elapsedRealtimeNanos()
                }
                InstrumentationRegistry.getInstrumentation().runOnMainSync {
                    source.deliver(fix)
                }

                assertTrue("Fresh foreground service must commit the recovered command",
                    waitUntil(10_000) {
                        DriverWorkflowStore.listEvents(db).count { it.optString("eventId") == eventId } == 1 &&
                            DriverWorkflowStore.snapshot(db).optString("state") == "going_to_pickup"
                    })
                val committed = DriverWorkflowStore.listEvents(db).single { it.optString("eventId") == eventId }
                assertEquals("native_overlay", committed.getJSONObject("command").getString("originSurface"))
                assertEquals("recorded", DriverWorkflowStore.listIntents(db).single {
                    it.optJSONObject("command")?.optString("eventId") == eventId
                }.getString("status"))
                assertEquals("Exactly one workflow event is appended after service restart",
                    eventsBefore.size + 1, DriverWorkflowStore.listEvents(db).size)
                assertEquals("Exactly one outbox entry is appended after service restart",
                    outboxBefore.size + 1,
                    db.records().list().count { it.id.startsWith("driver-outbox:") })
                assertTrue("Both old and fresh service hosts must release their GPS listeners",
                    waitUntil(5_000) {
                        source.removeCount >= 2 && source.activeListenerCount() == 0 && source.listener == null
                    })
                assertEquals("The pending command retains its original event identity",
                    eventId, committed.optString("eventId"))
                assertEquals("The transition timestamp remains the original durable command time",
                    transitionAt.toString(), committed.getJSONObject("command").getString("transitionAt"))
                assertEquals("No pre-restart event or outbox row is rewritten",
                    eventsBefore, DriverWorkflowStore.listEvents(db)
                        .filter { it.optString("eventId") != eventId }.map { it.toString() })
                assertTrue("Service diagnostics should show a real recreation",
                    shell(ui, "logcat -d -s DriverOverlayService:I").contains("service_destroyed"))
            }
        } finally {
            DriverLocationSourceFactory.overrideForTests = null
            DriverOverlayDatabaseFactory.databaseNameOverrideForTests = null
        }
    }
}
