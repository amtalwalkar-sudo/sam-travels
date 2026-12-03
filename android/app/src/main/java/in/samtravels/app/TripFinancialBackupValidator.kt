package `in`.samtravels.app

import org.json.JSONObject

/** Source-link validator shared by the Room restore gate and the language-neutral fixture tests. */
internal object TripFinancialBackupValidator {
    private data class TripEvidence(
        val tripId: String,
        val context: JSONObject?,
        var started: Boolean = false,
        var status: String = "active",
        var terminalEventId: String? = null,
    )

    fun classify(obligation: JSONObject, events: List<JSONObject>): String {
        val kind = obligation.optString("kind")
        val tripId = obligation.optString("tripId")
        if (obligation.optInt("schemaVersion", -1) != 1 ||
            kind !in setOf("completed_ride_financials", "cancellation_fee") || tripId.isBlank()) {
            return "source_mismatch"
        }
        if (!obligation.has("tripContext") || obligation.isNull("tripContext")) return "legacy_unresolved"

        val history = linkedMapOf<String, TripEvidence>()
        var active: TripEvidence? = null
        events.sortedBy { it.optInt("revision", Int.MAX_VALUE) }.forEach { event ->
            val command = event.optJSONObject("command") ?: return@forEach
            val eventId = event.optString("eventId")
            when (command.optString("eventType")) {
                "trip_create" -> {
                    active?.let { previous ->
                        previous.status = "needs_attention"
                        history[previous.tripId] = previous
                    }
                    active = TripEvidence(
                        eventId,
                        command.optJSONObject("tripContext")?.let { JSONObject(it.toString()) },
                    )
                }
                "trip_start" -> {
                    active?.let { previous ->
                        previous.status = "needs_attention"
                        history[previous.tripId] = previous
                    }
                    active = TripEvidence(eventId, null, started = true)
                }
                "start_ride" -> {
                    val current = active
                    if (current == null || current.started) current?.status = "needs_attention"
                    else current.started = true
                }
                "end_ride", "trip_end" -> {
                    val current = active
                    if (current == null) return@forEach
                    current.status = if (current.started) "completed" else "needs_attention"
                    current.terminalEventId = eventId
                    history[current.tripId] = current
                    active = null
                }
                "cancel_ride" -> {
                    val current = active
                    if (current == null) return@forEach
                    current.status = if (!current.started) "cancelled" else "needs_attention"
                    current.terminalEventId = eventId
                    history[current.tripId] = current
                    active = null
                }
                "ride_cancel" -> {
                    val current = active
                    if (current != null) {
                        current.status = "cancelled"
                        current.terminalEventId = eventId
                        history[current.tripId] = current
                        active = null
                    }
                }
            }
        }

        val trip = history[tripId] ?: return "source_mismatch"
        val expectedStatus = if (kind == "completed_ride_financials") "completed" else "cancelled"
        val terminalEventId = if (kind == "completed_ride_financials") {
            obligation.optString("endRideEventId")
        } else {
            obligation.optString("cancellationEventId")
        }
        if (trip.status != expectedStatus || trip.terminalEventId != terminalEventId) return "source_mismatch"
        val expected = obligation.optJSONObject("tripContext") ?: return "source_mismatch"
        val actual = trip.context ?: return "source_mismatch"
        val fields = listOf("schemaVersion", "shiftId", "driverId", "assignmentId", "vehicleId", "operationalDate")
        return if (fields.all { expected.opt(it)?.toString() == actual.opt(it)?.toString() }) {
            "source_reconciled"
        } else "source_mismatch"
    }

