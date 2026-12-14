package `in`.samtravels.app

import android.content.Intent
import android.graphics.Color
import android.os.Build
import android.view.View
import android.os.Bundle
import com.getcapacitor.BridgeActivity

class MainActivity : BridgeActivity() {
    private var activityResumed = false
    private var activityTopResumed = Build.VERSION.SDK_INT < Build.VERSION_CODES.Q

    override fun onCreate(savedInstanceState: Bundle?) {
        NativeBusinessSettingsBackup.ensureRegistered()
        NativeVehicleBackup.ensureRegistered()
        NativeDriverRecordsBackup.ensureRegistered()
        NativeComplianceBackup.ensureRegistered()
        NativeMaintenanceBackup.ensureRegistered()
        NativeFinanceBackup.ensureRegistered()
        NativeBusinessExpensesBackup.ensureRegistered()
        NativePerformanceBackup.ensureRegistered()
        registerPlugin(RoomStorePlugin::class.java)
        registerPlugin(DriverWorkflowPlugin::class.java)
        registerPlugin(TimelineEnrichmentPlugin::class.java)
        registerPlugin(DeviceReadinessPlugin::class.java)
        registerPlugin(SecureVaultPlugin::class.java)
        registerPlugin(BackupKeyVaultPlugin::class.java)
        registerPlugin(BackupPlugin::class.java)
        registerPlugin(DiagnosticsPlugin::class.java)
        persistDropboxCallback(intent)
        super.onCreate(savedInstanceState)
        window.statusBarColor = Color.rgb(244, 246, 248)
        window.navigationBarColor = Color.rgb(244, 246, 248)
        window.decorView.systemUiVisibility = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR or
            (if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR else 0)
        BackgroundBackupScheduler.schedule(this)
        TimelineEnrichmentScheduler.schedule(this)
    }

    override fun onResume() {
        super.onResume()
        activityResumed = true
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) activityTopResumed = true
        scheduleForegroundOverlayResume()
    }

    override fun onPause() {
        activityResumed = false
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) activityTopResumed = false
        super.onPause()
    }

    override fun onTopResumedActivityChanged(isTopResumedActivity: Boolean) {
        super.onTopResumedActivityChanged(isTopResumedActivity)
        activityTopResumed = isTopResumedActivity
        if (isTopResumedActivity) scheduleForegroundOverlayResume()
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) scheduleForegroundOverlayResume()
    }

    /** The same lifecycle evidence used by the production resume callback and instrumentation. */
    internal fun isForegroundEligibleForLocationService(): Boolean =
        activityResumed && activityTopResumed && hasWindowFocus()

    private fun scheduleForegroundOverlayResume() {
        // Start synchronously from the Activity callback that establishes the
        // foreground eligibility required by Android's while-in-use location rule.
        // Deferring this work can let the Activity leave that eligible state before
        // DriverOverlayService calls startForeground().
        if (isForegroundEligibleForLocationService()) {
            resumeEnabledOverlayFromForeground()
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        persistDropboxCallback(intent)
    }

    /**
     * If Android deferred overlay restart at boot because background location
     * permission is unavailable, reopening the app in the foreground safely
     * resumes the user's previously enabled overlay.
     */
    private fun resumeEnabledOverlayFromForeground() {
        val preferences = getSharedPreferences("sam_travels_driver_overlay", MODE_PRIVATE)
        if (!isForegroundEligibleForLocationService() ||
            !preferences.getBoolean("overlay_enabled", false) ||
            !preferences.getBoolean("boot_resume_deferred", false) ||
            !android.provider.Settings.canDrawOverlays(this)) return
        val hasLocation = checkSelfPermission(android.Manifest.permission.ACCESS_FINE_LOCATION) == android.content.pm.PackageManager.PERMISSION_GRANTED ||
            checkSelfPermission(android.Manifest.permission.ACCESS_COARSE_LOCATION) == android.content.pm.PackageManager.PERMISSION_GRANTED
        if (!hasLocation) return
        try {
            val service = Intent(this, DriverOverlayService::class.java)
            if (android.os.Build.VERSION.SDK_INT >= 26) startForegroundService(service) else startService(service)
            // The service clears the deferred marker only after startForeground()
            // succeeds. startForegroundService() returning does not prove that the
            // asynchronous service startup passed Android's while-in-use checks.
        } catch (_: Exception) {
            // Keep the deferred marker: the user can retry by reopening the app.
        }
    }

    private fun persistDropboxCallback(intent: Intent?) {
        val uri = intent?.data ?: return
        if (uri.scheme != "samtravels" || uri.host != "oauth") return
        getSharedPreferences("sam_travels_oauth", MODE_PRIVATE)
            .edit()
            .putString("pending_callback_url", uri.toString())
            .apply()
    }
}
