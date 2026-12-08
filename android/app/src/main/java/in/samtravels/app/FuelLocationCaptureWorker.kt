package `in`.samtravels.app

import android.Manifest
import android.content.Context
import android.location.Location
import android.location.LocationListener
import android.os.Build
import android.os.Looper
import androidx.work.BackoffPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.OutOfQuotaPolicy
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import androidx.work.workDataOf
import androidx.room.Room
import org.json.JSONObject
import java.time.Instant
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicReference

/** Durable, event-scoped GPS acquisition for Fuel; no last-known location fallback. */
internal object FuelLocationCaptureScheduler {
    fun schedule(context: Context, eventId: String) {
        require(eventId.startsWith("fuel:feature:business-expenses:fuel:")) { "fuel_location_event_identity_invalid" }
        val request = OneTimeWorkRequestBuilder<FuelLocationCaptureWorker>()
            .setInputData(workDataOf("eventId" to eventId))
            .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 15, TimeUnit.SECONDS)
            // Evidence has a strict 30-second event window. Ask WorkManager to
            // start promptly; quota exhaustion falls back safely to normal work.
            .setExpedited(OutOfQuotaPolicy.RUN_AS_NON_EXPEDITED_WORK_REQUEST)
            .build()
        WorkManager.getInstance(context).enqueueUniqueWork(
            "sam-travels-fuel-gps-" + eventId,
            ExistingWorkPolicy.KEEP,
            request,
        )
    }
}

class FuelLocationCaptureWorker(context: Context, parameters: WorkerParameters) : Worker(context, parameters) {
    private val db by lazy {
        Room.databaseBuilder(applicationContext, LocalDatabase::class.java, "sam-travels.db")
            .addMigrations(LocalDatabase.MIGRATION_1_2, LocalDatabase.MIGRATION_2_3)
            .enableMultiInstanceInvalidation()
            .build()
    }
    private val store by lazy { TimelineEnrichmentStore(db) }

    override fun doWork(): Result {
        try {
            val eventId = inputData.getString("eventId")
                ?.takeIf { it.startsWith("fuel:feature:business-expenses:fuel:") }
                ?: return Result.failure()
            val id = TimelineEnrichmentStore.RECORD_PREFIX + eventId
            val row = store.getRecord(id) ?: return Result.retry()
            val envelope = JSONObject(row.json)
            val data = envelope.getJSONObject("data")
            if (data.optString("captureStatus") != "pending") return Result.success()

            val transitionAt = data.optString("transitionAt")
                .takeIf { it.isNotBlank() }
                ?: return finishFailureOrRetry("unavailable", "evidence_event_time_missing")
            LocationEvidenceStore.ensurePending(db, "fuel_entry", eventId, transitionAt)
            if (!FuelLocationCapturePolicy.isWithinEventWindow(transitionAt, System.currentTimeMillis())) {
                persistFailure(row, "unavailable", "gps_recovery_window_expired")
                notifyChanged()
                return Result.success()
            }

            val hasFine = applicationContext.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) ==
                android.content.pm.PackageManager.PERMISSION_GRANTED
            val hasCoarse = applicationContext.checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) ==
                android.content.pm.PackageManager.PERMISSION_GRANTED
            val hasBackground = Build.VERSION.SDK_INT < Build.VERSION_CODES.Q ||
                applicationContext.checkSelfPermission(Manifest.permission.ACCESS_BACKGROUND_LOCATION) ==
                android.content.pm.PackageManager.PERMISSION_GRANTED
            if (!hasFine && !hasCoarse || !hasBackground) {
                persistFailure(row, "permission_denied", if (hasBackground) "permission_denied" else "background_location_permission_required")
                notifyChanged()
                return Result.success()
            }

            val fix = acquireFreshFix(transitionAt)
            if (fix == null || !FuelLocationCapturePolicy.accepts(fix.latitude, fix.longitude, fix.accuracy.toDouble(), fix.time, transitionAt, System.currentTimeMillis())) {
                if (runAttemptCount < MAX_RETRIES) return Result.retry()
                persistFailure(row, "timeout", if (fix == null) "location_timeout" else "fix_outside_policy")
                notifyChanged()
                return Result.success()
            }

