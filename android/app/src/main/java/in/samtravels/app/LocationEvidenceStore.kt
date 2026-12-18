package `in`.samtravels.app

import org.json.JSONObject
import java.time.Instant

/** Shared Room representation for event-scoped GPS evidence, independent of business records. */
internal data class DriverEventGpsPreparation(val required: Boolean, val acceptedGps: JSONObject?, val failureReason: String?) {
    val status: String get() = if (acceptedGps != null) "verified" else if (failureReason != null) "failed" else "pending"
}

internal object LocationEvidenceStore {
    fun prepareDriverEvent(eventType: String, gps: JSONObject?, transitionAt: String, now: Instant): DriverEventGpsPreparation {
        val required = DriverTransitionPolicy.requiresGpsEvidence(eventType)
        require(required || gps == null) { "gps_not_required" }
        val failureReason = if (required) gps?.let { runCatching { DriverTransitionPolicy.validateGpsEvidence(it, transitionAt, now) }.exceptionOrNull()?.message } else null
        return DriverEventGpsPreparation(required, gps?.takeIf { failureReason == null }, failureReason)
    }

    fun attachToDriverEvent(event: JSONObject, preparation: DriverEventGpsPreparation) {
        if (!preparation.required) return
        event.put("evidenceStatus", preparation.status)
        preparation.acceptedGps?.let { event.put("gps", it) }
    }

    fun prepareAndPersistDriverEvent(db: LocalDatabase, event: JSONObject, eventId: String, command: JSONObject, gps: JSONObject?, now: String, nowInstant: Instant) {
        val preparation = prepareDriverEvent(command.optString("eventType"), gps, command.getString("transitionAt"), nowInstant)
        attachToDriverEvent(event, preparation)
        if (preparation.required) persistInitialDriverEvent(db, eventId, command.getString("transitionAt"), now, preparation.acceptedGps, preparation.failureReason)
    }


    fun recordId(subjectType: String, subjectId: String): String {
        require(subjectType == "driver_event" || subjectType == "fuel_entry") { "location_evidence_subject_invalid" }
        require(subjectId.isNotBlank()) { "location_evidence_identity_invalid" }
        return "location-evidence:" + subjectType + ":" + subjectId
    }

    /** Initial event-sidecar write shares the business event's enclosing Room transaction. */
    fun persistInitialDriverEvent(
        db: LocalDatabase,
        eventId: String,
        transitionAt: String,
        now: String,
        gps: JSONObject?,
        failureReason: String?,
    ) {
        val id = recordId("driver_event", eventId)
        val data = JSONObject()
            .put("schemaVersion", 1).put("subjectType", "driver_event")
            .put("subjectId", eventId).put("transitionAt", transitionAt)
            .put("status", if (gps != null) "verified" else if (failureReason != null) "failed" else "pending")
            .put("policyVersion", LocationEvidencePolicy.DRIVER_EVENT_VERSION)
            .put("attemptCount", 0)
            .put("createdAt", now).put("updatedAt", now)
        if (gps != null) data.put("gps", gps)
        if (failureReason != null) data.put("reason", failureReason)
        val envelope = JSONObject()
            .put("id", id).put("schemaVersion", 1)
            .put("createdAt", now).put("updatedAt", now)
            .put("source", "integration").put("revision", 1).put("data", data)
        db.records().put(StoredRecord(id, envelope.toString(), 1, now))
    }

    fun ensurePending(
        db: LocalDatabase,
        subjectType: String,
        subjectId: String,
        transitionAt: String,
        now: Instant = Instant.now(),
    ) {
        val id = recordId(subjectType, subjectId)
        Instant.parse(transitionAt)
        db.runInTransaction {
            val existing = db.records().get(id)
            if (existing != null) {
                val existingData = JSONObject(existing.json).getJSONObject("data")
                require(existingData.optString("subjectType") == subjectType &&
                    existingData.optString("subjectId") == subjectId &&
                    existingData.optString("transitionAt") == transitionAt) {
                    "location_evidence_identity_conflict"
                }
                return@runInTransaction
            }
            val timestamp = now.toString()
            val data = JSONObject()
                .put("schemaVersion", 1)
                .put("subjectType", subjectType)
                .put("subjectId", subjectId)
                .put("transitionAt", transitionAt)
                .put("status", "pending")
                .put("policyVersion", if (subjectType == "driver_event") LocationEvidencePolicy.DRIVER_EVENT_VERSION else LocationEvidencePolicy.VERSION)
                .put("attemptCount", 0)
                .put("createdAt", timestamp)
                .put("updatedAt", timestamp)
            val envelope = JSONObject()
                .put("id", id).put("schemaVersion", 1)
                .put("createdAt", timestamp).put("updatedAt", timestamp)
                .put("source", "integration").put("revision", 1).put("data", data)
            db.records().put(StoredRecord(id, envelope.toString(), 1, timestamp))
        }
    }

