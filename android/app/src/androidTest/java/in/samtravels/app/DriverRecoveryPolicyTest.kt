package `in`.samtravels.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant

class DriverRecoveryPolicyTest {
    private val transition = Instant.parse("2026-11-04T10:00:00Z")

    @Test fun legacySidecarsRetainTheirFormerThreeConsumedAttempts() {
        assertEquals(3, DriverRecoveryPolicy.persistedAttemptCount("location-evidence.v1", null))
        assertEquals(0, DriverRecoveryPolicy.persistedAttemptCount("gps-event-fix-v2", null))
        assertEquals(7, DriverRecoveryPolicy.persistedAttemptCount("location-evidence.v1", 7))
    }

    @Test fun allowsExactlyTwelveGpsAcquisitionAttempts() {
        assertTrue(DriverRecoveryPolicy.canStartGpsAttempt(0))
        for (completed in 1 until DriverRecoveryPolicy.MAX_GPS_ACQUISITION_ATTEMPTS) {
            assertTrue(DriverRecoveryPolicy.canStartGpsAttempt(completed))
        }
        assertFalse(DriverRecoveryPolicy.canStartGpsAttempt(DriverRecoveryPolicy.MAX_GPS_ACQUISITION_ATTEMPTS))
        assertFalse(DriverRecoveryPolicy.canStartGpsAttempt(DriverRecoveryPolicy.MAX_GPS_ACQUISITION_ATTEMPTS + 1))
    }

    @Test fun acceptsPendingEventInsideOriginalGpsWindow() {
        assertTrue(DriverRecoveryPolicy.isWithinGpsWindow(transition.toString(), transition.plusSeconds(119)))
    }

    @Test fun acceptsExact120SecondEvidenceBoundaryAndRejectsOneMillisecondBeyond() {
        assertTrue(DriverRecoveryPolicy.isWithinGpsWindow(transition.toString(), transition.plusMillis(120_000)))
        assertFalse(DriverRecoveryPolicy.isWithinGpsWindow(transition.toString(), transition.plusMillis(120_001)))
    }

    @Test fun rejectsPendingEventOutsideOriginalGpsWindow() {
        assertFalse(DriverRecoveryPolicy.isWithinGpsWindow(transition.toString(), transition.plusSeconds(121)))
    }

    @Test fun legacyV1SidecarsKeepTheirOriginalThirtySecondWindow() {
        assertTrue(LocationEvidencePolicy.isWithinDriverEventWindow(transition.toString(), transition.plusMillis(30_000).toEpochMilli(), LocationEvidencePolicy.VERSION))
        assertFalse(LocationEvidencePolicy.isWithinDriverEventWindow(transition.toString(), transition.plusMillis(30_001).toEpochMilli(), LocationEvidencePolicy.VERSION))
        assertTrue(LocationEvidencePolicy.isWithinDriverEventWindow(transition.toString(), transition.plusMillis(120_000).toEpochMilli(), LocationEvidencePolicy.DRIVER_EVENT_VERSION))
    }

    @Test fun rejectsMalformedTransitionTimestamp() {
        assertFalse(DriverRecoveryPolicy.isWithinGpsWindow("not-a-timestamp", transition))
    }

    @Test fun acquisitionDeadlineUsesOnlyRemainingOriginalEvidenceWindow() {
        assertEquals(105_000L, DriverRecoveryPolicy.remainingGpsWindowMillis(
            transition.toString(), transition.plusSeconds(15),
        ))
        assertEquals(0L, DriverRecoveryPolicy.remainingGpsWindowMillis(
            transition.toString(), transition.plusSeconds(120),
        ))
    }

    @Test fun acquisitionDeadlineNeverExceedsTwoMinutesForFutureTimestamp() {
        assertEquals(120_000L, DriverRecoveryPolicy.remainingGpsWindowMillis(
            transition.plusSeconds(5).toString(), transition,
        ))
    }
}
