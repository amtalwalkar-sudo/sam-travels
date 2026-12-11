package `in`.samtravels.app

import org.json.JSONObject
import org.junit.Assert.assertThrows
import org.junit.Test

class DriverWorkflowContractTest {
    private fun command() = JSONObject(
        """{
          "schemaVersion":1,"commandId":"command-1","eventId":"event-1",
          "eventType":"shift_start","originSurface":"pwa",
          "transitionAt":"2026-11-06T08:00:00Z","expectedPriorState":"idle",
          "expectedRevision":0,"idempotencyKey":"idem-1"
        }""",
    )

    private fun intent() = JSONObject()
        .put("command", command())
        .put("status", "pending_location")
        .put("createdAt", "2026-11-06T08:00:00Z")
        .put("updatedAt", "2026-11-06T08:00:00Z")

    private fun event() = JSONObject()
        .put("eventId", "event-1")
        .put("command", command())
        .put("gps", JSONObject(
            """{"latitude":19.076,"longitude":72.8777,"horizontalAccuracyM":8,"fixAt":"2026-11-06T08:00:00Z","provider":"test"}""",
        ))
        .put("committedAt", "2026-11-06T08:00:01Z")
        .put("revision", 1)
        .put("createdBy", JSONObject().put("personId", "person-1").put("role", "driver"))

    @Test
    fun acceptsCurrentCommandIntentStateEventAndOutboxContracts() {
        DriverWorkflowContract.validateCommand(command())
        DriverWorkflowContract.validateIntent(intent())
        DriverWorkflowContract.validateState(JSONObject("""{"schemaVersion":1,"revision":0,"state":"idle"}"""))
        DriverWorkflowContract.validateEvent(event())
        DriverWorkflowContract.validateOutbox(JSONObject(
            """{"id":"driver-state:1","eventId":"event-1","revision":1,"integrationId":"logbook.work-driver-events.v1","contractVersion":1,"eventName":"work.driver-event-committed","payloadVersion":1,"delivered":false,"createdAt":"2026-11-06T08:00:01Z"}""",
        ))
    }

    @Test
    fun requiresAuthorForNewCommitsWhileKeepingHistoricalCommandRowsReadable() {
        val unattributed = event().apply { remove("createdBy") }
        assertThrows(IllegalArgumentException::class.java) { DriverWorkflowContract.validateNewlyCommittedEvent(unattributed) }
        DriverWorkflowContract.validateStoredEvent(unattributed)
        DriverWorkflowContract.validateNewlyCommittedEvent(event())
    }

    @Test
    fun validatesExactDriverContextSchemaAndEventPlacement() {
        val valid = command().put("eventType", "trip_start").put("driverContext", JSONObject(
            """{"schemaVersion":1,"driverId":"driver-001","assignmentId":"assignment-001","vehicleId":"feature:vehicle:vehicle-001"}""",
        ))
        DriverWorkflowContract.validateCommand(valid)
        val invalid = command().put("eventType", "trip_start").put("driverContext", JSONObject(
            """{"schemaVersion":1,"driverId":"driver-001","driverName":"Example Driver","vehicleId":"feature:vehicle:vehicle-001"}""",
        ))
        assertThrows(IllegalArgumentException::class.java) { DriverWorkflowContract.validateCommand(invalid) }
        val misplaced = command().put("eventType", "shift_start").put("driverContext", JSONObject(
            """{"schemaVersion":1,"driverId":"driver-001","assignmentId":"assignment-001","vehicleId":"feature:vehicle:vehicle-001"}""",
        ))
        assertThrows(IllegalArgumentException::class.java) { DriverWorkflowContract.validateCommand(misplaced) }
    }

    @Test
    fun preservesLegacyLogBookEventPayloadsWithoutTreatingThemAsCurrentCommands() {
        DriverWorkflowContract.validateStoredEvent(
            JSONObject("""{"eventId":"event-legacy","kind":"trip_completed"}"""),
        )
        assertThrows(IllegalArgumentException::class.java) {
            DriverWorkflowContract.validateStoredEvent(JSONObject("""{"eventId":"event-legacy"}"""))
        }
    }

    @Test
    fun newShiftRotationHasNoGpsButHistoricalRotationEvidenceRemainsReadable() {
        val rotationCommand = JSONObject()
            .put("schemaVersion", 1).put("workflowVersion", 2)
            .put("commandId", "rotation-command").put("eventId", "rotation-event")
            .put("eventType", "shift_rotate").put("originSurface", "pwa")
            .put("transitionAt", "2026-11-05T22:31:00Z")
            .put("expectedPriorState", "shift_active").put("expectedRevision", 1)
            .put("idempotencyKey", "rotation-event")
            .put("odometer", JSONObject().put("schemaVersion", 1).put("readingKm", 45100).put("businessKm", 100))
            .put("rotation", JSONObject().put("schemaVersion", 1).put("outgoingShiftId", "shift-1")
                .put("outgoingShiftStartedAt", "2026-11-05T22:00:00Z")
                .put("outgoingStartOdometerKm", 45000).put("boundaryAt", "2026-11-05T22:30:00Z"))

        val current = JSONObject()
            .put("eventId", "rotation-event")
            .put("command", rotationCommand)
            .put("committedAt", "2026-11-05T22:31:01Z")
            .put("revision", 2)
            .put("createdBy", JSONObject().put("driverId", "driver-1").put("role", "driver"))
        DriverWorkflowContract.validateNewlyCommittedEvent(current)

        val unexpectedGps = JSONObject(current.toString())
            .put("gps", JSONObject("""{"latitude":19.076,"longitude":72.8777,"horizontalAccuracyM":8,"fixAt":"2026-11-05T22:31:00Z","provider":"legacy"}"""))
            .put("evidenceStatus", "verified")
        assertThrows(IllegalArgumentException::class.java) {
            DriverWorkflowContract.validateNewlyCommittedEvent(unexpectedGps)
        }
        // Existing rows created by older builds are read without rewriting or deleting their evidence.
        DriverWorkflowContract.validateStoredEvent(unexpectedGps)
    }

    @Test
    fun rejectsUnknownEventStateAndIntentDiscriminants() {
        assertThrows(IllegalArgumentException::class.java) {
            DriverWorkflowContract.validateCommand(command().put("eventType", "unknown"))
        }
        assertThrows(IllegalArgumentException::class.java) {
            DriverWorkflowContract.validateCommand(command().put("expectedPriorState", "unknown"))
        }
        assertThrows(IllegalArgumentException::class.java) {
            DriverWorkflowContract.validateIntent(intent().put("status", "unknown"))
        }
    }

    @Test
    fun rejectsMismatchedEventIdentityRevisionAndGpsEvidence() {
        assertThrows(IllegalArgumentException::class.java) {
            DriverWorkflowContract.validateEvent(event().put("eventId", "other-event"))
        }
        assertThrows(IllegalArgumentException::class.java) {
            DriverWorkflowContract.validateEvent(event().put("revision", 2))
        }
        assertThrows(IllegalArgumentException::class.java) {
            DriverWorkflowContract.validateEvent(event().put(
                "gps",
                JSONObject("""{"latitude":19.076,"longitude":72.8777,"horizontalAccuracyM":80,"fixAt":"2026-11-06T08:00:00Z","provider":"test"}"""),
            ))
        }
    }
}
