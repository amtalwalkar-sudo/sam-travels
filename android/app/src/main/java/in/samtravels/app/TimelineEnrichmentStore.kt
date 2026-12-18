package `in`.samtravels.app

import org.json.JSONObject
import java.time.Instant

/**
 * Persistence gateway for the Timeline enrichment feature's derived records.
 * WorkManager never reaches into Room DAOs directly.
 */
internal class TimelineEnrichmentStore(private val database: LocalDatabase) {
    fun listRecords(): List<StoredRecord> = database.records().list()

    fun getRecord(id: String): StoredRecord? = database.records().get(id)

    fun putRecord(row: StoredRecord) = database.records().put(row)

    /** Reconcile every committed Room driver event into the shared derived enrichment queue. */
    fun enqueueDriverEventLocations(): Int {
        val eligible = setOf("shift_start", "shift_end", "shift_rotate", "trip_create", "start_ride", "end_ride", "cancel_ride", "trip_start", "trip_end", "ride_cancel", "trip_completed")
        var inserted = 0
        for (stored in database.logBookEvents().list()) {
            val event = runCatching { JSONObject(stored.json) }.getOrNull() ?: continue
            val eventId = event.optString("eventId").ifBlank { stored.eventId }
            val command = event.optJSONObject("command") ?: continue
            if (command.optString("eventType") !in eligible) continue
            val gps = event.optJSONObject("gps") ?: continue
            val latitude = gps.optDouble("latitude", Double.NaN)
            val longitude = gps.optDouble("longitude", Double.NaN)
            val accuracy = gps.optDouble("horizontalAccuracyM", Double.NaN)
            val fixAt = gps.optString("fixAt")
            if (!latitude.isFinite() || latitude !in -90.0..90.0 || !longitude.isFinite() || longitude !in -180.0..180.0 ||
                !accuracy.isFinite() || accuracy <= 0.0 || fixAt.isBlank()) continue
            val id = RECORD_PREFIX + eventId
            val createdAt = event.optString("committedAt").ifBlank { stored.updatedAt }
            val gpsProvider = gps.optString("provider", "android")
            val current = getRecord(id)
            if (current != null) {
                val envelope = runCatching { JSONObject(current.json) }.getOrNull() ?: continue
                val prior = envelope.optJSONObject("data") ?: JSONObject()
                val sameCoordinates = prior.optDouble("latitude", Double.NaN) == latitude &&
                    prior.optDouble("longitude", Double.NaN) == longitude
                val envelopeIsCurrent = runCatching {
                    !Instant.parse(envelope.getString("updatedAt")).isBefore(Instant.parse(envelope.getString("createdAt")))
                }.getOrDefault(false)
                val sourceIsCurrent = envelopeIsCurrent && prior.optString("eventId") == eventId && sameCoordinates &&
                    prior.optDouble("accuracyMeters", Double.NaN) == accuracy &&
                    prior.optString("fixAt") == fixAt && prior.optString("gpsProvider") == gpsProvider &&
                    prior.optString("captureStatus") == "captured" && prior.optString("createdAt") == createdAt &&
                    prior.optString("provider") == "geoapify"
                if (sourceIsCurrent) continue
                prior.put("eventId", eventId).put("latitude", latitude).put("longitude", longitude)
                    .put("accuracyMeters", accuracy).put("fixAt", fixAt).put("gpsProvider", gpsProvider)
                    .put("captureStatus", "captured").put("createdAt", createdAt).put("provider", "geoapify")
                    .put("attempts", prior.optInt("attempts").coerceAtLeast(0))
                val status = prior.optString("status")
                prior.put("status", if (sameCoordinates && status in setOf("resolved", "not_found")) status else "pending")
                if (!sameCoordinates) {
                    prior.remove("label")
                    prior.remove("lookedUpAt")
                }
                val candidateAt = Instant.now().toString()
                val updatedAt = monotonicTimelineEnvelopeUpdatedAt(envelope, candidateAt)
                envelope.put("revision", envelope.optInt("revision") + 1).put("updatedAt", updatedAt)
                    .put("data", prior)
                putRecord(StoredRecord(id, envelope.toString(), current.schemaVersion, updatedAt))
                inserted += 1
                continue
            }
            val data = JSONObject()
                .put("eventId", eventId).put("latitude", latitude).put("longitude", longitude)
                .put("accuracyMeters", accuracy).put("fixAt", fixAt)
                .put("gpsProvider", gpsProvider)
                .put("captureStatus", "captured").put("status", "pending")
                .put("provider", "geoapify").put("createdAt", createdAt).put("attempts", 0)
            val envelopeCreatedAt = Instant.now().toString()
            val envelope = JSONObject()
                .put("id", id).put("schemaVersion", 1).put("createdAt", envelopeCreatedAt)
                .put("updatedAt", envelopeCreatedAt).put("source", "integration")
                .put("revision", 1).put("data", data)
            putRecord(StoredRecord(id, envelope.toString(), 1, envelopeCreatedAt))
            inserted += 1
        }
        return inserted
    }