            val now = Instant.now().toString()
            data.put("latitude", fix.latitude)
                .put("longitude", fix.longitude)
                .put("accuracyMeters", fix.accuracy.toDouble())
                .put("fixAt", Instant.ofEpochMilli(fix.time).toString())
                .put("gpsProvider", fix.provider ?: "android")
                .put("captureStatus", "captured")
                .put("captureTiming", "submission_event")
                .put("capturePolicyVersion", FuelLocationCapturePolicy.VERSION)
                .put("status", "pending")
            val updatedAt = monotonicTimelineEnvelopeUpdatedAt(envelope, now)
            envelope.put("revision", envelope.optInt("revision") + 1).put("updatedAt", updatedAt)
            val gpsEvidence = JSONObject()
                .put("latitude", fix.latitude).put("longitude", fix.longitude)
                .put("horizontalAccuracyM", fix.accuracy.toDouble())
                .put("fixAt", Instant.ofEpochMilli(fix.time).toString())
                .put("provider", fix.provider ?: "android")
            db.runInTransaction {
                store.putRecord(StoredRecord(id, envelope.toString(), row.schemaVersion, updatedAt))
                LocationEvidenceStore.verify(db, "fuel_entry", eventId, gpsEvidence, Instant.parse(now))
            }
            notifyChanged()
            TimelineEnrichmentScheduler.schedule(applicationContext, appendAfterCurrent = true)
            return Result.success()
        } catch (_: SecurityException) {
            return finishFailureOrRetry("permission_denied", "permission_denied")
        } catch (_: Exception) {
            return if (runAttemptCount < MAX_RETRIES) Result.retry() else
                finishFailureOrRetry("unavailable", "location_capture_failed")
        } finally {
            runCatching { db.close() }
        }
    }

    private fun acquireFreshFix(transitionAt: String): Location? {
        val source = DriverLocationSourceFactory.create(applicationContext)
        val provider = source.bestProvider() ?: return null
        val result = AtomicReference<Location?>()
        val finished = AtomicBoolean(false)
        val latch = CountDownLatch(1)
        val listener = LocationListener { location ->
            if (finished.get()) return@LocationListener
            if (LocationEvidencePolicy.accepts(
                    location.latitude, location.longitude, location.accuracy.toDouble(),
                    location.time, transitionAt, System.currentTimeMillis(),
                ) && finished.compareAndSet(false, true)) {
                result.set(location)
                latch.countDown()
            }
        }
        return try {
            source.requestLocationUpdates(provider, listener, Looper.getMainLooper())
            val transitionMillis = Instant.parse(transitionAt).toEpochMilli()
            val remaining = (LocationEvidencePolicy.MAX_FIX_AGE_MILLIS -
                kotlin.math.abs(System.currentTimeMillis() - transitionMillis)).coerceAtLeast(1L)
            latch.await(minOf(LOCATION_TIMEOUT_MS, remaining), TimeUnit.MILLISECONDS)
            result.get()
        } catch (_: SecurityException) {
            null
        } catch (_: Exception) {
            null
        } finally {
            finished.set(true)
            runCatching { source.removeUpdates(listener) }
        }
    }

    private fun persistFailure(row: StoredRecord, status: String, reason: String) {
        val envelope = JSONObject(row.json)
        val data = envelope.getJSONObject("data")
        val now = Instant.now().toString()
        data.put("status", "capture_unavailable")
            .put("captureStatus", status)
            .put("captureReason", reason)
            .put("captureTiming", "late")
            .put("capturePolicyVersion", FuelLocationCapturePolicy.VERSION)
        val updatedAt = monotonicTimelineEnvelopeUpdatedAt(envelope, now)
        envelope.put("revision", envelope.optInt("revision") + 1).put("updatedAt", updatedAt)
        db.runInTransaction {
            store.putRecord(StoredRecord(row.id, envelope.toString(), row.schemaVersion, updatedAt))
            LocationEvidenceStore.fail(db, "fuel_entry",
                data.optString("eventId"), reason, Instant.parse(now))
        }
    }

    private fun finishFailureOrRetry(status: String, reason: String): Result {
        val eventId = inputData.getString("eventId") ?: return Result.failure()
        val row = store.getRecord(TimelineEnrichmentStore.RECORD_PREFIX + eventId) ?: return Result.retry()
        persistFailure(row, status, reason)
        notifyChanged()
        return Result.success()
    }

    private fun notifyChanged() {
        applicationContext.sendBroadcast(
            android.content.Intent(TimelineEnrichmentPlugin.ACTION_CHANGED).setPackage(applicationContext.packageName),
        )
    }

    companion object {
        private const val MAX_RETRIES = 3
        private const val LOCATION_TIMEOUT_MS = 8_000L
    }
}
