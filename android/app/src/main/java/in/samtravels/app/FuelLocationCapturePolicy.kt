package `in`.samtravels.app

/** Shared native validation for fresh Fuel GPS evidence; never accepts last-known fixes. */
internal object FuelLocationCapturePolicy {
    const val VERSION = "fuel-submit-fix-v1"
    const val MAX_ACCURACY_METERS = 50.0
    const val MAX_FIX_AGE_MILLIS = 30_000L

    fun accepts(latitude: Double, longitude: Double, accuracyMeters: Double, fixAtMillis: Long, nowMillis: Long): Boolean {
        val age = nowMillis - fixAtMillis
        return latitude.isFinite() && latitude in -90.0..90.0 &&
            longitude.isFinite() && longitude in -180.0..180.0 &&
            accuracyMeters.isFinite() && accuracyMeters > 0.0 &&
            accuracyMeters <= MAX_ACCURACY_METERS &&
            age in 0..MAX_FIX_AGE_MILLIS
    }
}
