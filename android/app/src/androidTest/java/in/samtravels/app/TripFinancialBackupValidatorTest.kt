package `in`.samtravels.app

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Test

class TripFinancialBackupValidatorTest {
    private val context = JSONObject().put("schemaVersion", 1).put("shiftId", "shift-a")
        .put("driverId", "driver-a").put("assignmentId", "assignment-a")
        .put("vehicleId", "feature:vehicle:MH01AB1234").put("operationalDate", "2026-11-08")

    private fun event(id: String, revision: Int, type: String, tripContext: JSONObject? = null): JSONObject {
        val command = JSONObject().put("eventId", id).put("eventType", type).put("workflowVersion", 2)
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

    private fun continuation(status:String="pending",attemptId:String?=null) = JSONObject()
        .put("id","work:trip-financial-continuation:trip-a").put("schemaVersion",1)
        .put("createdAt","2026-11-08T10:13:00.000Z").put("updatedAt","2026-11-08T10:13:00.000Z")
        .put("source","android").put("revision",1)
        .put("data",JSONObject().put("schemaVersion",1).put("kind","trip_financial_continuation")
            .put("continuationId","work:trip-financial-continuation:trip-a").put("tripId","trip-a")
            .put("sourceKind","completed_ride_financials")
            .put("sourceObligationId","work:trip-financial-obligation:trip-a")
            .put("sourceEventId","end-a").put("status",status)
            .put("createdAt","2026-11-08T10:13:00.000Z").put("updatedAt","2026-11-08T10:13:00.000Z")
            .apply { if(attemptId!=null)put("attemptEventId",attemptId).put("attemptTransitionAt","2026-11-08T10:13:00.000Z") }
            .apply { if(status=="completed")put("completedEventId",attemptId).put("completedAt","2026-11-08T10:13:00.000Z") })

    @Test fun restoreValidatesContinuationSourceAndCompletedTripCreateAcknowledgement() {
        val events = listOf(
            row("trip-a", event("trip-a", 1, "trip_create", context), "logbook-events"),
            row("start-a", event("start-a", 2, "start_ride"), "logbook-events"),
            row("end-a", event("end-a", 3, "end_ride"), "logbook-events"),
        )
        val source=obligation("end-a").put("revision",2)
        source.getJSONObject("data").put("status","submitted").put("farePaise",10000).put("operationId","fare-op")
        val base=events+row("work:trip-financial-obligation:trip-a",source,"platform-records")
        TripFinancialBackupValidator.validate(base+row("work:trip-financial-continuation:trip-a",continuation(),"platform-records"))
        val completedEvent=event("next-trip",4,"trip_create",context)
        val completedRows=base+row("next-trip",completedEvent,"logbook-events")+
            row("work:trip-financial-continuation:trip-a",continuation("completed","next-trip"),"platform-records")
        TripFinancialBackupValidator.validate(completedRows)
        val invalid=base+row("work:trip-financial-continuation:trip-a",continuation("completed","missing-trip"),"platform-records")
        val failure=runCatching{TripFinancialBackupValidator.validate(invalid)}.exceptionOrNull()
        assertEquals("backup_trip_financial_continuation_completion_invalid:work:trip-financial-continuation:trip-a",failure?.message)
    }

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
