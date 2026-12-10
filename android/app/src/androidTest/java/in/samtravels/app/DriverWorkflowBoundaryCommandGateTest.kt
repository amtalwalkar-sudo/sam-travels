package `in`.samtravels.app

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class DriverWorkflowBoundaryCommandGateTest {
    @Test fun dueBoundaryBlocksTripCreationAndManualShiftEndUntilRotation() {
        val startedAt = "2026-11-08T20:00:00.000Z"
        val boundaryAt = "2026-11-08T22:30:00.000Z"
        val current = JSONObject().put("schemaVersion", 1).put("revision", 3)
            .put("state", "shift_active").put("shiftStartedAt", startedAt)
            .put("shiftStartOdometerKm", 45000)
        assertFalse(WorkDailyBusinessKilometreStore.isBoundaryPending(
            current, java.time.Instant.parse("2026-11-08T22:29:59.999Z"),
        ))
        assertTrue(WorkDailyBusinessKilometreStore.isBoundaryPending(
            current, java.time.Instant.parse(boundaryAt),
        ))

        val beforeBoundary = JSONObject().put("workflowVersion", 2).put("eventType", "trip_create")
            .put("transitionAt", "2026-11-08T22:29:59.999Z")
        WorkDailyBusinessKilometreStore.validateTransition(current, beforeBoundary)

        val dueTrip = JSONObject().put("workflowVersion", 2).put("eventType", "trip_create")
            .put("transitionAt", boundaryAt)
        val tripFailure = runCatching {
            WorkDailyBusinessKilometreStore.validateTransition(current, dueTrip)
        }.exceptionOrNull()
        assertEquals("operational_boundary_confirmation_required", tripFailure?.message)

        val dueEnd = JSONObject().put("workflowVersion", 2).put("eventType", "shift_end")
            .put("transitionAt", boundaryAt)
            .put("odometer", JSONObject().put("schemaVersion", 1).put("readingKm", 45100).put("businessKm", 100))
        val endFailure = runCatching {
            WorkDailyBusinessKilometreStore.validateTransition(current, dueEnd)
        }.exceptionOrNull()
        assertEquals("operational_boundary_confirmation_required", endFailure?.message)

        val rotation = JSONObject().put("workflowVersion", 2).put("eventType", "shift_rotate")
            .put("transitionAt", boundaryAt)
            .put("odometer", JSONObject().put("schemaVersion", 1).put("readingKm", 45100).put("businessKm", 100))
        WorkDailyBusinessKilometreStore.validateTransition(current, rotation)
    }
}