    fun validate(rows: List<JSONObject>) {
        val events = rows.filter { it.optString("participantId") == "logbook-events" }
            .map { JSONObject(it.getString("json")) }
        val platformRows = rows.filter { it.optString("participantId") == "platform-records" }
        val platformById = platformRows.associateBy { it.optString("id") }
        rows.filter {
            it.optString("participantId") == "platform-records" &&
                it.optString("id").startsWith("work:trip-financial-continuation:")
        }.forEach { row ->
            val id=row.optString("id")
            val envelope=JSONObject(row.getString("json"))
            val data=envelope.optJSONObject("data")?:error("backup_trip_financial_continuation_invalid")
            val tripId=data.optString("tripId")
            require(data.optInt("schemaVersion",-1)==1&&data.optString("kind")=="trip_financial_continuation"&&
                id=="work:trip-financial-continuation:"+tripId&&data.optString("continuationId")==id&&
                data.optString("sourceObligationId")=="work:trip-financial-obligation:"+tripId&&
                data.optString("status") in setOf("pending","attempting","completed")&&
                data.optString("sourceKind") in setOf("cancellation_fee","completed_ride_financials")) {
                "backup_trip_financial_continuation_identity_mismatch:"+id
            }
            val sourceEnvelope=platformById[data.optString("sourceObligationId")]
                ?.let { JSONObject(it.getString("json")) } ?: error("backup_trip_financial_continuation_source_missing:"+id)
            val source=sourceEnvelope.optJSONObject("data")?:error("backup_trip_financial_continuation_source_invalid")
            val expectedSourceEvent=if(data.optString("sourceKind")=="cancellation_fee")source.optString("cancellationEventId")
                else source.optString("endRideEventId")
            require(source.optString("status")=="submitted"&&source.optString("tripId")==tripId&&
                source.optString("kind")==data.optString("sourceKind").let { if(it=="cancellation_fee")"cancellation_fee" else "completed_ride_financials" }&&
                expectedSourceEvent==data.optString("sourceEventId")) {
                "backup_trip_financial_continuation_source_mismatch:"+id
            }
            if(data.optString("status")=="pending") {
                require(!data.has("attemptEventId")&&!data.has("attemptTransitionAt")&&
                    !data.has("completedEventId")&&!data.has("completedAt")) {
                    "backup_trip_financial_continuation_pending_invalid:"+id
                }
            }
            if(data.optString("status")=="attempting") {
                require(data.optString("attemptEventId").matches(Regex("[A-Za-z0-9_-]{1,128}"))&&
                    runCatching { java.time.Instant.parse(data.getString("attemptTransitionAt")) }.isSuccess) {
                    "backup_trip_financial_continuation_attempt_invalid:"+id
                }
            }
            if(data.optString("status")=="completed") {
                val eventId=data.optString("completedEventId")
                val tripCreate=events.firstOrNull { it.optString("eventId")==eventId }
                require(eventId.matches(Regex("[A-Za-z0-9_-]{1,128}"))&&
                    tripCreate?.optJSONObject("command")?.optString("eventType")=="trip_create"&&
                    tripCreate?.optJSONObject("command")?.optInt("workflowVersion",1)==2&&
                    data.optString("attemptEventId")==eventId&&
                    runCatching { java.time.Instant.parse(data.getString("attemptTransitionAt")) }.isSuccess&&
                    runCatching { java.time.Instant.parse(data.getString("completedAt")) }.isSuccess) {
                    "backup_trip_financial_continuation_completion_invalid:"+id
                }
            }
        }
        rows.filter {
            it.optString("participantId") == "platform-records" &&
                it.optString("id").startsWith("work:trip-financial-obligation:")
        }.forEach { row ->
            val envelope = JSONObject(row.getString("json"))
            val data = envelope.optJSONObject("data") ?: error("backup_trip_financial_obligation_invalid")
            require(row.optString("id") == "work:trip-financial-obligation:" + data.optString("tripId")) {
                "backup_trip_financial_obligation_identity_mismatch"
            }
            if (data.optInt("schemaVersion", -1) == 1 &&
                data.optString("kind") in setOf("completed_ride_financials", "cancellation_fee") &&
                classify(data, events) == "source_mismatch") {
                error("backup_trip_financial_source_mismatch:" + row.optString("id"))
            }
        }
    }
}
