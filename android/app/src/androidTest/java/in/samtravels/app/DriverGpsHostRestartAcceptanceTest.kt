package `in`.samtravels.app

import android.content.Context
import android.location.Location
import android.location.LocationListener
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import java.time.Instant
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicReference

/** Durable Room-backed acceptance for GPS cancellation and reacquisition across host lifecycles. */
@RunWith(AndroidJUnit4::class)
class DriverGpsHostRestartAcceptanceTest {
    private lateinit var db: LocalDatabase
    private lateinit var source: FakeLocationSource
    private lateinit var coordinator: DriverGpsAcquisitionCoordinator
    private val wakeLocks = mutableListOf<PowerManager.WakeLock>()
    private val context get() = ApplicationProvider.getApplicationContext<Context>()
    private val instrumentation get() = InstrumentationRegistry.getInstrumentation()

    private class FakeLocationSource : DriverLocationSource {
        val listeners = mutableListOf<LocationListener>()
        val active = linkedSetOf<LocationListener>()
        override fun bestProvider(): String = "gps"
        override fun requestLocationUpdates(provider: String, listener: LocationListener, looper: Looper?) {
            assertEquals(Looper.getMainLooper(), looper)
            listeners += listener
            active += listener
        }
        override fun removeUpdates(listener: LocationListener) { active -= listener }
        fun deliver(index: Int, location: Location) {
            (listeners.getOrNull(index) ?: error("requested_listener_missing")).onLocationChanged(location)
        }
    }

    @Before fun setUp() {
        db = Room.inMemoryDatabaseBuilder(context, LocalDatabase::class.java)
            .allowMainThreadQueries().build()
        source = FakeLocationSource()
        coordinator = newCoordinator( "SamTravels:FirstHostAcceptance")
    }

    @After fun tearDown() {
        onMain { coordinator.releaseAll() }
        assertTrue(wakeLocks.none { it.isHeld })
        db.close()
    }

