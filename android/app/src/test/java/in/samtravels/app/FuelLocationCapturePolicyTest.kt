package `in`.samtravels.app

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class FuelLocationCapturePolicyTest {
    private val now = 1_000_000L

    @Test fun acceptsFreshAccurateFix() {
        assertTrue(FuelLocationCapturePolicy.accepts(19.076, 72.8777, 12.5, now - 5_000, now))
    }

    @Test fun rejectsAccuracyWorseThanFiftyMetres() {
        assertFalse(FuelLocationCapturePolicy.accepts(19.076, 72.8777, 50.1, now - 1_000, now))
    }

    @Test fun rejectsStaleAndFutureFixes() {
        assertFalse(FuelLocationCapturePolicy.accepts(19.076, 72.8777, 8.0, now - 30_001, now))
        assertFalse(FuelLocationCapturePolicy.accepts(19.076, 72.8777, 8.0, now + 1, now))
    }

    @Test fun rejectsOutOfRangeCoordinatesAndInvalidAccuracy() {
        assertFalse(FuelLocationCapturePolicy.accepts(91.0, 72.8777, 8.0, now, now))
        assertFalse(FuelLocationCapturePolicy.accepts(19.076, 181.0, 8.0, now, now))
        assertFalse(FuelLocationCapturePolicy.accepts(19.076, 72.8777, 0.0, now, now))
    }
}
