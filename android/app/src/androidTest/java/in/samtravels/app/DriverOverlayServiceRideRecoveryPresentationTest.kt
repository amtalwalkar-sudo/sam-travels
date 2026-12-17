package `in`.samtravels.app

import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import androidx.test.ext.junit.runners.AndroidJUnit4

/** Startup recovery coverage for ride commands handled by the native overlay. */
@RunWith(AndroidJUnit4::class)
class DriverOverlayServiceRideRecoveryPresentationTest : DriverOverlayServicePresentationTestSupport() {
    @Test fun overlayStartupRecoveryRetainsExpiredStartRideIntentWithoutPartialWrites() {
        assertExpiredRideCommandRetainedOnOverlayRestart("start_ride", "overlay-startup-start-ride")
    }

    @Test fun overlayStartupRecoveryRetainsExpiredEndRideIntentWithoutPartialWrites() {
        assertExpiredRideCommandRetainedOnOverlayRestart("end_ride", "overlay-startup-end-ride")
    }

    @Test fun overlayStartupRecoveryRetainsExpiredCancelRideIntentWithoutPartialWrites() {
        assertExpiredRideCommandRetainedOnOverlayRestart("cancel_ride", "overlay-startup-cancel-ride")
    }

    private fun assertExpiredRideCommandRetainedOnOverlayRestart(eventType: String, tripId: String) {
        require(eventType in setOf("start_ride", "end_ride", "cancel_ride"))
        val commandId = "overlay-startup-$eventType"
        val priorState = if (eventType == "end_ride") "trip_active" else "going_to_pickup"
        val tripIdForState = "overlay-active-trip-$tripId"

        withAttachedOverlay(
            tripId,
            { db, now ->
                val row = db.records().get("driver-state") ?: error("driver_state_missing")
                val envelope = JSONObject(row.json)
                val state = envelope.getJSONObject("value")
                state.put("state", priorState)
                    .put("activeTripId", tripIdForState)
                    .put("tripContext", JSONObject()
                        .put("schemaVersion", 1)
                        .put("shiftId", "overlay-shift-$tripId")
                        .put("driverId", "overlay-driver")
                        .put("assignmentId", "overlay-assignment")
                        .put("vehicleId", "feature:vehicle:MH01OV1234")
                        .put("operationalDate", java.time.LocalDate.now(java.time.ZoneOffset.UTC).toString()))
                if (eventType == "end_ride") {
                    state.put("tripStartedAt", java.time.Instant.now().minusSeconds(600).toString())
                } else {
                    state.remove("tripStartedAt")
                }
                envelope.put("value", state)
                db.records().put(StoredRecord("driver-state", envelope.toString(), 1, now))
            },
            expectedFormLabel = null,
        ) { _, db ->
            val stateBefore = DriverWorkflowStore.snapshot(db).toString()
            val revisionBefore = DriverWorkflowStore.snapshot(db).optInt("revision")
            val eventsBefore = DriverWorkflowStore.listEvents(db).map { it.toString() }
            val outboxBefore = db.records().list()
                .filter { it.id.startsWith("driver-outbox:") }
                .associate { it.id to it.json }
            val financialObligationsBefore = db.records().list()
                .filter { it.id.startsWith("work:trip-financial-obligation:") }
                .associate { it.id to it.json }
            
            val transitionAt = java.time.Instant.now().minusSeconds(180)
            val command = JSONObject()
                .put("schemaVersion", 1).put("workflowVersion", 2)
                .put("commandId", commandId).put("eventId", commandId)
                .put("eventType", eventType).put("originSurface", "native_overlay")
                .put("transitionAt", transitionAt.toString())
                .put("expectedPriorState", priorState)
                .put("expectedRevision", revisionBefore)
                .put("idempotencyKey", commandId)

            DriverWorkflowStore.queue(db, command)
            assertEquals("Pending ride command must not commit an event before recovery",
                eventsBefore, DriverWorkflowStore.listEvents(db).map { it.toString() })
            assertEquals("Pending ride command must not write an outbox entry",
                outboxBefore, db.records().list().filter { it.id.startsWith("driver-outbox:") }
                    .associate { it.id to it.json })

            restartOverlayService(InstrumentationRegistry.getInstrumentation().targetContext)

            assertTrue("Native startup must retain expired $eventType for attention", waitUntil {
                val row = db.records().get("driver-intent:$commandId") ?: return@waitUntil false
                val intent = JSONObject(row.json)
                intent.optString("status") == "needs_attention" &&
                    intent.optString("reason") == "gps_recovery_window_expired"
            })
            val recoveredIntent = JSONObject(db.records().get("driver-intent:$commandId")!!.json)
            assertEquals(eventType, recoveredIntent.getJSONObject("command").getString("eventType"))
            assertEquals(commandId, recoveredIntent.getJSONObject("command").getString("eventId"))
            assertEquals("needs_attention", recoveredIntent.getString("status"))
            assertEquals("gps_recovery_window_expired", recoveredIntent.getString("reason"))
            assertEquals("Expired GPS evidence must not change the active ride snapshot",
                stateBefore, DriverWorkflowStore.snapshot(db).toString())
            assertEquals("Expired GPS evidence must not advance the workflow revision",
                revisionBefore, DriverWorkflowStore.snapshot(db).optInt("revision"))
            assertEquals("Expired GPS evidence must not append a workflow event",
                eventsBefore, DriverWorkflowStore.listEvents(db).map { it.toString() })
            assertEquals("Expired GPS evidence must not create an outbox entry",
                outboxBefore, db.records().list().filter { it.id.startsWith("driver-outbox:") }
                    .associate { it.id to it.json })
            assertEquals("Expired GPS evidence must not create a completed-ride financial obligation",
                financialObligationsBefore, db.records().list()
                    .filter { it.id.startsWith("work:trip-financial-obligation:") }
                    .associate { it.id to it.json })
            db.records().remove("driver-intent:$commandId")
        }
    }

}
