package `in`.samtravels.app

import org.json.JSONArray
import org.json.JSONObject
import java.net.URLEncoder

/** Append-only evidence for a command rejected by the local operational conflict policy. */
internal object OperationalConflictStore {
    fun append(
        db: LocalDatabase,
        decision: String,
        command: JSONObject,
        current: JSONObject,
        known: List<OperationalTruthPolicy.KnownCommand>,
        recordedAt: String,
    ) {
        require(decision in setOf("identity_conflict", "stale_revision", "competing_revision_conflict"))
        val eventId = command.optString("eventId")
        val commandId = command.optString("commandId")
        val idempotencyKey = command.optString("idempotencyKey")
        val conflictId = "operational-conflict:" + decision + ":" +
            URLEncoder.encode(eventId, "UTF-8") + ":" +
            URLEncoder.encode(OperationalTruthPolicy.canonicalPayload(command), "UTF-8")
        if (db.records().get(conflictId) != null) return

        val related = JSONArray()
        known.filter { item ->
            val candidate = item.command
            candidate.optString("eventId") == eventId ||
                candidate.optString("commandId") == commandId ||
                candidate.optString("idempotencyKey") == idempotencyKey ||
                (candidate.optInt("expectedRevision", -1) == command.optInt("expectedRevision", -2) &&
                    (item.status == "pending_location" ||
                        (item.status == "needs_attention" && item.reason != "gps_recovery_window_expired")))
        }.map { it.command.optString("eventId") }.distinct().sorted().forEach { related.put(it) }

        val data = JSONObject().put("schemaVersion", 1)
            .put("kind", "operational_command_conflict").put("decision", decision)
            .put("incomingCommand", JSONObject(command.toString()))
            .put("currentRevision", current.optInt("revision"))
            .put("currentState", current.optString("state"))
            .put("relatedEventIds", related).put("recordedAt", recordedAt)
        val envelope = JSONObject().put("id", conflictId).put("schemaVersion", 1)
            .put("createdAt", recordedAt).put("updatedAt", recordedAt).put("source", "android")
            .put("revision", 1).put("data", data)
        db.records().put(StoredRecord(conflictId, envelope.toString(), 1, recordedAt))
    }
}
