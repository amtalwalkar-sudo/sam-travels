package `in`.samtravels.app

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import androidx.test.ext.junit.runners.AndroidJUnit4

/** An expired GPS window fails only evidence; the already-authorised shift start still commits once. */
@RunWith(AndroidJUnit4::class)
class DriverOverlayServiceShiftStartRecoveryPresentationTest : DriverOverlayServicePresentationTestSupport() {
    @Test fun overlayStartupCommitsExpiredShiftStartAndFailsOnlyItsEvidenceSidecar() {
        val commandId = "overlay-startup-expired-shift-start"
        var transitionAt = ""
        var eventsBefore = emptyList<String>()
        var outboxBefore = emptyMap<String, String>()
        var obligationsBefore = emptyMap<String, String>()

        withAttachedOverlay(
            tripId = "overlay-shift-start-recovery",
            prepare = { db, now ->
                val idle = JSONObject().put("schemaVersion", 1).put("revision", 0).put("state", "idle")
                db.records().put(StoredRecord("driver-state", JSONObject().put("value", idle).toString(), 1, now))
                transitionAt = java.time.Instant.now().minusSeconds(180).toString()
                val assignmentRow = db.records().get("feature:driver-records:assignment:overlay-driver")
                    ?: error("overlay_assignment_missing")
                val assignmentEnvelope = JSONObject(assignmentRow.json)
                val assignmentData = assignmentEnvelope.getJSONObject("data")
                val assignments = assignmentData.getJSONArray("assignments")
                assignments.getJSONObject(0).put(
                    "assignedAt", java.time.Instant.parse(transitionAt).minusSeconds(600).toString(),
                )
                assignmentEnvelope.put("data", assignmentData)
                    .put("updatedAt", now)
                db.records().put(StoredRecord(assignmentRow.id, assignmentEnvelope.toString(),
                    assignmentRow.schemaVersion, now))
                val command = JSONObject()
                    .put("schemaVersion", 1).put("workflowVersion", 2)
                    .put("commandId", commandId).put("eventId", commandId)
                    .put("eventType", "shift_start").put("originSurface", "pwa")
                    .put("transitionAt", transitionAt)
                    .put("expectedPriorState", "idle").put("expectedRevision", 0)
                    .put("idempotencyKey", commandId)
                    .put("odometer", JSONObject().put("schemaVersion", 1).put("readingKm", 52000))
                    .put("driverContext", JSONObject().put("schemaVersion", 1)
                        .put("driverId", "overlay-driver")
                        .put("assignmentId", "overlay-assignment")
                        .put("vehicleId", "feature:vehicle:MH01OV1234"))
                DriverWorkflowStore.queue(db, command)
                eventsBefore = DriverWorkflowStore.listEvents(db).map { it.toString() }
                outboxBefore = db.records().list().filter { it.id.startsWith("driver-outbox:") }
                    .associate { it.id to it.json }
                obligationsBefore = db.records().list()
                    .filter { it.id.startsWith("work:trip-financial-obligation:") }
                    .associate { it.id to it.json }
            },
            expectedFormLabel = null,
        ) { _, db ->
            assertTrue("Startup recovery must commit the authorised shift_start exactly once", waitUntil(15_000) {
                DriverWorkflowStore.listEvents(db).any { it.optString("eventId") == commandId } &&
                    DriverWorkflowStore.listIntents(db).any {
                        it.optJSONObject("command")?.optString("eventId") == commandId &&
                            it.optString("status") == "recorded"
                    }
            })
            assertTrue("Expired evidence must reach a terminal failed sidecar", waitUntil(15_000) {
                LocationEvidenceStore.getDriverEvent(db, commandId)?.let {
                    it.optString("status") == "failed" &&
                        it.optString("reason") == "gps_recovery_window_expired"
                } == true
            })
            val snapshot = DriverWorkflowStore.snapshot(db)
            assertEquals("shift_active", snapshot.getString("state"))
            assertEquals(1, snapshot.getInt("revision"))
            assertEquals(transitionAt, snapshot.getString("shiftStartedAt"))
            val event = DriverWorkflowStore.listEvents(db).single { it.optString("eventId") == commandId }
            assertEquals("shift_start", event.getJSONObject("command").getString("eventType"))
            assertFalse("GPS evidence must remain outside the immutable Work event", event.has("gps"))
            assertNotNull("Committed shift start must have a durable outbox row",
                db.records().get("driver-outbox:1"))
            assertEquals(eventsBefore.size + 1, DriverWorkflowStore.listEvents(db).size)
            assertEquals(outboxBefore.size + 1,
                db.records().list().count { it.id.startsWith("driver-outbox:") })
            assertEquals(obligationsBefore, db.records().list()
                .filter { it.id.startsWith("work:trip-financial-obligation:") }
                .associate { it.id to it.json })
            val selected = JSONObject(db.records().get("work:selected-driver")!!.json).getJSONObject("data")
            assertEquals("The committed shift must retain its selected-driver lock",
                commandId, selected.getString("lockedShiftId"))
            assertEquals(snapshot.toString(), DriverWorkflowEngine(db).snapshot().toString())
            assertTrue("A recorded event must not be offered for recovery again",
                DriverWorkflowEngine(db).prepareRecovery() is DriverWorkflowEngine.Recovery.None)
            val forbiddenOverlayShiftStart = JSONObject()
                .put("eventType", "shift_start")
                .put("originSurface", "native_overlay")
            assertEquals("Overlay must not gain authority to originate shift start",
                "shift_command_requires_pwa_origin",
                runCatching { DriverWorkflowEngine(db).queueCommand(forbiddenOverlayShiftStart) }
                    .exceptionOrNull()?.message)
        }
    }
}
