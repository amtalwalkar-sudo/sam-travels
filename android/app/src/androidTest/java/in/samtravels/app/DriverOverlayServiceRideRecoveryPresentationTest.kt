package `in`.samtravels.app

import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import androidx.test.ext.junit.runners.AndroidJUnit4

/** Startup recovery commits authorised ride actions once; expired GPS fails only its sidecar. */
@RunWith(AndroidJUnit4::class)
class DriverOverlayServiceRideRecoveryPresentationTest : DriverOverlayServicePresentationTestSupport() {
    @Test fun overlayStartupCommitsExpiredStartRideAndFailsOnlyEvidenceSidecar() {
        assertExpiredRideCommandCommitsWithoutGps("start_ride", "overlay-startup-start-ride")
    }

    @Test fun overlayStartupCommitsExpiredEndRideAndFailsOnlyEvidenceSidecar() {
        assertExpiredRideCommandCommitsWithoutGps("end_ride", "overlay-startup-end-ride")
    }

    @Test fun overlayStartupCommitsExpiredCancelRideAndFailsOnlyEvidenceSidecar() {
        assertExpiredRideCommandCommitsWithoutGps("cancel_ride", "overlay-startup-cancel-ride")
    }

    private fun assertExpiredRideCommandCommitsWithoutGps(eventType: String, tripId: String) {
        require(eventType in setOf("start_ride", "end_ride", "cancel_ride"))
        val commandId = "overlay-startup-$eventType"
        val priorState = if (eventType == "end_ride") "trip_active" else "going_to_pickup"
        val nextState = if (eventType == "start_ride") "trip_active" else "shift_active"
        val tripIdForState = "overlay-active-trip-$tripId"
        var transitionAt = ""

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
            val revisionBefore = DriverWorkflowStore.snapshot(db).optInt("revision")
            val eventsBefore = DriverWorkflowStore.listEvents(db).size
            val outboxBefore = db.records().list().count { it.id.startsWith("driver-outbox:") }
            val financialObligationsBefore = db.records().list()
                .filter { it.id.startsWith("work:trip-financial-obligation:") }
                .associate { it.id to it.json }

            transitionAt = java.time.Instant.now().minusSeconds(180).toString()
            val command = JSONObject()
                .put("schemaVersion", 1).put("workflowVersion", 2)
                .put("commandId", commandId).put("eventId", commandId)
                .put("eventType", eventType).put("originSurface", "native_overlay")
                .put("transitionAt", transitionAt)
                .put("expectedPriorState", priorState)
                .put("expectedRevision", revisionBefore)
                .put("idempotencyKey", commandId)

            DriverWorkflowStore.queue(db, command)
            restartOverlayService(InstrumentationRegistry.getInstrumentation().targetContext)

            assertTrue("Native startup must commit the authorised $eventType exactly once", waitUntil(15_000) {
                DriverWorkflowStore.listEvents(db).any { it.optString("eventId") == commandId } &&
                    DriverWorkflowStore.listIntents(db).any {
                        it.optJSONObject("command")?.optString("eventId") == commandId &&
                            it.optString("status") == "recorded"
                    }
            })
            assertTrue("Expired $eventType evidence must become a failed sidecar", waitUntil(15_000) {
                LocationEvidenceStore.getDriverEvent(db, commandId)?.let {
                    it.optString("status") == "failed" &&
                        it.optString("reason") == "gps_recovery_window_expired"
                } == true
            })
            val snapshot = DriverWorkflowStore.snapshot(db)
            assertEquals(nextState, snapshot.getString("state"))
            assertEquals(revisionBefore + 1, snapshot.getInt("revision"))
            val event = DriverWorkflowStore.listEvents(db).single { it.optString("eventId") == commandId }
            assertEquals(eventType, event.getJSONObject("command").getString("eventType"))
            assertFalse("GPS evidence must remain outside the immutable Work event", event.has("gps"))
            assertEquals(eventsBefore + 1, DriverWorkflowStore.listEvents(db).size)
            assertEquals(outboxBefore + 1,
                db.records().list().count { it.id.startsWith("driver-outbox:") })
            val obligationsAfter = db.records().list()
                .filter { it.id.startsWith("work:trip-financial-obligation:") }
                .associate { it.id to it.json }
            if (eventType == "end_ride" || eventType == "cancel_ride") {
                assertEquals("Ride completion/cancellation must create its financial obligation at business commit",
                    financialObligationsBefore.size + 1, obligationsAfter.size)
                val obligation = JSONObject(obligationsAfter["work:trip-financial-obligation:$tripIdForState"]!!)
                    .getJSONObject("data")
                assertEquals("pending", obligation.getString("status"))
                assertEquals(commandId, obligation.getString(
                    if (eventType == "end_ride") "endRideEventId" else "cancellationEventId",
                ))
            } else {
                assertEquals(financialObligationsBefore, obligationsAfter)
            }
            assertNotNull("Committed ride action must have a durable outbox row",
                db.records().get("driver-outbox:${revisionBefore + 1}"))
            assertTrue("Recorded ride event must not be recovered or replayed",
                DriverWorkflowEngine(db).prepareRecovery() is DriverWorkflowEngine.Recovery.None)
        }
    }
}
