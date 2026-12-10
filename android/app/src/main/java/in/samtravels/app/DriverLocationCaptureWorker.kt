package `in`.samtravels.app

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.content.pm.ServiceInfo
import android.os.Build
import android.location.Location
import android.location.LocationListener
import android.os.Looper
import androidx.work.BackoffPolicy
import androidx.work.ForegroundInfo
import androidx.work.ExistingWorkPolicy
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.OutOfQuotaPolicy
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import androidx.work.workDataOf
import org.json.JSONObject
import java.time.Instant
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicReference

/** Schedules durable event-scoped evidence capture; it never records the business action. */
internal object DriverLocationCaptureScheduler {
    fun schedule(context: Context, eventId: String) {
        require(eventId.isNotBlank()) { "driver_location_event_identity_invalid" }
        val request = OneTimeWorkRequestBuilder<DriverLocationCaptureWorker>()
            .setInputData(workDataOf("eventId" to eventId))
            .setBackoffCriteria(BackoffPolicy.LINEAR, 10, TimeUnit.SECONDS)
            // Retry background-execution deferrals at bounded intervals only inside
            // the original 120-second event-time evidence window.
            .setExpedited(OutOfQuotaPolicy.RUN_AS_NON_EXPEDITED_WORK_REQUEST)
            .build()
        WorkManager.getInstance(context).enqueueUniqueWork(
            "sam-travels-driver-gps-" + eventId,
            ExistingWorkPolicy.KEEP,
            request,
        )
    }

    /** Re-enqueue sidecars committed just before a process death interrupted scheduling. */
    fun scheduleRecovery(context: Context) {
        val request = OneTimeWorkRequestBuilder<DriverLocationCaptureWorker>()
            .setInputData(workDataOf("recoverPending" to true))
            .setBackoffCriteria(BackoffPolicy.LINEAR, 10, TimeUnit.SECONDS)
            .build()
        WorkManager.getInstance(context).enqueueUniqueWork(
            "sam-travels-driver-gps-recovery",
            ExistingWorkPolicy.KEEP,
            request,
        )
    }
}

class DriverLocationCaptureWorker(context: Context, parameters: WorkerParameters) : Worker(context, parameters) {
    private val db by lazy { DriverOverlayDatabaseFactory.open(applicationContext) }

