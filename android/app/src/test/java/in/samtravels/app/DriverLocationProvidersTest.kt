package `in`.samtravels.app

import android.location.LocationListener
import android.location.LocationManager
import android.os.Looper
import java.lang.reflect.Proxy
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Test

class DriverLocationProvidersTest {
    private class FakeBackend(
        private val enabled: Set<String> = setOf(LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER),
        private val failures: Map<String, RuntimeException> = emptyMap(),
    ) : DriverLocationBackend {
        val requests = mutableListOf<String>()
        val removals = mutableListOf<LocationListener>()

        override fun isProviderEnabled(provider: String): Boolean = provider in enabled

        override fun requestLocationUpdates(provider: String, listener: LocationListener, looper: Looper?) {
            requests += provider
            failures[provider]?.let { throw it }
        }

        override fun removeUpdates(listener: LocationListener) {
            removals += listener
        }
    }

    private fun listener(): LocationListener =
        Proxy.newProxyInstance(
            LocationListener::class.java.classLoader,
            arrayOf(LocationListener::class.java),
        ) { proxy, method, args ->
            when (method.name) {
                "equals" -> proxy === args?.firstOrNull()
                "hashCode" -> System.identityHashCode(proxy)
                "toString" -> "FakeLocationListener"
                else -> null
            }
        } as LocationListener

    @Test fun selectsGpsAndNetworkTogetherWhenBothAreEnabled() {
        val enabled = DriverLocationProviders.enabledProviders {
            it == LocationManager.GPS_PROVIDER || it == LocationManager.NETWORK_PROVIDER
        }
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

    @Test fun registersBothEnabledProvidersForTheSameListener() {
        val backend = FakeBackend()
        val listener = listener()
        AndroidDriverLocationSource(backend).requestLocationUpdates("gps,network", listener, null)
        assertEquals(listOf("gps", "network"), backend.requests)
    }

    @Test fun continuesWithNetworkWhenGpsRegistrationFails() {
        val backend = FakeBackend(failures = mapOf("gps" to SecurityException("gps denied")))
        val listener = listener()
        AndroidDriverLocationSource(backend).requestLocationUpdates("gps,network", listener, null)
        assertEquals(listOf("gps", "network"), backend.requests)
    }

    @Test fun continuesWithGpsWhenNetworkRegistrationFails() {
        val backend = FakeBackend(failures = mapOf("network" to IllegalArgumentException("network unavailable")))
        val listener = listener()
        AndroidDriverLocationSource(backend).requestLocationUpdates("gps,network", listener, null)
        assertEquals(listOf("gps", "network"), backend.requests)
    }

    @Test fun throwsOnlyWhenEveryProviderRegistrationFails() {
        val backend = FakeBackend(failures = mapOf(
            "gps" to SecurityException("gps denied"),
            "network" to IllegalArgumentException("network unavailable"),
        ))
        assertThrows(SecurityException::class.java) {
            AndroidDriverLocationSource(backend).requestLocationUpdates("gps,network", listener(), null)
        }
        assertEquals(listOf("gps", "network"), backend.requests)
    }

    @Test fun removesRegisteredListenerOnceAndMakesCleanupIdempotent() {
        val backend = FakeBackend()
        val listener = listener()
        val source = AndroidDriverLocationSource(backend)
        source.requestLocationUpdates("gps,network", listener, null)
        source.removeUpdates(listener)
        source.removeUpdates(listener)
        assertEquals(listOf(listener), backend.removals)
    }


    @Test fun cleansUpSuccessfulProviderAfterTheOtherProviderFails() {
        val backend = FakeBackend(failures = mapOf("gps" to SecurityException("gps denied")))
        val listener = listener()
        val source = AndroidDriverLocationSource(backend)
        source.requestLocationUpdates("gps,network", listener, null)
        source.removeUpdates(listener)
        assertEquals(listOf(listener), backend.removals)
    }

    @Test fun rejectsUnknownProviderWithoutRegisteringAnything() {
        val backend = FakeBackend()
        assertThrows(IllegalArgumentException::class.java) {
            AndroidDriverLocationSource(backend).requestLocationUpdates("passive", listener(), null)
        }
        assertEquals(emptyList<String>(), backend.requests)
    }

    @Test fun doesNotRemoveListenerWhenNoRegistrationWasCompleted() {
        val backend = FakeBackend()
        AndroidDriverLocationSource(backend).removeUpdates(listener())
        assertEquals(0, backend.removals.size)
    }
}
