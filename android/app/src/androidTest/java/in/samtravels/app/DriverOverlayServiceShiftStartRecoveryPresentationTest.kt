package `in`.samtravels.app

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import androidx.test.ext.junit.runners.AndroidJUnit4

/** Native overlay startup recovery must run for shift_start while workflow state is idle. */
@RunWith(AndroidJUnit4::class)
class DriverOverlayServiceShiftStartRecoveryPresentationTest : DriverOverlayServicePresentationTestSupport() {
    @Test fun overlayStartupRecoveryRetainsExpiredShiftStartIntentForAttentionWithoutPartialWrites() {
        val commandId = "overlay-startup-expired-shift-start"
        var snapshotBefore = ""
        var eventsBefore = emptyList<String>()
        var outboxBefore = emptyMap<String, String>()
        var obligationsBefore = emptyMap<String, String>()
        var selectedDriverBefore = ""

        withAttachedOverlay(
            tripId = "overlay-shift-start-recovery",
            prepare = { db, now ->
                val idle = JSONObject().put("schemaVersion", 1).put("revision", 0).put("state", "idle")
                db.records().put(StoredRecord("driver-state", JSONObject().put("value", idle).toString(), 1, now))
                val command = JSONObject()
                    .put("schemaVersion", 1).put("workflowVersion", 2)
                    .put("commandId", commandId).put("eventId", commandId)
                    .put("eventType", "shift_start").put("originSurface", "pwa")
                    .put("transitionAt", java.time.Instant.now().minusSeconds(120).toString())
                    .put("expectedPriorState", "idle").put("expectedRevision", 0)
                    .put("idempotencyKey", commandId)
                    .put("odometer", JSONObject().put("schemaVersion", 1).put("readingKm", 52000))
                    .put("driverContext", JSONObject().put("schemaVersion", 1)
                        .put("driverId", "overlay-driver")
                        .put("assignmentId", "overlay-assignment")
                        .put("vehicleId", "feature:vehicle:MH01OV1234"))
                DriverWorkflowStore.queue(db, command)
                snapshotBefore = DriverWorkflowStore.snapshot(db).toString()
                eventsBefore = DriverWorkflowStore.listEvents(db).map { it.toString() }
                outboxBefore = db.records().list().filter { it.id.startsWith("driver-outbox:") }
                    .associate { it.id to it.json }
                obligationsBefore = db.records().list()
                    .filter { it.id.startsWith("work:trip-financial-obligation:") }
                    .associate { it.id to it.json }
                selectedDriverBefore = db.records().get("work:selected-driver")!!.json
            },
            expectedFormLabel = null,
        ) { ui, db ->
            val attentionPersisted = waitUntil {
                val row = db.records().get("driver-intent:$commandId") ?: return@waitUntil false
                val intent = JSONObject(row.json)
                intent.optString("status") == "needs_attention" &&
                    intent.optString("reason") == "gps_recovery_window_expired"
            }
            val persistedIntent = db.records().get("driver-intent:$commandId")?.json ?: "missing"
            val serviceLogs = if (attentionPersisted) "" else
                shell(ui, "logcat -d -s DriverOverlayService:I DriverOverlayService:E").takeLast(7000)
            assertTrue(
                "Overlay startup must classify the previously authorised PWA shift_start; " +
                    "persistedIntent=$persistedIntent serviceLogs=$serviceLogs",
                attentionPersisted,
            )
            val attentionVisible = waitUntil {
                findOverlayNode(ui) {
                    it.text?.toString()?.contains("GPS evidence window expired") == true
                } != null
            }
            val presentationDiagnostics = if (attentionVisible) "" else
                " serviceLogs=" + shell(ui, "logcat -d -s DriverOverlayService:I DriverOverlayService:E").takeLast(9000) +
                    " nodes=" + describeNodes(ui)
            assertTrue(
                "Expired idle shift_start must remain visible for driver attention; " +
                    "persistedIntent=$persistedIntent$presentationDiagnostics",
                attentionVisible,
            )
            val intent = JSONObject(db.records().get("driver-intent:$commandId")!!.json)
            assertEquals(commandId, intent.getJSONObject("command").getString("eventId"))
            assertEquals("shift_start", intent.getJSONObject("command").getString("eventType"))
            assertEquals("needs_attention", intent.getString("status"))
            assertEquals("gps_recovery_window_expired", intent.getString("reason"))
            assertEquals("Expired shift_start recovery must leave the workflow idle",
                snapshotBefore, DriverWorkflowStore.snapshot(db).toString())
            // Main/PWA and overlay are independent clients of the same durable
            // engine. A fresh application client must reconstruct the identical
            // state after overlay startup has classified the expired PWA command.
            assertEquals("Main application engine must reconstruct the same durable workflow snapshot",
                snapshotBefore, DriverWorkflowEngine(db).snapshot().toString())
            assertTrue("Expired command must remain an attention item, not become a new transition",
                DriverWorkflowEngine(db).prepareRecovery() is DriverWorkflowEngine.Recovery.AttentionRequired)
            val forbiddenOverlayShiftStart = JSONObject()
                .put("eventType", "shift_start")
                .put("originSurface", "native_overlay")
            assertEquals("Overlay must not gain authority to originate shift start",
                "shift_command_requires_pwa_origin",
                runCatching { DriverWorkflowEngine(db).queueCommand(forbiddenOverlayShiftStart) }
                    .exceptionOrNull()?.message)
            assertEquals("Expired shift_start recovery must not append an event",
                eventsBefore, DriverWorkflowStore.listEvents(db).map { it.toString() })
            assertEquals("Expired shift_start recovery must not write outbox rows",
                outboxBefore, db.records().list().filter { it.id.startsWith("driver-outbox:") }
                    .associate { it.id to it.json })
            assertEquals("Expired shift_start recovery must not create financial obligations",
                obligationsBefore, db.records().list()
                    .filter { it.id.startsWith("work:trip-financial-obligation:") }
                    .associate { it.id to it.json })
            assertEquals("Expired shift_start recovery must preserve selected driver",
                selectedDriverBefore, db.records().get("work:selected-driver")!!.json)
        }
    }
}
