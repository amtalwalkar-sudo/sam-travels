package `in`.samtravels.app

import androidx.test.ext.junit.runners.AndroidJUnit4
import org.junit.Assert.assertFalse
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class DeviceReadinessPolicyTest {
    @Test fun preciseLocationIsRequiredForDriverLocationActions() {
        assertTrue(DeviceReadinessPolicy.isPreciseLocationReady(true))
        assertFalse(DeviceReadinessPolicy.isPreciseLocationReady(false))
    }

    @Test fun overlayIsRequiredOnlyAfterTheDriverEnablesIt() {
        assertFalse(DeviceReadinessPolicy.isOverlayRequired(false))
        assertTrue(DeviceReadinessPolicy.isOverlayRequired(true))
    }

    @Test fun backgroundLocationIsRequiredForFuelCaptureEvenWithoutFloatingControls() {
        assertFalse(DeviceReadinessPolicy.needsBackgroundLocation(28))
        assertTrue(DeviceReadinessPolicy.needsBackgroundLocation(29))
        assertTrue(DeviceReadinessPolicy.needsBackgroundLocation(35))
    }

    @Test fun notificationsAreVersionAndFeatureGated() {
        assertFalse(DeviceReadinessPolicy.needsNotificationPermission(32, true))
        assertFalse(DeviceReadinessPolicy.needsNotificationPermission(35, false))
        assertTrue(DeviceReadinessPolicy.needsNotificationPermission(35, true))
    }

    @Test fun settingsLaunchUsesPreferredThenAppDetailsThenGeneralFallback() {
        val preferredOnly = mutableListOf<String>()
        val preferredFallback = DeviceReadinessPolicy.launchWithFallback(
            preferred = { preferredOnly.add("preferred") },
            appDetails = { preferredOnly.add("app_details") },
            generalSettings = { preferredOnly.add("general_settings") },
        )
        assertFalse(preferredFallback)
        assertEquals(listOf("preferred"), preferredOnly)

        val appDetailsFallback = mutableListOf<String>()
        val usedAppDetails = DeviceReadinessPolicy.launchWithFallback(
            preferred = { appDetailsFallback.add("preferred"); throw IllegalStateException("preferred_unavailable") },
            appDetails = { appDetailsFallback.add("app_details") },
            generalSettings = { appDetailsFallback.add("general_settings") },
        )
        assertTrue(usedAppDetails)
        assertEquals(listOf("preferred", "app_details"), appDetailsFallback)

        val generalSettingsFallback = mutableListOf<String>()
        val usedGeneralSettings = DeviceReadinessPolicy.launchWithFallback(
            preferred = { generalSettingsFallback.add("preferred"); throw IllegalStateException("preferred_unavailable") },
            appDetails = { generalSettingsFallback.add("app_details"); throw IllegalStateException("app_details_unavailable") },
            generalSettings = { generalSettingsFallback.add("general_settings") },
        )
        assertTrue(usedGeneralSettings)
        assertEquals(listOf("preferred", "app_details", "general_settings"), generalSettingsFallback)
    }

    @Test fun locationServiceCheckUsesModernApiWhenAvailable() {
        assertTrue(DeviceReadinessPolicy.isLocationEnabled(35, true, false, false))
        assertFalse(DeviceReadinessPolicy.isLocationEnabled(35, false, true, true))
        assertTrue(DeviceReadinessPolicy.isLocationEnabled(27, false, false, true))
    }
}
