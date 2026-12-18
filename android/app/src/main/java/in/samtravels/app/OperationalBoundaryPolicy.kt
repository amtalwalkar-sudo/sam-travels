package `in`.samtravels.app

import java.time.Instant
import java.time.LocalTime
import java.time.ZoneId

/** Pure 04:00 Asia/Kolkata boundary calculation used by startup/resume presentation. */
internal object OperationalBoundaryPolicy {
    private val zone = ZoneId.of("Asia/Kolkata")
    private val boundaryTime = LocalTime.of(4, 0)

    /** Returns the first boundary strictly after the supplied shift start. */
    fun nextBoundaryAt(shiftStartedAt: String): Instant {
        val started = Instant.parse(shiftStartedAt)
        val localDate = started.atZone(zone).toLocalDate()
        val sameDateBoundary = localDate.atTime(boundaryTime).atZone(zone).toInstant()
        return if (sameDateBoundary.isAfter(started)) sameDateBoundary
        else localDate.plusDays(1).atTime(boundaryTime).atZone(zone).toInstant()
    }

    fun isPending(shiftStartedAt: String?, now: Instant = Instant.now()): Boolean {
        if (shiftStartedAt.isNullOrBlank()) return false
        return !now.isBefore(nextBoundaryAt(shiftStartedAt))
    }
}
