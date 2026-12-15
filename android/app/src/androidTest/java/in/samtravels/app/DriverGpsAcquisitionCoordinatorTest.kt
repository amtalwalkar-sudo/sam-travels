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
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import java.time.Instant
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicReference

/**
 * Exercises the shared GPS acquisition lifecycle directly, independently of either UI host.
 * Every coordinator entry, callback, and cleanup is driven on Android's main looper.
 */
@RunWith(AndroidJUnit4::class)
class DriverGpsAcquisitionCoordinatorTest {
    private class FakeLocationSource : DriverLocationSource {
        val listeners = mutableListOf<LocationListener>()
        val active = linkedSetOf<LocationListener>()
        var provider: String? = "gps"
        var throwAfterRegister = false
        var requestCount = 0
        var removalCount = 0

        override fun bestProvider(): String? = provider

        override fun requestLocationUpdates(provider: String, listener: LocationListener, looper: Looper) {
            assertSame(Looper.getMainLooper(), looper)
            requestCount += 1
            listeners += listener
            active += listener
            if (throwAfterRegister) error("injected_request_setup_failure")
        }

        override fun removeUpdates(listener: LocationListener) {
            removalCount += 1
            active -= listener
        }

        fun deliver(index: Int, location: Location) {
            (listeners.getOrNull(index) ?: error("requested_listener_missing")).onLocationChanged(location)
        }
    }

    private lateinit var db: LocalDatabase
    private lateinit var source: FakeLocationSource
    private lateinit var coordinator: DriverGpsAcquisitionCoordinator
    private lateinit var wakeLocks: MutableList<PowerManager.WakeLock>
    private val instrumentation get() = InstrumentationRegistry.getInstrumentation()
    private val context get() = ApplicationProvider.getApplicationContext<Context>()

