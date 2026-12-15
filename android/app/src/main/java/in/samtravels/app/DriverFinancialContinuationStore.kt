package \`in\`.samtravels.app

import org.json.JSONObject
import java.time.Instant

/**
 * Room persistence gateway for the durable Fare/Cancellation Fee -> next Work trip hand-off.
 * All direct Room record access for this contract is confined to this class.
 */
internal object DriverFinancialContinuationStore {
    private const val PREFIX = "work:trip-financial-continuation:"

    fun list(db: LocalDatabase): List<JSONObject> =
        db.records().list().filter { it.id.startsWith(PREFIX) }.map { JSONObject(it.json) }

    /**
     * Mirrors PWA recovery: validate durable hand-offs and acknowledge only a
     * trip_create that is already present in the immutable event log. Recovery
     * must never create a new trip or resume an uncommitted attempt.
     */
    fun reconcileCommittedAttempts(db: LocalDatabase, now: String = Instant.now().toString()) {
        val events = DriverWorkflowStore.listEvents(db)
        for (envelope in list(db)) {
            val continuationId = envelope.optString("id")
            val data = envelope.optJSONObject("data") ?: error("trip_financial_continuation_invalid")
            val tripId = data.optString("tripId")
            require(data.optInt("schemaVersion", -1) == 1 &&
                data.optString("kind") == "trip_financial_continuation" &&
                tripId.matches(Regex("[A-Za-z0-9_-]{1,128}")) &&
                continuationId == PREFIX + tripId &&
                data.optString("continuationId") == continuationId &&
                data.optString("sourceObligationId") == "work:trip-financial-obligation:$tripId") {
                "trip_financial_continuation_invalid"
            }
            val sourceKind = data.optString("sourceKind")
            require(sourceKind == "cancellation_fee" || sourceKind == "completed_ride_financials") {
                "trip_financial_continuation_source_invalid"
            }
            val sourceRow = db.records().get(data.optString("sourceObligationId"))
                ?: error("trip_financial_continuation_source_missing")
            val source = JSONObject(sourceRow.json).optJSONObject("data")
                ?: error("trip_financial_continuation_source_invalid")
            val sourceEventId = if (sourceKind == "cancellation_fee") {
                source.optString("cancellationEventId")
            } else {
                source.optString("endRideEventId")
            }
            require(source.optString("status") == "submitted" &&
                source.optString("tripId") == tripId &&
                source.optString("kind") == sourceKind &&
                sourceEventId.matches(Regex("[A-Za-z0-9_-]{1,128}")) &&
                sourceEventId == data.optString("sourceEventId")) {
                "trip_financial_continuation_source_invalid"
            }

            when (data.optString("status")) {
                "pending" -> require(!data.has("attemptEventId") &&
                    !data.has("attemptTransitionAt") &&
                    !data.has("completedEventId") &&
                    !data.has("completedAt")) {
                    "trip_financial_continuation_pending_invalid"
                }
                "attempting" -> {
                    val eventId = data.optString("attemptEventId")
                    require(eventId.matches(Regex("[A-Za-z0-9_-]{1,128}")) &&
                        runCatching { Instant.parse(data.getString("attemptTransitionAt")) }.isSuccess) {
                        "trip_financial_continuation_attempt_invalid"
                    }
                    val committed = events.firstOrNull { it.optString("eventId") == eventId }
                    if (committed != null) {
                        require(committed.optJSONObject("command")?.optString("eventType") == "trip_create" &&
                            committed.optJSONObject("command")?.optInt("workflowVersion", 1) == 2) {
                            "trip_financial_continuation_event_conflict"
                        }
                        markCompleted(db, continuationId, eventId, now)
                    }
                    // An uncommitted attempt is deliberately retained. Only an
                    // explicit driver action may create the next Work trip.
                }
                "completed" -> {
                    val attemptId = data.optString("attemptEventId")
                    val completedId = data.optString("completedEventId")
                    val committed = events.firstOrNull { it.optString("eventId") == completedId }
                    require(attemptId.isNotBlank() && attemptId == completedId &&
                        runCatching { Instant.parse(data.getString("attemptTransitionAt")) }.isSuccess &&
                        runCatching { Instant.parse(data.getString("completedAt")) }.isSuccess &&
                        committed?.optJSONObject("command")?.optString("eventType") == "trip_create" &&
                        committed.optJSONObject("command")?.optInt("workflowVersion", 1) == 2) {
                        "trip_financial_continuation_completion_invalid"
                    }
                }
                else -> error("trip_financial_continuation_invalid")
            }
        }
    }

    fun assertAttemptReplay(db: LocalDatabase, continuationId: String, eventId: String) {
        val row=db.records().get(continuationId)?:error("trip_financial_continuation_missing")
        val data=JSONObject(row.json).optJSONObject("data")?:error("trip_financial_continuation_invalid")
        require(data.optString("attemptEventId")==eventId&&data.optString("status") in setOf("attempting","completed")) {
            "trip_financial_continuation_attempt_invalid"
        }
    }

    fun markAttempting(db: LocalDatabase, continuationId: String, eventId: String, transitionAt: String, now: String) {
        require(continuationId.startsWith(PREFIX) && eventId.matches(Regex("[A-Za-z0-9_-]{1,128}"))) {
            "trip_financial_continuation_command_invalid"
        }
        val row = db.records().get(continuationId) ?: error("trip_financial_continuation_missing")
        val envelope = JSONObject(row.json)
        val data = envelope.optJSONObject("data") ?: error("trip_financial_continuation_invalid")
        require(data.optString("continuationId") == continuationId &&
            data.optString("status") == "pending" &&
            continuationId == PREFIX + data.optString("tripId")) { "trip_financial_continuation_not_pending" }
        data.put("status", "attempting").put("attemptEventId", eventId)
            .put("attemptTransitionAt", transitionAt).put("updatedAt", now).remove("reason")
        envelope.put("revision", envelope.optInt("revision", 0) + 1).put("updatedAt", now).put("data", data)
        db.records().put(StoredRecord(continuationId, envelope.toString(), row.schemaVersion, now))
    }

    fun acknowledgeForEvent(db: LocalDatabase, eventId: String, now: String) {
        val matches = db.records().list().filter { it.id.startsWith(PREFIX) }.mapNotNull { row ->
            val envelope = JSONObject(row.json)
            val data = envelope.optJSONObject("data") ?: error("trip_financial_continuation_invalid")
            if (data.optString("attemptEventId") == eventId) Triple(row, envelope, data) else null
        }
        require(matches.size <= 1) { "trip_financial_continuation_attempt_ambiguous" }
        matches.singleOrNull()?.let { (row, envelope, data) ->
            require(data.optString("status")=="attempting") { "trip_financial_continuation_attempt_invalid" }
            markCompleted(db, row, envelope, data, eventId, now)
        }
    }

    fun markCompleted(db: LocalDatabase, continuationId: String, eventId: String, now: String) {
        val row = db.records().get(continuationId) ?: error("trip_financial_continuation_missing")
        val envelope = JSONObject(row.json)
        val data = envelope.optJSONObject("data") ?: error("trip_financial_continuation_invalid")
        if (data.optString("status") == "completed" && data.optString("completedEventId") == eventId) return
        require(data.optString("status") == "attempting" && data.optString("attemptEventId") == eventId) {
            "trip_financial_continuation_attempt_invalid"
        }
        markCompleted(db, row, envelope, data, eventId, now)
    }

    private fun markCompleted(
        db: LocalDatabase, row: StoredRecord, envelope: JSONObject, data: JSONObject, eventId: String, now: String,
    ) {
        data.put("status", "completed").put("completedEventId", eventId)
            .put("completedAt", now).put("updatedAt", now).remove("reason")
        envelope.put("revision", envelope.optInt("revision", 0) + 1).put("updatedAt", now).put("data", data)
        db.records().put(StoredRecord(row.id, envelope.toString(), row.schemaVersion, now))
    }

    fun resetAttempt(db: LocalDatabase, continuationId: String, expectedAttemptId: String, reason: String, now: String) {
        val row = db.records().get(continuationId) ?: error("trip_financial_continuation_missing")
        val envelope = JSONObject(row.json)
        val data = envelope.optJSONObject("data") ?: error("trip_financial_continuation_invalid")
        if (data.optString("status") != "attempting" || data.optString("attemptEventId") != expectedAttemptId) return
        data.remove("attemptEventId")
        data.remove("attemptTransitionAt")
        data.put("status", "pending").put("reason", reason).put("updatedAt", now)
        envelope.put("revision", envelope.optInt("revision", 0) + 1).put("updatedAt", now).put("data", data)
        db.records().put(StoredRecord(continuationId, envelope.toString(), row.schemaVersion, now))
    }
}
