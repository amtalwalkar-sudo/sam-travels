package `in`.samtravels.app

import android.location.LocationManager
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class DriverLocationProvidersTest {
    @Test fun selectsGpsAndNetworkTogetherWhenBothAreEnabled() {
        val enabled = DriverLocationProviders.enabledProviders { it == LocationManager.GPS_PROVIDER || it == LocationManager.NETWORK_PROVIDER }
        assertEquals(listOf(LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER), enabled)
        assertEquals("gps,network", DriverLocationProviders.encode(enabled))
    }

    @Test fun retainsNetworkWhenGpsIsDisabled() {
        val enabled = DriverLocationProviders.enabledProviders { it == LocationManager.NETWORK_PROVIDER }
        assertEquals(listOf(LocationManager.NETWORK_PROVIDER), enabled)
        assertEquals(listOf(LocationManager.NETWORK_PROVIDER), DriverLocationProviders.decode(DriverLocationProviders.encode(enabled)!!))
    }

    @Test fun retainsGpsWhenNetworkIsDisabled() {
        val enabled = DriverLocationProviders.enabledProviders { it == LocationManager.GPS_PROVIDER }
        assertEquals(listOf(LocationManager.GPS_PROVIDER), enabled)
    }

    @Test fun returnsNoProviderWhenNeitherIsEnabled() {
        assertNull(DriverLocationProviders.encode(DriverLocationProviders.enabledProviders { false }))
    }

    @Test fun ignoresUnsupportedProviderTokensAndDuplicates() {
        assertEquals(listOf(LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER),
            DriverLocationProviders.decode("gps,passive,network,gps"))
    }
}
