package `in`.samtravels.app

import java.time.Duration
import java.time.Instant
import kotlin.math.abs

/** Shared native policy for event-bound location evidence; never accepts late fixes. */
internal object LocationEvidencePolicy {
    const val VERSION = "location-evidence.v1"
    const val DRIVER_EVENT_VERSION = "gps-event-fix-v2"
    const val MAX_ACCURACY_METERS = 50.0
    const val MAX_FIX_AGE_MILLIS = 30_000L
    const val DRIVER_EVENT_WINDOW_MILLIS = 120_000L

    fun isWithinEventWindow(transitionAt: String, nowMillis: Long): Boolean =
        isWithinWindow(transitionAt, nowMillis, MAX_FIX_AGE_MILLIS)

    fun windowForPolicyVersion(policyVersion: String): Long = when (policyVersion) {
        VERSION -> MAX_FIX_AGE_MILLIS
        DRIVER_EVENT_VERSION -> DRIVER_EVENT_WINDOW_MILLIS
        else -> throw IllegalArgumentException("gps_policy_version_unsupported")
    }

    fun isWithinDriverEventWindow(
        transitionAt: String,
        nowMillis: Long,
        policyVersion: String = DRIVER_EVENT_VERSION,
    ): Boolean = isWithinWindow(transitionAt, nowMillis, windowForPolicyVersion(policyVersion))

    private fun isWithinWindow(transitionAt: String, nowMillis: Long, windowMillis: Long): Boolean {
        val transitionMillis = runCatching { Instant.parse(transitionAt).toEpochMilli() }.getOrNull() ?: return false
        return abs(nowMillis - transitionMillis) <= windowMillis
    }

    fun failureReason(
        latitude: Double,
        longitude: Double,
        accuracyMeters: Double,
        fixAtMillis: Long,
        transitionAt: String,
        nowMillis: Long,
        maxFixAgeMillis: Long = MAX_FIX_AGE_MILLIS,
    ): String? {
        if (!latitude.isFinite() || latitude !in -90.0..90.0 ||
            !longitude.isFinite() || longitude !in -180.0..180.0) return "invalid_coordinates"
        if (!accuracyMeters.isFinite() || accuracyMeters <= 0.0) return "invalid_accuracy"
        if (accuracyMeters > MAX_ACCURACY_METERS) return "accuracy_exceeds_50m"
        val transitionMillis = runCatching { Instant.parse(transitionAt).toEpochMilli() }.getOrNull()
            ?: return "invalid_transition_timestamp"
        if (fixAtMillis > nowMillis) return "fix_from_future"
        if (abs(nowMillis - transitionMillis) > maxFixAgeMillis ||
            abs(fixAtMillis - transitionMillis) > maxFixAgeMillis) return "fix_outside_event_window"
        return null
    }

    fun accepts(
        latitude: Double,
        longitude: Double,
        accuracyMeters: Double,
        fixAtMillis: Long,
        transitionAt: String,
        nowMillis: Long,
    ): Boolean = failureReason(latitude, longitude, accuracyMeters, fixAtMillis, transitionAt, nowMillis) == null
}

/** Compatibility alias while Fuel and driver callers migrate to the shared policy. */
internal typealias FuelLocationCapturePolicy = LocationEvidencePolicy
