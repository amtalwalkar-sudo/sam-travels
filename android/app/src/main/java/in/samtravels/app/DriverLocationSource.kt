package `in`.samtravels.app

import android.content.Context
import android.location.LocationListener
import android.location.LocationManager
import android.os.Looper
import java.util.IdentityHashMap

/**
 * Requests satellite and network-assisted fixes concurrently. The service/plugin
 * applies the event-specific accuracy and timestamp policy to every callback.
 */
internal interface DriverLocationSource {
    fun bestProvider(): String?
    fun requestLocationUpdates(provider: String, listener: LocationListener, looper: Looper)
    fun removeUpdates(listener: LocationListener)
}

internal object DriverLocationProviders {
    const val GPS = LocationManager.GPS_PROVIDER
    const val NETWORK = LocationManager.NETWORK_PROVIDER
    const val SEPARATOR = ","

    /** Keep both independent sources when enabled; never prefer GPS to the exclusion of network. */
    fun enabledProviders(isEnabled: (String) -> Boolean): List<String> =
        listOf(GPS, NETWORK).filter { provider -> runCatching { isEnabled(provider) }.getOrDefault(false) }

    fun encode(providers: List<String>): String? =
        providers.distinct().filter { it == GPS || it == NETWORK }.takeIf { it.isNotEmpty() }?.joinToString(SEPARATOR)

    fun decode(value: String): List<String> =
        value.split(SEPARATOR).filter { it == GPS || it == NETWORK }.distinct()
}

internal class AndroidDriverLocationSource(
    private val manager: LocationManager,
) : DriverLocationSource {
    private val registered = IdentityHashMap<LocationListener, MutableList<String>>()

    override fun bestProvider(): String? =
        DriverLocationProviders.encode(
            DriverLocationProviders.enabledProviders(manager::isProviderEnabled),
        )

    override fun requestLocationUpdates(provider: String, listener: LocationListener, looper: Looper) {
        val candidates = DriverLocationProviders.decode(provider)
        require(candidates.isNotEmpty()) { "location_provider_unavailable" }
        val started = mutableListOf<String>()
        var lastFailure: Exception? = null
        for (candidate in candidates) {
            try {
                manager.requestLocationUpdates(candidate, 0L, 0f, listener, looper)
                started += candidate
            } catch (failure: SecurityException) {
                lastFailure = failure
            } catch (failure: IllegalArgumentException) {
                lastFailure = failure
            } catch (failure: RuntimeException) {
                lastFailure = failure
            }
        }
        if (started.isEmpty()) {
            throw lastFailure ?: IllegalStateException("location_provider_unavailable")
        }
        synchronized(registered) { registered[listener] = started }
    }

    override fun removeUpdates(listener: LocationListener) {
        val providers = synchronized(registered) { registered.remove(listener) } ?: return
        // LocationManager removes a listener across providers; one call is sufficient.
        if (providers.isNotEmpty()) manager.removeUpdates(listener)
    }
}

internal object DriverLocationSourceFactory {
    @Volatile var overrideForTests: DriverLocationSource? = null

    fun create(context: Context): DriverLocationSource =
        overrideForTests ?: AndroidDriverLocationSource(
            context.applicationContext.getSystemService(Context.LOCATION_SERVICE) as LocationManager,
        )
}