    override fun doWork(): Result {
        try {
            val eventId = inputData.getString("eventId")?.takeIf { it.isNotBlank() }
            if (eventId == null) {
                // The business transaction may commit immediately before Android
                // kills the process and before its per-event WorkManager request is
                // enqueued. Re-scan durable sidecars on every app launch; unique
                // event work makes this safe to repeat without duplicate actions.
                DriverWorkflowStore.listGpsEvidence(db).forEach { evidence ->
                    val pendingEventId = evidence.optString("subjectId")
                    if (pendingEventId.isBlank()) return@forEach
                    // A background-start restriction can interrupt location work while
                    // the app is not visible. Reopen only failed evidence whose original
                    // event-time window is still valid; never replay the business action.
                    val policyVersion = evidence.optString("policyVersion", LocationEvidencePolicy.DRIVER_EVENT_VERSION)
                    val withinWindow = LocationEvidencePolicy.isWithinDriverEventWindow(
                        evidence.optString("transitionAt"), System.currentTimeMillis(), policyVersion,
                    )
                    if (evidence.optString("status") == "failed" && withinWindow) {
                        runCatching { DriverWorkflowStore.reactivateGpsEvidence(db, pendingEventId) }
                    } else if (evidence.optString("status") == "pending" && !withinWindow) {
                        // Expired evidence is terminal; startup recovery must not leave
                        // an impossible pending sidecar or enqueue a futile capture.
                        runCatching {
                            DriverWorkflowStore.markGpsEvidenceFailed(db, pendingEventId, "gps_recovery_window_expired")
                        }
                    }
                    val current = DriverWorkflowStore.getGpsEvidence(db, pendingEventId)
                    if (current?.optString("status") == "pending") {
                        runCatching { DriverLocationCaptureScheduler.schedule(applicationContext, pendingEventId) }
                            .onFailure {
                                runCatching {
                                    DriverWorkflowStore.markGpsEvidenceFailed(db, pendingEventId, "evidence_worker_schedule_failed")
                                }
                            }
                    }
                }
                return Result.success()
            }
            val evidence = DriverWorkflowStore.getGpsEvidence(db, eventId) ?: return Result.failure()
            if (evidence.optString("status") != "pending") return Result.success()
            val transitionAt = evidence.optString("transitionAt").takeIf { it.isNotBlank() }
                ?: return fail(eventId, "evidence_event_time_missing")
            val policyVersion = evidence.optString("policyVersion", LocationEvidencePolicy.DRIVER_EVENT_VERSION)
            val evidenceWindowMillis = LocationEvidencePolicy.windowForPolicyVersion(policyVersion)
            val now = System.currentTimeMillis()
            if (!LocationEvidencePolicy.isWithinDriverEventWindow(transitionAt, now, policyVersion)) {
                return fail(eventId, "gps_recovery_window_expired")
            }

            val fine = applicationContext.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
            val coarse = applicationContext.checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
            if (!fine && !coarse) return fail(eventId, "permission_denied")
            // Do not fail evidence solely because the app is currently backgrounded.
            // Attempt the bounded location foreground task; Android may defer it until
            // the app returns to the foreground, where startup/resume recovery retries it.
            // Promote the bounded location request to a typed location foreground
            // service. This keeps Android from treating the provider listeners as
            // an unannounced background location poll and exposes the ongoing task.
            setForegroundAsync(locationForegroundInfo()).get(5, TimeUnit.SECONDS)

            val source = DriverLocationSourceFactory.create(applicationContext)
            val transitionMillis = Instant.parse(transitionAt).toEpochMilli()
            var acceptedFix: JSONObject? = null
            var attempt = evidence.optInt("attemptCount", 0)
            while (attempt < DriverRecoveryPolicy.MAX_GPS_ACQUISITION_ATTEMPTS) {
                val elapsed = System.currentTimeMillis() - transitionMillis
                val remaining = evidenceWindowMillis - elapsed
                if (remaining <= 0L) break
                val claimedAttempt = LocationEvidenceStore.claimDriverEventAttempt(db, eventId)
                    ?: break
                attempt = claimedAttempt
                val attemptStartedAt = System.currentTimeMillis()
                val provider = source.bestProvider()
                if (provider != null) {
                    val result = AtomicReference<JSONObject?>()
                    val finished = AtomicBoolean(false)
                    val latch = CountDownLatch(1)
                    val listener = LocationListener { location: Location ->
                        if (finished.get()) return@LocationListener
                        val fix = JSONObject()
                            .put("latitude", location.latitude)
                            .put("longitude", location.longitude)
                            .put("horizontalAccuracyM", location.accuracy.toDouble())
                            .put("fixAt", Instant.ofEpochMilli(location.time).toString())
                            .put("provider", location.provider ?: "android")
                        if (DriverTransitionPolicy.isAcceptableGpsEvidence(fix, transitionAt, policyVersion = policyVersion)) {
                            if (finished.compareAndSet(false, true)) {
                                result.set(fix)
                                latch.countDown()
                            }
                        }
                    }
                    try {
                        source.requestLocationUpdates(provider, listener, Looper.getMainLooper())
                        latch.await(minOf(LOCATION_TIMEOUT_MS, remaining), TimeUnit.MILLISECONDS)
                    } finally {
                        finished.set(true)
                        runCatching { source.removeUpdates(listener) }
                    }
                    acceptedFix = result.get()
                    if (acceptedFix != null) break
                }
                val attemptElapsed = System.currentTimeMillis() - attemptStartedAt
                val untilNextAttempt = (ATTEMPT_INTERVAL_MS - attemptElapsed).coerceAtLeast(0L)
                val timeLeft = evidenceWindowMillis -
                    (System.currentTimeMillis() - transitionMillis)
                if (attempt < DriverRecoveryPolicy.MAX_GPS_ACQUISITION_ATTEMPTS && timeLeft > 0L && untilNextAttempt > 0L) {
                    Thread.sleep(minOf(untilNextAttempt, timeLeft))
                }
            }

            if (acceptedFix == null) {
                val remaining = evidenceWindowMillis -
                    (System.currentTimeMillis() - transitionMillis)
                if (remaining > 0L) Thread.sleep(remaining)
            }
            val fix = acceptedFix
            if (fix == null) return fail(eventId, "location_timeout")
            DriverWorkflowStore.recordGpsEvidence(db, eventId, fix, Instant.now())
            notifyChanged()
            TimelineEnrichmentScheduler.schedule(applicationContext, appendAfterCurrent = true)
            return Result.success()
        } catch (_: SecurityException) {
            // Fine/coarse permission was checked above. A SecurityException here can
            // be Android's background-FGS start restriction; preserve/retry the event
            // while its original evidence window remains open.
            return retryOrFailFromInput("background_execution_deferred")
        } catch (_: Exception) {
            return retryOrFailFromInput("location_capture_failed")
        } finally {
            runCatching { db.close() }
        }
    }