    /** Reopens a failed evidence task only while its original evidence window is valid. */
    fun reactivate(
        db: LocalDatabase,
        subjectType: String,
        subjectId: String,
        transitionAt: String,
        now: Instant = Instant.now(),
    ): Boolean {
        val id = recordId(subjectType, subjectId)
        val transitionMillis = runCatching { Instant.parse(transitionAt).toEpochMilli() }.getOrNull() ?: return false
        var reactivated = false
        db.runInTransaction {
            val row = db.records().get(id) ?: return@runInTransaction
            val envelope = JSONObject(row.json)
            val data = envelope.getJSONObject("data")
            if (data.optString("subjectType") != subjectType || data.optString("subjectId") != subjectId ||
                data.optString("transitionAt") != transitionAt) return@runInTransaction
            val status = data.optString("status")
            if (status == "pending") {
                reactivated = true
                return@runInTransaction
            }
            val recoveryWindow = if (subjectType == "driver_event") {
                LocationEvidencePolicy.DRIVER_EVENT_WINDOW_MILLIS
            } else {
                LocationEvidencePolicy.MAX_FIX_AGE_MILLIS
            }
            if (status != "failed" ||
                kotlin.math.abs(now.toEpochMilli() - transitionMillis) > recoveryWindow) {
                return@runInTransaction
            }
            val timestamp = now.toString()
            data.put("status", "pending")
            data.remove("reason")
            data.put("updatedAt", timestamp)
            envelope.put("revision", envelope.optInt("revision", 0) + 1)
                .put("updatedAt", timestamp).put("data", data)
            db.records().put(StoredRecord(id, envelope.toString(), row.schemaVersion, timestamp))
            reactivated = true
        }
        return reactivated
    }

    fun verify(
        db: LocalDatabase,
        subjectType: String,
        subjectId: String,
        gps: JSONObject,
        now: Instant = Instant.now(),
    ) {
        val id = recordId(subjectType, subjectId)
        val row = db.records().get(id) ?: error("location_evidence_missing")
        val envelope = JSONObject(row.json)
        val data = envelope.getJSONObject("data")
        require(data.optString("subjectType") == subjectType && data.optString("subjectId") == subjectId) {
            "location_evidence_identity_conflict"
        }
        if (data.optString("status") != "pending") return
        if (subjectType == "driver_event") {
            DriverTransitionPolicy.validateGpsEvidence(gps, data.getString("transitionAt"), now)
        } else {
            val latitude = gps.optDouble("latitude", Double.NaN)
            val longitude = gps.optDouble("longitude", Double.NaN)
            val accuracy = gps.optDouble("horizontalAccuracyM", Double.NaN)
            val fixAt = runCatching { Instant.parse(gps.getString("fixAt")).toEpochMilli() }.getOrDefault(-1L)
            require(gps.optString("provider").isNotBlank() &&
                FuelLocationCapturePolicy.accepts(latitude, longitude, accuracy, fixAt, now.toEpochMilli())) {
                "fuel_location_evidence_invalid"
            }
        }
        val timestamp = now.toString()
        data.put("status", "verified").put("gps", gps).put("updatedAt", timestamp)
        envelope.put("revision", envelope.optInt("revision", 0) + 1)
            .put("updatedAt", timestamp).put("data", data)
        db.records().put(StoredRecord(id, envelope.toString(), row.schemaVersion, timestamp))
    }