    private fun newCoordinator(tag: String) = DriverGpsAcquisitionCoordinator(
        DriverWorkflowEngine(db), source, Handler(Looper.getMainLooper()),
    ) {
        (context.getSystemService(Context.POWER_SERVICE) as PowerManager)
            .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, tag).apply {
                setReferenceCounted(false)
                wakeLocks += this
            }
    }

    @Test fun hostTeardownPreservesPendingWorkflowAndFreshHostCompletesSameEventOnce() {
        val now = Instant.now().minusSeconds(60).toString()
        fun putRecord(id: String, data: org.json.JSONObject) {
            val envelope = org.json.JSONObject().put("id", id).put("schemaVersion", 1)
                .put("createdAt", now).put("updatedAt", now).put("source", "android")
                .put("revision", 1).put("data", data)
            db.records().put(StoredRecord(id, envelope.toString(), 1, now))
        }
        putRecord("work:selected-driver", org.json.JSONObject()
            .put("schemaVersion", 1).put("driverId", "gps-host-restart-driver"))
        putRecord("feature:driver-records:driver:gps-host-restart-driver", org.json.JSONObject()
            .put("schemaVersion", 1).put("driverId", "gps-host-restart-driver")
            .put("name", "GPS Host Restart Driver").put("lifecycleState", "active"))
        putRecord("feature:driver-records:assignment:gps-host-restart-driver", org.json.JSONObject()
            .put("schemaVersion", 1).put("driverId", "gps-host-restart-driver")
            .put("assignments", org.json.JSONArray().put(org.json.JSONObject()
                .put("assignmentId", "gps-host-restart-assignment")
                .put("vehicleId", "feature:vehicle:MH01OR4567").put("assignedAt", now))))
        putRecord("feature:vehicle:MH01OR4567", org.json.JSONObject()
            .put("schemaVersion", 1).put("registrationNumber", "MH01OR4567")
            .put("make", "Test").put("model", "Sedan").put("vehicleType", "Sedan")
            .put("fuelType", "Petrol").put("yearOfManufacture", 2024)
            .put("ownership", "Owned").put("lifecycleState", "active"))

        val engine = DriverWorkflowEngine(db)
        val shiftAt = Instant.now().minusSeconds(4).toString()
        val shift = engine.queueCommand(org.json.JSONObject()
            .put("schemaVersion", 1).put("workflowVersion", 2)
            .put("commandId", "gps-host-restart-shift").put("eventId", "gps-host-restart-shift")
            .put("eventType", "shift_start").put("originSurface", "pwa")
            .put("transitionAt", shiftAt).put("expectedPriorState", "idle")
            .put("expectedRevision", 0).put("idempotencyKey", "gps-host-restart-shift")
            .put("odometer", org.json.JSONObject().put("schemaVersion", 1).put("readingKm", 52000)))
        engine.complete("gps-host-restart-shift", org.json.JSONObject()
            .put("latitude", 19.076).put("longitude", 72.8777)
            .put("horizontalAccuracyM", 8.0).put("fixAt", shiftAt).put("provider", "acceptance"))

        val pending = engine.queueOverlayTripTransition("trip_create")
        val command = pending.getJSONObject("command")
        val eventId = command.getString("eventId")
        val transitionAt = Instant.parse(command.getString("transitionAt"))
        val firstHostSuccess = AtomicInteger()
        onMain {
            assertNotNull(coordinator.acquire(eventId, transitionAt.toString(),
                { firstHostSuccess.incrementAndGet() }, { error("unexpected_first_host_failure:$it") }))
        }
        assertEquals(1, source.active.size)

        // Destroying a presentation host cancels only its Android listener/wake lock.
        // The command and original event identity remain durable in Room.
        onMain { coordinator.releaseAll() }
        assertTrue(source.active.isEmpty())
        assertTrue(wakeLocks.none { it.isHeld })
        assertEquals("pending_location", engine.intents().first {
            it.optJSONObject("command")?.optString("eventId") == eventId
        }.getString("status"))
        assertTrue("Host teardown must not commit a workflow event",
            engine.events().none { it.optString("eventId") == eventId })

        // A fresh host retries the same persisted command and commits it once.
        val freshCoordinator = DriverGpsAcquisitionCoordinator(
            engine, source, Handler(Looper.getMainLooper()),
        ) { timeoutMs ->
            (context.getSystemService(Context.POWER_SERVICE) as PowerManager)
                .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "SamTravels:FreshHostAcceptance").apply {
                    setReferenceCounted(false)
                    wakeLocks += this
                }
        }
        val completed = CountDownLatch(1)
        val completionFailure = AtomicReference<String?>()
        onMain {
            assertNotNull(freshCoordinator.acquire(eventId, transitionAt.toString(), {
                engine.complete(eventId, org.json.JSONObject()
                    .put("latitude", it.latitude).put("longitude", it.longitude)
                    .put("horizontalAccuracyM", it.accuracy.toDouble())
                    .put("fixAt", Instant.ofEpochMilli(it.time).toString())
                    .put("provider", it.provider ?: "android"))
                completed.countDown()
            }, { completionFailure.set(it); completed.countDown() }))
            source.deliver(1, location(transitionAt, accuracyM = 9f))
        }
        assertTrue("Fresh host must complete the retained command", completed.await(5, TimeUnit.SECONDS))
        assertNull(completionFailure.get())
        assertEquals(0, firstHostSuccess.get())
        assertEquals(1, engine.events().count { it.optString("eventId") == eventId })
        assertEquals("going_to_pickup", engine.snapshot().getString("state"))
        onMain { freshCoordinator.releaseAll() }
        assertTrue(source.active.isEmpty())
        assertTrue(wakeLocks.none { it.isHeld })
    }


    private fun location(at: Instant, accuracyM: Float): Location =
        Location("gps").apply {
            latitude = 19.076
            longitude = 72.8777
            accuracy = accuracyM
            time = at.toEpochMilli()
            elapsedRealtimeNanos = android.os.SystemClock.elapsedRealtimeNanos()
        }

    private fun onMain(block: () -> Unit) {
        instrumentation.runOnMainSync { block() }
    }
}
