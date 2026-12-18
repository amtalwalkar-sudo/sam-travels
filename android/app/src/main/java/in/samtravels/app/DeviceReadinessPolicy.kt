package `in`.samtravels.app

internal object DeviceReadinessPolicy {
    /** Try the most specific Android settings screen, then app details, then general Settings. */
    fun launchWithFallback(preferred: () -> Unit, appDetails: () -> Unit, generalSettings: () -> Unit): Boolean {
        try {
            preferred()
            return false
        } catch (_: Exception) {
            try {
                appDetails()
                return true
            } catch (_: Exception) {
                generalSettings()
                return true
            }
        }
    }

    fun isPreciseLocationReady(fineGranted: Boolean): Boolean = fineGranted
    fun isOverlayRequired(overlayEnabled: Boolean): Boolean = overlayEnabled
    /** Fuel GPS is captured by WorkManager even when floating controls are disabled. */
    fun needsBackgroundLocation(apiLevel: Int): Boolean = apiLevel >= 29
    fun needsNotificationPermission(apiLevel: Int, overlayEnabled: Boolean): Boolean = apiLevel >= 33 && overlayEnabled
    fun isLocationEnabled(apiLevel: Int, modernEnabled: Boolean, gpsEnabled: Boolean, networkEnabled: Boolean): Boolean =
        if (apiLevel >= 28) modernEnabled else gpsEnabled || networkEnabled
}