    private fun locationForegroundInfo(): ForegroundInfo {
        val manager = applicationContext.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            manager.createNotificationChannel(
                NotificationChannel(LOCATION_CHANNEL_ID, "Driver location evidence", NotificationManager.IMPORTANCE_LOW),
            )
        }
        val notification = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Notification.Builder(applicationContext, LOCATION_CHANNEL_ID)
        } else {
            Notification.Builder(applicationContext)
        }
            .setSmallIcon(android.R.drawable.ic_menu_mylocation)
            .setContentTitle("Sam Travels")
            .setContentText("Saving location evidence for your driver action")
            .setCategory(Notification.CATEGORY_SERVICE)
            .setOngoing(true)
            .build()
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ForegroundInfo(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION)
        } else {
            ForegroundInfo(NOTIFICATION_ID, notification)
        }
    }

    private fun retryOrFail(eventId: String, reason: String): Result {
        val evidence = DriverWorkflowStore.getGpsEvidence(db, eventId) ?: return Result.failure()
        val transitionAt = evidence.optString("transitionAt")
        val withinWindow = LocationEvidencePolicy.isWithinDriverEventWindow(
            transitionAt, System.currentTimeMillis(), evidence.optString("policyVersion", LocationEvidencePolicy.DRIVER_EVENT_VERSION),
        )
        if (withinWindow) return Result.retry()
        return fail(eventId, reason)
    }

    private fun retryOrFailFromInput(reason: String): Result {
        val eventId = inputData.getString("eventId") ?: return Result.failure()
        return retryOrFail(eventId, reason)
    }

    private fun failFromInput(reason: String): Result {
        val eventId = inputData.getString("eventId") ?: return Result.failure()
        return fail(eventId, reason)
    }

    private fun fail(eventId: String, reason: String): Result {
        DriverWorkflowStore.markGpsEvidenceFailed(db, eventId, reason)
        notifyChanged()
        return Result.success()
    }

    private fun notifyChanged() {
        applicationContext.sendBroadcast(
            Intent(TimelineEnrichmentPlugin.ACTION_CHANGED).setPackage(applicationContext.packageName),
        )
    }

    companion object {
        private const val ATTEMPT_INTERVAL_MS = 10_000L
        private const val LOCATION_TIMEOUT_MS = 8_000L
        private const val NOTIFICATION_ID = 7310
        private const val LOCATION_CHANNEL_ID = "sam_travels_driver_gps_evidence"
    }
}