    /** Atomically reserves one of the twelve event-scoped acquisition attempts. */
    fun claimDriverEventAttempt(db: LocalDatabase, eventId: String, now: Instant = Instant.now()): Int? {
        var claimed: Int? = null
        db.runInTransaction {
            val id = recordId("driver_event", eventId)
            val row = db.records().get(id) ?: return@runInTransaction
            val envelope = JSONObject(row.json)
            val data = envelope.getJSONObject("data")
            require(data.optString("subjectType") == "driver_event" &&
                data.optString("subjectId") == eventId) { "location_evidence_identity_conflict" }
            if (data.optString("status") != "pending" ||
                !LocationEvidencePolicy.isWithinDriverEventWindow(data.getString("transitionAt"), now.toEpochMilli())) {
                return@runInTransaction
            }
            val attempts = DriverRecoveryPolicy.persistedAttemptCount(data.optString("policyVersion"), if (data.has("attemptCount")) data.optInt("attemptCount") else null)
            if (attempts >= DriverRecoveryPolicy.MAX_GPS_ACQUISITION_ATTEMPTS) return@runInTransaction
            val nextAttempt = attempts + 1
            val timestamp = now.toString()
            data.put("attemptCount", nextAttempt).put("lastAttemptAt", timestamp).put("updatedAt", timestamp)
            envelope.put("revision", envelope.optInt("revision", 0) + 1)
                .put("updatedAt", timestamp).put("data", data)
            db.records().put(StoredRecord(id, envelope.toString(), row.schemaVersion, timestamp))
            claimed = nextAttempt
        }
        return claimed
    }

    fun getDriverEvent(db: LocalDatabase, eventId: String): JSONObject? =
        db.records().get(recordId("driver_event", eventId))
            ?.let { JSONObject(it.json).optJSONObject("data") }

    fun listPendingDriverEvents(db: LocalDatabase): List<JSONObject> =
        db.records().list().filter { it.id.startsWith("location-evidence:driver_event:") }
            .mapNotNull { row -> runCatching { JSONObject(row.json).getJSONObject("data") }.getOrNull() }
            .filter { it.optString("status") == "pending" }

    fun listDriverEvents(db: LocalDatabase): List<JSONObject> =
        db.records().list().filter { it.id.startsWith("location-evidence:driver_event:") }
            .mapNotNull { row -> runCatching { JSONObject(row.json).getJSONObject("data") }.getOrNull() }

    fun recordDriverEvent(db: LocalDatabase, eventId: String, gps: JSONObject, now: Instant = Instant.now()) {
        db.runInTransaction { verify(db, "driver_event", eventId, gps, now) }
    }

    fun failDriverEvent(db: LocalDatabase, eventId: String, reason: String, now: Instant = Instant.now()) {
        db.runInTransaction { fail(db, "driver_event", eventId, reason, now) }
    }

    fun reactivateDriverEvent(db: LocalDatabase, eventId: String, now: Instant = Instant.now()): JSONObject {
        var result: JSONObject? = null
        db.runInTransaction {
            val id = recordId("driver_event", eventId)
            val row = db.records().get(id) ?: error("location_evidence_missing")
            val envelope = JSONObject(row.json)
            val data = envelope.getJSONObject("data")
            require(data.optString("subjectType") == "driver_event" && data.optString("subjectId") == eventId) {
                "location_evidence_identity_conflict"
            }
            require(data.optString("status") == "failed") { "location_evidence_not_recoverable" }
            require(DriverRecoveryPolicy.canStartGpsAttempt(DriverRecoveryPolicy.persistedAttemptCount(data.optString("policyVersion"), if (data.has("attemptCount")) data.optInt("attemptCount") else null))) { "gps_acquisition_attempt_limit_reached" }
            require(LocationEvidencePolicy.isWithinDriverEventWindow(data.getString("transitionAt"), now.toEpochMilli())) {
                "gps_recovery_window_expired"
            }
            val timestamp = now.toString()
            data.put("status", "pending").put("updatedAt", timestamp).remove("reason")
            envelope.put("revision", envelope.optInt("revision", 0) + 1)
                .put("updatedAt", timestamp).put("data", data)
            db.records().put(StoredRecord(id, envelope.toString(), row.schemaVersion, timestamp))
            result = data
        }
        return result ?: error("location_evidence_recovery_failed")
    }

    fun fail(
        db: LocalDatabase,
        subjectType: String,
        subjectId: String,
        reason: String,
        now: Instant = Instant.now(),
    ) {
        require(reason.isNotBlank()) { "location_evidence_failure_invalid" }
        val id = recordId(subjectType, subjectId)
        val row = db.records().get(id) ?: return
        val envelope = JSONObject(row.json)
        val data = envelope.getJSONObject("data")
        require(data.optString("subjectType") == subjectType && data.optString("subjectId") == subjectId) {
            "location_evidence_identity_conflict"
        }
        if (data.optString("status") != "pending") return
        val timestamp = now.toString()
        data.put("status", "failed").put("reason", reason).put("updatedAt", timestamp)
        envelope.put("revision", envelope.optInt("revision", 0) + 1)
            .put("updatedAt", timestamp).put("data", data)
        db.records().put(StoredRecord(id, envelope.toString(), row.schemaVersion, timestamp))
    }
}
