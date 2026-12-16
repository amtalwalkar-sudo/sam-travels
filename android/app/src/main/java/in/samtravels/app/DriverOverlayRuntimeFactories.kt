package `in`.samtravels.app

import android.content.Context
import android.location.LocationListener
import android.location.LocationManager
import android.os.Looper
import androidx.room.Room
import java.util.IdentityHashMap

/**
 * Requests satellite and network-assisted fixes concurrently. The service/plugin
 * applies the event-specific accuracy and timestamp policy to every callback.
 */
internal interface DriverLocationSource {
    fun bestProvider(): String?
    fun requestLocationUpdates(provider: String, listener: LocationListener, looper: Looper?)
    fun removeUpdates(listener: LocationListener)
}

/** Narrow seam around Android's LocationManager so registration and cleanup are unit-testable. */
internal interface DriverLocationBackend {
    fun isProviderEnabled(provider: String): Boolean
    fun requestLocationUpdates(provider: String, listener: LocationListener, looper: Looper?)
    fun removeUpdates(listener: LocationListener)
}

internal class AndroidDriverLocationBackend(
    private val manager: LocationManager,
) : DriverLocationBackend {
    override fun isProviderEnabled(provider: String): Boolean = manager.isProviderEnabled(provider)

    override fun requestLocationUpdates(provider: String, listener: LocationListener, looper: Looper?) {
        manager.requestLocationUpdates(provider, 0L, 0f, listener, requireNotNull(looper) { "location_looper_required" })
    }

    override fun removeUpdates(listener: LocationListener) = manager.removeUpdates(listener)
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
    private val backend: DriverLocationBackend,
) : DriverLocationSource {
    private val registered = IdentityHashMap<LocationListener, MutableList<String>>()

    constructor(manager: LocationManager) : this(AndroidDriverLocationBackend(manager))

    override fun bestProvider(): String? =
        DriverLocationProviders.encode(
            DriverLocationProviders.enabledProviders(backend::isProviderEnabled),
        )

    override fun requestLocationUpdates(provider: String, listener: LocationListener, looper: Looper?) {
        val candidates = DriverLocationProviders.decode(provider)
        require(candidates.isNotEmpty()) { "location_provider_unavailable" }
        val started = mutableListOf<String>()
        var lastFailure: RuntimeException? = null
        for (candidate in candidates) {
            try {
                backend.requestLocationUpdates(candidate, listener, looper)
                started += candidate
            } catch (failure: RuntimeException) {
                // A disabled/unavailable provider must not prevent trying the other source.
                if (lastFailure == null) lastFailure = failure
            }
        }
        if (started.isEmpty()) {
            throw lastFailure ?: IllegalStateException("location_provider_unavailable")
        }
        synchronized(registered) { registered[listener] = started }
    }

    override fun removeUpdates(listener: LocationListener) {
        val providers = synchronized(registered) { registered.remove(listener) } ?: return
        if (providers.isNotEmpty()) backend.removeUpdates(listener)
    }
}

internal object DriverLocationSourceFactory {
    @Volatile var overrideForTests: DriverLocationSource? = null

    fun create(context: Context): DriverLocationSource =
        overrideForTests ?: AndroidDriverLocationSource(
            context.applicationContext.getSystemService(Context.LOCATION_SERVICE) as LocationManager,
        )
}/** Keeps test overlays on an isolated Room file while production always uses sam-travels.db. */
internal object DriverOverlayDatabaseFactory {
    @Volatile var databaseNameOverrideForTests: String? = null

    fun open(context: Context, databaseNameOverride: String? = databaseNameOverrideForTests): LocalDatabase =
        Room.databaseBuilder(
            context.applicationContext,
            LocalDatabase::class.java,
            databaseNameOverride ?: "sam-travels.db",
        ).addMigrations(LocalDatabase.MIGRATION_1_2, LocalDatabase.MIGRATION_2_3)
            .enableMultiInstanceInvalidation()
            .build()
}
