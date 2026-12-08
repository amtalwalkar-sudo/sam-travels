package `in`.samtravels.app

import org.json.JSONObject

internal object DriverWorkflowEvidenceStore {
    fun persistInitial(
        db: LocalDatabase,
        eventId: String,
        transitionAt: String,
        now: String,
        gps: JSONObject?,
        failureReason: String?,
    ) {
        val evidenceId = "location-evidence:driver_event:$eventId"
        val data = JSONObject()
            .put("schemaVersion", 1)
            .put("subjectType", "driver_event")
            .put("subjectId", eventId)
            .put("transitionAt", transitionAt)
            .put("status", if (gps != null) "verified" else if (failureReason != null) "failed" else "pending")
            .put("policyVersion", LocationEvidencePolicy.VERSION)
            .put("createdAt", now)
            .put("updatedAt", now)
        if (gps != null) data.put("gps", gps)
        if (failureReason != null) data.put("reason", failureReason)
        val envelope = JSONObject()
            .put("id", evidenceId)
            .put("schemaVersion", 1)
            .put("createdAt", now)
            .put("updatedAt", now)
            .put("source", "integration")
            .put("revision", 1)
            .put("data", data)
        db.records().put(StoredRecord(evidenceId, envelope.toString(), 1, now))
    }
}