    fun findCachedCoordinate(latitude: Double, longitude: Double, nowMs: Long): JSONObject? {
        val key = coordinateKey(latitude, longitude)
        return listRecords().asSequence()
            .filter { it.id.startsWith(RECORD_PREFIX) }
            .mapNotNull { row -> runCatching { JSONObject(row.json).getJSONObject("data") }.getOrNull() }
            .firstOrNull { data ->
                val status = data.optString("status")
                if (status != "resolved" && status != "not_found") return@firstOrNull false
                val lookedUpAt = runCatching { Instant.parse(data.getString("lookedUpAt")).toEpochMilli() }.getOrNull()
                    ?: return@firstOrNull false
                val ttl = if (status == "resolved") SUCCESS_CACHE_TTL_MILLIS else NEGATIVE_CACHE_TTL_MILLIS
                nowMs >= lookedUpAt && nowMs - lookedUpAt <= ttl &&
                    coordinateKey(data.optDouble("latitude"), data.optDouble("longitude")) == key
            }
            ?.let { JSONObject(it.toString()) }
    }

    private fun coordinateKey(latitude: Double, longitude: Double): String =
        String.format(java.util.Locale.US, "%.4f,%.4f", latitude, longitude)

    /** Normalize rows written by the retired user-controlled network gate. */
    fun normalizeLegacyNetworkDisabledRows(): Int {
        var recovered = 0
        for (row in listRecords()) {
            if (!row.id.startsWith(RECORD_PREFIX)) continue
            val envelope = runCatching { JSONObject(row.json) }.getOrNull() ?: continue
            val data = envelope.optJSONObject("data") ?: continue
            if (data.optString("status") != "network_disabled") continue
            val now = Instant.now().toString()
            data.put("status", "pending")
            data.remove("nextAttemptAt")
            data.remove("lastFailure")
            val updatedAt = monotonicTimelineEnvelopeUpdatedAt(envelope, now)
            envelope.put("revision", envelope.optInt("revision") + 1).put("updatedAt", updatedAt)
            putRecord(StoredRecord(row.id, envelope.toString(), row.schemaVersion, updatedAt))
            recovered += 1
        }
        return recovered
    }

    fun dueEnrichmentRows(nowMs: Long, limit: Int): Pair<List<StoredRecord>, Boolean> {
        val due = listRecords().mapNotNull { row ->
            if (!row.id.startsWith(RECORD_PREFIX)) return@mapNotNull null
            runCatching {
                val envelope = JSONObject(row.json)
                val data = envelope.getJSONObject("data")
                val status = data.optString("status")
                val eligible = status == "pending" ||
                    (status == "retry_wait" && (data.optString("nextAttemptAt").isBlank() ||
                        Instant.parse(data.getString("nextAttemptAt")).toEpochMilli() <= nowMs))
                if (!eligible) return@mapNotNull null
                Triple(
                    row,
                    data.optString("createdAt", envelope.optString("createdAt")),
                    envelope.optString("createdAt"),
                )
            }.getOrNull()
        }.sortedWith(
            compareBy<Triple<StoredRecord, String, String>> { it.second }
                .thenBy { it.third }
                .thenBy { it.first.id },
        ).map { it.first }
        return due.take(limit.coerceAtLeast(1)) to (due.size > limit.coerceAtLeast(1))
    }

    /** Delay until the next eligible batch; null means the durable queue is idle. */
    fun nextWorkDelayMillis(nowMs: Long): Long? {
        val dueTimes = listRecords().mapNotNull { row ->
            if (!row.id.startsWith(RECORD_PREFIX)) return@mapNotNull null
            runCatching {
                val data = JSONObject(row.json).getJSONObject("data")
                when (data.optString("status")) {
                    "pending" -> nowMs
                    "retry_wait" -> data.optString("nextAttemptAt").takeIf { it.isNotBlank() }
                        ?.let { Instant.parse(it).toEpochMilli() }
                    else -> null
                }
            }.getOrNull()
        }
        return dueTimes.minOrNull()?.let { (it - nowMs).coerceAtLeast(0L) }
    }

    companion object {
        const val RECORD_PREFIX = "timeline-enrichment:"
        private const val SUCCESS_CACHE_TTL_MILLIS = 30L * 24 * 60 * 60 * 1000
        private const val NEGATIVE_CACHE_TTL_MILLIS = 60L * 60 * 1000
    }
}


internal fun monotonicTimelineEnvelopeUpdatedAt(envelope: JSONObject, candidate: String): String {
    val createdAt = runCatching { Instant.parse(envelope.getString("createdAt")) }.getOrNull() ?: return candidate
    val updatedAt = runCatching { Instant.parse(candidate) }.getOrNull() ?: return candidate
    return if (updatedAt.isBefore(createdAt)) envelope.getString("createdAt") else candidate
}