    @Before fun setUp() {
        db = Room.inMemoryDatabaseBuilder(context, LocalDatabase::class.java)
            .allowMainThreadQueries()
            .build()
        source = FakeLocationSource()
        wakeLocks = mutableListOf()
        val power = context.getSystemService(Context.POWER_SERVICE) as PowerManager
        coordinator = DriverGpsAcquisitionCoordinator(
            DriverWorkflowEngine(db),
            source,
            Handler(Looper.getMainLooper()),
        ) { timeoutMs ->
            power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "SamTravels:CoordinatorAcceptance").apply {
                setReferenceCounted(false)
                wakeLocks += this
            }
        }
    }

    @After fun tearDown() {
        onMain { coordinator.releaseAll() }
        assertTrue("All coordinator wake locks must be released", wakeLocks.none { it.isHeld })
        db.close()
    }

    @Test fun invalidFixDoesNotFinishRequestAndLaterValidFixDoes() {
        val transitionAt = Instant.now()
        val completed = CountDownLatch(1)
        val successCount = AtomicInteger()
        val failure = AtomicReference<String?>()
        onMain {
            assertNotNull(coordinator.acquire(
                "invalid-then-valid",
                transitionAt.toString(),
                { successCount.incrementAndGet(); completed.countDown() },
                { failure.set(it); completed.countDown() },
            ))
        }

        onMain { source.deliver(0, location(transitionAt, accuracyM = 82f)) }
        assertEquals("An inaccurate candidate must not complete the request", 0, successCount.get())
        assertEquals("An inaccurate candidate must leave the listener active", 1, source.active.size)

        onMain { source.deliver(0, location(transitionAt.plusSeconds(2), accuracyM = 12f)) }
        assertTrue("A later reliable candidate must complete the request", completed.await(5, TimeUnit.SECONDS))
        assertEquals(1, successCount.get())
        assertNull(failure.get())
        assertEquals(0, source.active.size)
        assertEquals(1, source.removalCount)
        assertTrue(wakeLocks.none { it.isHeld })
    }

    @Test fun duplicateRequestIdSharesOneAcquisitionAndOneCompletion() {
        val transitionAt = Instant.now()
        val completed = CountDownLatch(1)
        val successCount = AtomicInteger()
        val first = AtomicReference<DriverGpsAcquisitionCoordinator.Request?>()
        val duplicate = AtomicReference<DriverGpsAcquisitionCoordinator.Request?>()
        onMain {
            first.set(coordinator.acquire(
                "same-event",
                transitionAt.toString(),
                { successCount.incrementAndGet(); completed.countDown() },
                { error("unexpected_location_failure:$it") },
            ))
            duplicate.set(coordinator.acquire(
                "same-event",
                transitionAt.toString(),
                { error("duplicate_callback_must_not_replace_original") },
                { error("duplicate_failure_must_not_replace_original:$it") },
            ))
        }
        assertNotNull(first.get())
        assertSame("Duplicate IDs must return the existing request", first.get(), duplicate.get())
        assertEquals(1, source.requestCount)
        assertEquals(1, source.active.size)

        onMain { source.deliver(0, location(transitionAt, accuracyM = 10f)) }
        assertTrue(completed.await(5, TimeUnit.SECONDS))
        assertEquals(1, successCount.get())
        assertEquals(1, source.removalCount)
        assertTrue(source.active.isEmpty())
        assertTrue(wakeLocks.none { it.isHeld })
    }

    @Test fun concurrentRequestsRemainIndependentAndReleaseAllCleansEachOne() {
        val transitionAt = Instant.now()
        onMain {
            assertNotNull(coordinator.acquire("event-a", transitionAt.toString(), {}, { error(it) }))
            assertNotNull(coordinator.acquire("event-b", transitionAt.toString(), {}, { error(it) }))
        }
        assertEquals(2, source.requestCount)
        assertEquals(2, source.active.size)

        onMain { coordinator.release("event-a") }
        assertEquals("Releasing one event must not cancel another", 1, source.active.size)
        assertEquals(1, source.removalCount)
        assertFalse("Released event A must release its own wake lock", wakeLocks[0].isHeld)
        assertTrue("Independent event B must retain its wake lock", wakeLocks[1].isHeld)

        onMain { coordinator.releaseAll() }
        assertTrue(source.active.isEmpty())
        assertEquals(2, source.removalCount)
        assertTrue(wakeLocks.none { it.isHeld })
    }

    @Test fun partialListenerRegistrationFailureUnregistersAndReleasesWakeLock() {
        val failure = AtomicReference<String?>()
        source.throwAfterRegister = true
        val result = AtomicReference<DriverGpsAcquisitionCoordinator.Request?>()
        onMain {
            result.set(coordinator.acquire(
                "partial-registration",
                Instant.now().toString(),
                { error("partial_setup_must_not_succeed") },
                { failure.set(it) },
            ))
        }

        assertNull("Failed acquisition must not remain registered", result.get())
        assertEquals("location_unavailable", failure.get())
        assertEquals(1, source.requestCount)
        assertEquals(1, source.removalCount)
        assertTrue("Partially registered listener must be removed", source.active.isEmpty())
        assertTrue("Wake lock acquired before setup failure must be released", wakeLocks.none { it.isHeld })
    }

    @Test fun timeoutUsesOriginalEventWindowAndCleansListenerAndWakeLock() {
        // Starting 28 seconds into the original 30-second evidence window leaves
        // a short, real Handler deadline without changing production timeout logic.
        val transitionAt = Instant.now().minusSeconds(28)
        val failed = CountDownLatch(1)
        val failure = AtomicReference<String?>()
        onMain {
            assertNotNull(coordinator.acquire(
                "deadline-event",
                transitionAt.toString(),
                { error("expired_request_must_not_succeed") },
                { failure.set(it); failed.countDown() },
            ))
        }

        assertTrue("Coordinator must fail when the original evidence window expires",
            failed.await(5, TimeUnit.SECONDS))
        assertEquals("location_timeout", failure.get())
        assertTrue(source.active.isEmpty())
        assertEquals(1, source.removalCount)
        assertTrue("Timeout must release the wake lock", wakeLocks.none { it.isHeld })
    }

    @Test fun hostTeardownDuringAcquisitionMakesLateFixInertAndReleasesResources() {
        val transitionAt = Instant.now()
        val callbacks = AtomicInteger()
        onMain {
            assertNotNull(coordinator.acquire(
                "host-destroyed",
                transitionAt.toString(),
                { callbacks.incrementAndGet() },
                { callbacks.incrementAndGet() },
            ))
            assertEquals(1, source.active.size)
            coordinator.releaseAll()
        }

        assertTrue("Host teardown must unregister every listener", source.active.isEmpty())
        assertEquals(1, source.removalCount)
        assertTrue("Host teardown must release every wake lock", wakeLocks.none { it.isHeld })

        // A provider callback already queued when the host is destroyed must be harmless.
        onMain { source.deliver(0, location(transitionAt, accuracyM = 8f)) }
        assertEquals("Destroyed-host callbacks must not reach the former UI host", 0, callbacks.get())
        assertTrue(source.active.isEmpty())
        assertTrue(wakeLocks.none { it.isHeld })
    }

    @Test fun hostTeardownReleasesEveryConcurrentRequestAndIgnoresLateFixes() {
        val transitionAt = Instant.now()
        val callbacks = AtomicInteger()
        onMain {
            assertNotNull(coordinator.acquire(
                "plugin-destroyed-a",
                transitionAt.toString(),
                { callbacks.incrementAndGet() },
                { callbacks.incrementAndGet() },
            ))
            assertNotNull(coordinator.acquire(
                "plugin-destroyed-b",
                transitionAt.toString(),
                { callbacks.incrementAndGet() },
                { callbacks.incrementAndGet() },
            ))
            assertEquals(2, source.active.size)

            // Mirrors the plugin's synchronous handleOnDestroy cleanup.
            coordinator.releaseAll()
            coordinator.releaseAll()
            source.deliver(0, location(transitionAt, accuracyM = 8f))
            source.deliver(1, location(transitionAt, accuracyM = 8f))
        }

        assertEquals("Every active plugin request must be unregistered", 2, source.removalCount)
        assertTrue(source.active.isEmpty())
        assertEquals("Late provider callbacks must not reach a destroyed plugin", 0, callbacks.get())
        assertTrue("Every plugin request wake lock must be released", wakeLocks.none { it.isHeld })
    }

    @Test fun repeatedHostLifecycleCanReacquireSameEventWithoutLeakingResources() {
        val transitionAt = Instant.now()
        val successCount = AtomicInteger()
        repeat(3) { cycle ->
            onMain {
                assertNotNull(coordinator.acquire(
                    "restartable-event",
                    transitionAt.toString(),
                    { successCount.incrementAndGet() },
                    { error("unexpected_failure_cycle_$cycle:$it") },
                ))
            }
            assertEquals(1, source.active.size)
            onMain { coordinator.releaseAll() }
            assertTrue("Each host stop must remove its listener", source.active.isEmpty())
            assertEquals(cycle + 1, source.removalCount)
            assertTrue("Each host stop must release its wake lock", wakeLocks.none { it.isHeld })
        }

        // A fresh host can recover the same durable event ID after prior teardown.
        onMain {
            assertNotNull(coordinator.acquire(
                "restartable-event",
                transitionAt.toString(),
                { successCount.incrementAndGet() },
                { error("unexpected_recovery_failure:$it") },
            ))
            source.deliver(3, location(transitionAt, accuracyM = 9f))
        }
        assertEquals(1, successCount.get())
        assertTrue(source.active.isEmpty())
        assertEquals(4, source.removalCount)
        assertTrue(wakeLocks.none { it.isHeld })
    }

    @Test fun missingProviderFailsWithoutCreatingListenerOrWakeLock() {
        val failure = AtomicReference<String?>()
        val result = AtomicReference<DriverGpsAcquisitionCoordinator.Request?>()
        source.provider = null
        onMain {
            result.set(coordinator.acquire(
                "no-provider",
                Instant.now().toString(),
                { error("missing_provider_must_not_succeed") },
                { failure.set(it) },
            ))
        }
        assertNull(result.get())
        assertEquals("location_unavailable", failure.get())
        assertEquals(0, source.requestCount)
        assertEquals(0, source.removalCount)
        assertTrue(wakeLocks.isEmpty())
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
