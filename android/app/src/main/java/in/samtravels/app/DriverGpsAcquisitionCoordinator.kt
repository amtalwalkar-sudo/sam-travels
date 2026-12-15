package `in`.samtravels.app

import android.location.Location
import android.location.LocationListener
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import org.json.JSONObject
import java.time.Instant

/**
 * One acquisition lifecycle for every Android presentation host.
 *
 * The host supplies permission/lifecycle policy and receives only a validated
 * fix or a durable-workflow failure reason. This coordinator owns deadline,
 * evidence filtering, timeout, listener registration/cleanup and wake-lock
 * release. The LocationSource and wake-lock factory remain platform adapters.
 */
internal class DriverGpsAcquisitionCoordinator(
    private val workflow: DriverWorkflowEngine,
    private val source: DriverLocationSource,
    private val main: Handler,
    private val wakeLockFactory: (Long) -> PowerManager.WakeLock,
) {
    internal inner class Request internal constructor(
        private val listener: LocationListener,
        private val timeout: Runnable,
        private val wakeLock: PowerManager.WakeLock,
        private val onFinished: () -> Unit,
    ) {
        private var finished = false

        fun cancel() {
            finish(notify = false)
        }

        private fun finish(
            location: Location? = null,
            failure: String = "location_timeout",
            notify: Boolean = true,
        ) {
            check(Looper.myLooper() == Looper.getMainLooper()) {
                "location_finish_must_run_on_main_thread"
            }
            if (finished) return
            finished = true
            main.removeCallbacks(timeout)
            runCatching { source.removeUpdates(listener) }
            if (wakeLock.isHeld) runCatching { wakeLock.release() }
            onFinished()
            if (notify) {
                if (location != null) onLocation(location)
                else onFailure(failure)
            }
        }

        private lateinit var onLocation: (Location) -> Unit
        private lateinit var onFailure: (String) -> Unit

        internal fun bindCallbacks(
            location: (Location) -> Unit,
            failure: (String) -> Unit,
        ) {
            onLocation = location
            onFailure = failure
        }

        internal fun deliver(location: Location) = finish(location = location)
        internal fun fail(reason: String) = finish(failure = reason)
        internal fun isFinished() = finished
    }

    private val requests = linkedMapOf<String, Request>()

    fun acquire(
        requestId: String,
        transitionAt: String,
        onLocation: (Location) -> Unit,
        onFailure: (String) -> Unit,
    ): Request? {
        check(Looper.myLooper() == Looper.getMainLooper()) {
            "location_request_must_run_on_main_thread"
        }
        require(requestId.isNotBlank()) { "location_request_id_required" }
        if (requests.containsKey(requestId)) return requests[requestId]

        val remainingMs = workflow.remainingLocationWindowMillis(transitionAt)
        if (remainingMs <= 0L) {
            onFailure("gps_recovery_window_expired")
            return null
        }
        val provider = source.bestProvider()
        if (provider == null) {
            onFailure("location_unavailable")
            return null
        }

        val wakeLock = try {
            wakeLockFactory(remainingMs.coerceAtMost(30_000L)).apply {
                setReferenceCounted(false)
                acquire(remainingMs.coerceAtMost(30_000L))
            }
        } catch (_: Exception) {
            onFailure("location_unavailable")
            return null
        }

        lateinit var request: Request
        lateinit var listener: LocationListener
        lateinit var timeout: Runnable
        listener = LocationListener { location ->
            if (!request.isFinished()) {
                val evidence = JSONObject()
                    .put("latitude", location.latitude)
                    .put("longitude", location.longitude)
                    .put("horizontalAccuracyM", location.accuracy.toDouble())
                    .put("fixAt", Instant.ofEpochMilli(location.time).toString())
                    .put("provider", location.provider ?: "android")
                if (workflow.acceptsLocationEvidence(evidence, transitionAt)) {
                    request.deliver(location)
                }
            }
        }
        timeout = Runnable { request.fail("location_timeout") }
        request = Request(listener, timeout, wakeLock) { requests.remove(requestId) }
        request.bindCallbacks(onLocation, onFailure)
        requests[requestId] = request

        try {
            source.requestLocationUpdates(provider, listener, Looper.getMainLooper())
            main.postDelayed(timeout, remainingMs)
        } catch (_: Exception) {
            requests.remove(requestId)
            request.fail("location_unavailable")
            return null
        }
        return request
    }

    fun release(requestId: String) {
        check(Looper.myLooper() == Looper.getMainLooper()) {
            "location_finish_must_run_on_main_thread"
        }
        requests.remove(requestId)?.cancel()
    }

    fun releaseAll() {
        check(Looper.myLooper() == Looper.getMainLooper()) {
            "location_finish_must_run_on_main_thread"
        }
        requests.keys.toList().forEach(::release)
    }
}
