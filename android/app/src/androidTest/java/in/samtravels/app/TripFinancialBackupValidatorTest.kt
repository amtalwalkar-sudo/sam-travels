package `in`.samtravels.app

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Test

class TripFinancialBackupValidatorTest {
    private val context = JSONObject().put("schemaVersion", 1).put("shiftId", "shift-a")
        .put("driverId", "driver-a").put("assignmentId", "assignment-a")
        .put("vehicleId", "feature:vehicle:MH01AB1234").put("operationalDate", "2026-11-08")

    private fun event(id: String, revision: Int, type: String, tripContext: JSONObject? = null): JSONObject {
        val command = JSONObject().put("eventId", id).put("eventType", type)
        if (tripContext != null) command.put("tripContext", JSONObject(tripContext.toString()))
        return JSONObject().put("eventId", id).put("revision", revision).put("command", command)
    }

    private fun row(id: String, payload: JSONObject, participant: String) = JSONObject()
        .put("id", id).put("json", payload.toString()).put("participantId", participant)

    private fun obligation(terminalEventId: String) = JSONObject()
        .put("id", "work:trip-financial-obligation:trip-a")
        .put("schemaVersion", 1).put("createdAt", "2026-11-08T10:12:00.000Z")
        .put("updatedAt", "2026-11-08T10:12:00.000Z").put("source", "android").put("revision", 1)
        .put("data", JSONObject().put("schemaVersion", 1).put("tripId", "trip-a")
            .put("kind", "completed_ride_financials").put("status", "pending")
            .put("endRideEventId", terminalEventId).put("createdAt", "2026-11-08T10:12:00.000Z")
            .put("tripContext", JSONObject(context.toString())))

    @Test fun restoreAcceptsMatchingFinancialSourceAndRejectsWrongTerminalLink() {
        val events = listOf(
            row("trip-a", event("trip-a", 1, "trip_create", context), "logbook-events"),
            row("start-a", event("start-a", 2, "start_ride"), "logbook-events"),
            row("end-a", event("end-a", 3, "end_ride"), "logbook-events"),
        )
        val validRows = events + row("work:trip-financial-obligation:trip-a", obligation("end-a"), "platform-records")
        TripFinancialBackupValidator.validate(validRows)
        val invalidRows = events + row("work:trip-financial-obligation:trip-a", obligation("start-a"), "platform-records")
        val failure = runCatching { TripFinancialBackupValidator.validate(invalidRows) }.exceptionOrNull()
        assertEquals("backup_trip_financial_source_mismatch:work:trip-financial-obligation:trip-a", failure?.message)
    }
}
