package `in`.samtravels.app

import java.time.Duration
import java.time.Instant
import kotlin.math.abs

/** Shared native policy for event-bound location evidence; never accepts late fixes. */
internal object FuelLocationCapturePolicy {
    const val VERSION = "location-evidence.v1"
    const val MAX_ACCURACY_METERS = 50.0
    const val MAX_FIX_AGE_MILLIS = 30_000L

    fun isWithinEventWindow(transitionAt: String, nowMillis: Long): Boolean {
        val transitionMillis = runCatching { Instant.parse(transitionAt).toEpochMilli() }.getOrNull() ?: return false
        return abs(nowMillis - transitionMillis) <= MAX_FIX_AGE_MILLIS
    }

    fun accepts(
        latitude: Double,
        longitude: Double,
        accuracyMeters: Double,
        fixAtMillis: Long,
        transitionAt: String,
        nowMillis: Long,
    ): Boolean {
        val transitionMillis = runCatching { Instant.parse(transitionAt).toEpochMilli() }.getOrNull() ?: return false
        return latitude.isFinite() && latitude in -90.0..90.0 &&
            longitude.isFinite() && longitude in -180.0..180.0 &&
            accuracyMeters.isFinite() && accuracyMeters > 0.0 &&
            accuracyMeters <= MAX_ACCURACY_METERS &&
            fixAtMillis <= nowMillis &&
            abs(fixAtMillis - transitionMillis) <= MAX_FIX_AGE_MILLIS
    }
}
