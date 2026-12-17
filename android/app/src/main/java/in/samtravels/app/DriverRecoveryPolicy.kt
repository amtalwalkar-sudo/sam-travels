package `in`.samtravels.app

import java.time.Duration
import java.time.Instant
import kotlin.math.abs

/** The approved event GPS fix must remain within two minutes of the original gesture instant. */
internal object DriverRecoveryPolicy {
    const val GPS_EVIDENCE_WINDOW_MILLIS = 120_000L
    const val MAX_GPS_ACQUISITION_ATTEMPTS = 12

    fun canStartGpsAttempt(attemptCount: Int): Boolean =
        attemptCount in 0 until MAX_GPS_ACQUISITION_ATTEMPTS

    /** Older v1 sidecars ran the former three-attempt worker without a persisted counter. */
    fun persistedAttemptCount(policyVersion: String, storedAttemptCount: Int?): Int =
        storedAttemptCount ?: if (policyVersion == "location-evidence.v1") 3 else 0

    fun isWithinGpsWindow(transitionAt: String, now: Instant = Instant.now()): Boolean = runCatching {
        abs(Duration.between(Instant.parse(transitionAt), now).toMillis()) <= GPS_EVIDENCE_WINDOW_MILLIS
    }.getOrDefault(false)

    /** Remaining acquisition time is capped to the two-minute event window, even for a future-dated command. */
    fun remainingGpsWindowMillis(transitionAt: String, now: Instant = Instant.now()): Long = runCatching {
        Duration.between(now, Instant.parse(transitionAt).plusMillis(GPS_EVIDENCE_WINDOW_MILLIS))
            .toMillis().coerceIn(0L, GPS_EVIDENCE_WINDOW_MILLIS)
    }.getOrDefault(0L)
}
