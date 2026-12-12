package `in`.samtravels.app

import android.content.Context
import android.content.Intent
import androidx.room.Room
import androidx.work.Constraints
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.time.Instant
import java.util.concurrent.TimeUnit

/** Schedules one durable, network-constrained drain; no periodic polling or foreground service. */
internal object TimelineEnrichmentScheduler {
    private const val UNIQUE_WORK = "sam-travels-timeline-enrichment"

    fun schedule(context: Context, delayMillis: Long = 0L, appendAfterCurrent: Boolean = false) {
        val request = OneTimeWorkRequestBuilder<TimelineEnrichmentWorker>()
            .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
            .setInitialDelay(delayMillis.coerceAtLeast(0L), TimeUnit.MILLISECONDS)
            .build()
        val policy = if (appendAfterCurrent) ExistingWorkPolicy.APPEND_OR_REPLACE else ExistingWorkPolicy.KEEP
        WorkManager.getInstance(context).enqueueUniqueWork(UNIQUE_WORK, policy, request)
    }
}

internal class TimelineGeocodingFailure(val category: String, val retryable: Boolean) : Exception(category)

internal fun classifyTimelineGeocodingFailure(body: String): TimelineGeocodingFailure {
    val category = runCatching { JSONObject(body).optString("error") }.getOrDefault("")
    return when (category) {
        "provider_configuration", "service_not_configured", "origin_not_allowed", "client_identity_unavailable" ->
            TimelineGeocodingFailure("authentication_or_configuration", false)
        "provider_rejected_request", "invalid_coordinates", "not_found" ->
            TimelineGeocodingFailure("provider_rejected_request", false)
        else -> TimelineGeocodingFailure("provider_unavailable", true)
    }
}

/**
 * Background worker owns only derived Timeline enrichment records. It never reads or updates
 * driver event rows. WorkManager's CONNECTED constraint owns network availability.
 */
class TimelineEnrichmentWorker(context: Context, parameters: WorkerParameters) : Worker(context, parameters) {
    private val db by lazy {
        Room.databaseBuilder(applicationContext, LocalDatabase::class.java, "sam-travels.db")
            .addMigrations(LocalDatabase.MIGRATION_1_2, LocalDatabase.MIGRATION_2_3)
            .enableMultiInstanceInvalidation()
            .build()
    }
    private val store by lazy { TimelineEnrichmentStore(db) }

    override fun doWork(): Result {
        try {
            store.normalizeLegacyNetworkDisabledRows()
            store.enqueueDriverEventLocations()
            val now = System.currentTimeMillis()
            val (due, _) = store.dueEnrichmentRows(now, BATCH_LIMIT)

            
            for (row in due) {
                try {
                    val envelope = JSONObject(row.json)
                    val data = envelope.getJSONObject("data")
                    val cached = store.findCachedCoordinate(
                        data.getDouble("latitude"), data.getDouble("longitude"), System.currentTimeMillis(),
                    )
                    val label = if (cached != null) cached.optString("label").takeIf { it.isNotBlank() }
                        else reverse(data.getDouble("latitude"), data.getDouble("longitude"))
                    val lookedUpAt = cached?.optString("lookedUpAt")?.takeIf { it.isNotBlank() }
                        ?: Instant.now().toString()
                    data.put("status", if (label.isNullOrBlank()) "not_found" else "resolved")
                        .put("attempts", data.optInt("attempts") + 1)
                        .put("lookedUpAt", lookedUpAt)
                    data.remove("nextAttemptAt")
                    data.remove("lastFailure")
                    if (label.isNullOrBlank()) data.remove("label") else data.put("label", label)
                    val updatedAt = monotonicTimelineEnvelopeUpdatedAt(envelope, lookedUpAt)
                    envelope.put("revision", envelope.optInt("revision") + 1).put("updatedAt", updatedAt)
                    store.putRecord(StoredRecord(row.id, envelope.toString(), row.schemaVersion, updatedAt))
                    notifyEnrichmentChanged()
                } catch (error: Exception) {
                    val envelope = JSONObject(row.json)
                    val data = envelope.getJSONObject("data")
                    val attempts = data.optInt("attempts") + 1
                    val delay = (30_000L * (1L shl (attempts - 1).coerceIn(0, 10))).coerceAtMost(6 * 60 * 60 * 1000L)
                    val candidateUpdatedAt = Instant.now().toString()
                    val updatedAt = monotonicTimelineEnvelopeUpdatedAt(envelope, candidateUpdatedAt)
                    val failure = error as? TimelineGeocodingFailure
                    val retryable = failure?.retryable ?: true
                    data.put("status", if (retryable) "retry_wait" else "failed").put("attempts", attempts)
                        .put("lastFailure", failure?.category ?: if (error is java.io.IOException) "network_unavailable" else "provider_unavailable")
                    if (retryable) data.put("nextAttemptAt", Instant.ofEpochMilli(System.currentTimeMillis() + delay).toString())
                    else data.remove("nextAttemptAt")
                    envelope.put("revision", envelope.optInt("revision") + 1).put("updatedAt", updatedAt)
                    store.putRecord(StoredRecord(row.id, envelope.toString(), row.schemaVersion, updatedAt))
                    notifyEnrichmentChanged()
                }
            }
            // Schedule exactly when the next durable item is due. A full batch is
            // continued immediately; transient failures wait for their persisted backoff.
            store.nextWorkDelayMillis(System.currentTimeMillis())?.let { delay ->
                TimelineEnrichmentScheduler.schedule(applicationContext, delay, appendAfterCurrent = true)
            }
            return Result.success()
        } catch (_: Exception) {
            return Result.retry()
        } finally {
            runCatching { db.close() }
        }
    }

    private fun notifyEnrichmentChanged() {
        applicationContext.sendBroadcast(Intent(TimelineEnrichmentPlugin.ACTION_CHANGED)
            .setPackage(applicationContext.packageName))
    }

    private fun reverse(latitude: Double, longitude: Double): String? {
        require(latitude.isFinite() && latitude in -90.0..90.0 &&
            longitude.isFinite() && longitude in -180.0..180.0) { "invalid_coordinates" }
        val connection = URL(PROXY_URL.trimEnd('/') + "/reverse-geocode").openConnection() as HttpURLConnection
        connection.requestMethod = "POST"
        connection.connectTimeout = 10_000
        connection.readTimeout = 15_000
        connection.doOutput = true
        connection.setRequestProperty("Content-Type", "application/json")
        connection.setRequestProperty("Accept", "application/json")
        // Native app requests use the already-allowlisted Capacitor origin.
        connection.setRequestProperty("Origin", "https://localhost")
        return try {
            connection.outputStream.use {
                it.write(JSONObject().put("latitude", latitude).put("longitude", longitude).toString().toByteArray(Charsets.UTF_8))
            }
            val status = connection.responseCode
            val bodyStream = if (status in 200..299) connection.inputStream else connection.errorStream
            val body = bodyStream?.bufferedReader()?.use { it.readText() }.orEmpty()
            if (status !in 200..299) {
                throw classifyTimelineGeocodingFailure(body)
            }
            JSONObject(body).optString("label").takeIf { it.isNotBlank() }
        } finally {
            connection.disconnect()
        }
    }

    companion object {
        private const val BATCH_LIMIT = 5
        // Public proxy endpoint only; the Geoapify API key remains exclusively in Cloudflare.
        private const val PROXY_URL = "https://sam-travels.amtalwalkar.workers.dev"
    }
}
