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
        var eventsBefore = emptyList<String>()
        var outboxBefore = emptyMap<String, String>()
        try {
            InstrumentationRegistry.getInstrumentation().runOnMainSync {
                DriverLocationSourceFactory.overrideForTests = source
            }
            withAttachedOverlay(
                tripId = tripId,
                prepare = { db, _ ->
                    eventsBefore = DriverWorkflowStore.listEvents(db).map { it.toString() }
                    outboxBefore = db.records().list().filter { it.id.startsWith("driver-outbox:") }
                        .associate { it.id to it.json }
                    val pending = DriverWorkflowEngine(db).queueOverlayTripTransition("trip_create")
                    assertEquals("pending_location", pending.getString("status"))
                    assertEquals("trip_create", pending.getJSONObject("command").getString("eventType"))
                },
                databaseName = "overlay-service-gps-restart.db",
                expectedFormLabel = null,
            ) { ui, db ->
                assertTrue("Startup recovery must commit the authorised action and start independent GPS capture",
                    waitUntil(15_000) {
                        val event = DriverWorkflowStore.listEvents(db).lastOrNull()
                        val id = event?.optString("eventId").orEmpty()
                        event?.getJSONObject("command")?.optString("eventType") == "trip_create" &&
                            DriverWorkflowStore.snapshot(db).optString("state") == "going_to_pickup" &&
                            LocationEvidenceStore.getDriverEvent(db, id)?.optString("status") == "pending" &&
                            source.requestCount == 1 && source.activeListenerCount() == 1
                    })
                val committedBeforeRestart = DriverWorkflowStore.listEvents(db).last()
                val command = committedBeforeRestart.getJSONObject("command")
                val eventId = command.getString("eventId")
                val transitionAt = Instant.parse(command.getString("transitionAt"))

                restartOverlayService(InstrumentationRegistry.getInstrumentation().targetContext)

                assertTrue("Service recreation must not duplicate or cancel the independent GPS worker",
                    waitUntil(10_000) {
                        isOverlayServiceRunning(InstrumentationRegistry.getInstrumentation().targetContext) &&
                            source.requestCount == 1 && source.activeListenerCount() == 1 &&
                            DriverWorkflowStore.listEvents(db).count { it.optString("eventId") == eventId } == 1
                    })
                val fix = Location("gps").apply {
                    latitude = 19.076
                    longitude = 72.8777
                    accuracy = 8f
                    time = transitionAt.toEpochMilli()
                    elapsedRealtimeNanos = SystemClock.elapsedRealtimeNanos()
                }
                InstrumentationRegistry.getInstrumentation().runOnMainSync { source.deliver(fix) }

                assertTrue("Independent worker must verify the event-scoped GPS sidecar",
                    waitUntil(15_000) {
                        LocationEvidenceStore.getDriverEvent(db, eventId)?.optString("status") == "verified"
                    })
                val committed = DriverWorkflowStore.listEvents(db).single { it.optString("eventId") == eventId }
                assertEquals("native_overlay", committed.getJSONObject("command").getString("originSurface"))
                assertEquals("recorded", DriverWorkflowStore.listIntents(db).single {
                    it.optJSONObject("command")?.optString("eventId") == eventId
                }.getString("status"))
                assertEquals("Exactly one business event is committed across service restart",
                    eventsBefore.size + 1, DriverWorkflowStore.listEvents(db).size)
                assertEquals("Exactly one outbox entry is committed across service restart",
                    outboxBefore.size + 1,
                    db.records().list().count { it.id.startsWith("driver-outbox:") })
                assertTrue("Worker listener must be released after evidence verification",
                    waitUntil(5_000) {
                        source.removeCount == 1 && source.activeListenerCount() == 0 && source.listener == null
                    })
                assertEquals("The committed event retains its original identity",
                    eventId, committed.optString("eventId"))
                assertEquals("The transition timestamp remains the original durable command time",
                    transitionAt.toString(), committed.getJSONObject("command").getString("transitionAt"))
                assertEquals("No pre-existing event is rewritten",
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
