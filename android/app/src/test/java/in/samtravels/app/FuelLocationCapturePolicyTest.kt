package `in`.samtravels.app

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant

class FuelLocationCapturePolicyTest {
    private val now = 1_000_000L
    private val transitionAt = Instant.ofEpochMilli(now - 5_000).toString()

    @Test fun acceptsAccurateFixBoundToPurchaseEventTime() {
        assertTrue(FuelLocationCapturePolicy.accepts(
            19.076, 72.8777, 12.5, now - 5_000, transitionAt, now,
        ))
    }

    @Test fun rejectsAccuracyWorseThanFiftyMetres() {
        assertFalse(FuelLocationCapturePolicy.accepts(
            19.076, 72.8777, 50.1, now - 5_000, transitionAt, now,
        ))
    }

    @Test fun rejectsFixOutsideTheEventWindowEvenWhenItWasJustCaptured() {
        assertFalse(FuelLocationCapturePolicy.accepts(
            19.076, 72.8777, 8.0, now - 35_001, transitionAt, now,
        ))
    }

    @Test fun rejectsFutureFixesAndInvalidCoordinatesOrAccuracy() {
        assertFalse(FuelLocationCapturePolicy.accepts(
            19.076, 72.8777, 8.0, now + 1, transitionAt, now,
        ))
        assertFalse(FuelLocationCapturePolicy.accepts(
            91.0, 72.8777, 8.0, now - 5_000, transitionAt, now,
        ))
        assertFalse(FuelLocationCapturePolicy.accepts(
            19.076, 181.0, 8.0, now - 5_000, transitionAt, now,
        ))
        assertFalse(FuelLocationCapturePolicy.accepts(
            19.076, 72.8777, 0.0, now - 5_000, transitionAt, now,
        ))
    }

    @Test fun rejectsCachedFixesWhenAcquisitionOccursAfterTheEventDeadline() {
        assertFalse(FuelLocationCapturePolicy.accepts(
            19.076, 72.8777, 8.0, now - 5_000, transitionAt,
            now + FuelLocationCapturePolicy.MAX_FIX_AGE_MILLIS + 1,
        ))
    }

    @Test fun refusesFuelRecoveryAfterTheOriginalThirtySecondWindow() {
        assertFalse(FuelLocationCapturePolicy.isWithinEventWindow(
            transitionAt, now + FuelLocationCapturePolicy.MAX_FIX_AGE_MILLIS + 1,
        ))
    }
    @Test fun driverEvidenceRemainsEligibleThroughoutTheTwoMinuteRetryWindow() {
        assertTrue(LocationEvidencePolicy.isWithinDriverEventWindow(
            transitionAt, now + 114_999L,
        ))
        assertFalse(LocationEvidencePolicy.isWithinDriverEventWindow(
            transitionAt, now + LocationEvidencePolicy.DRIVER_EVENT_WINDOW_MILLIS + 1,
        ))
    }
}
