package `in`.samtravels.app

import android.content.Context
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import java.time.Instant

/** Cross-client acceptance for a durable overlay trip lifecycle and financial idempotency. */
@RunWith(AndroidJUnit4::class)
class DriverWorkflowEngineTripLifecycleTest {
    private lateinit var db: LocalDatabase
    private lateinit var mainClient: DriverWorkflowEngine
    private lateinit var overlayClient: DriverWorkflowEngine
    private val context get() = ApplicationProvider.getApplicationContext<Context>()

    @Before fun setUp() {
        db = Room.inMemoryDatabaseBuilder(context, LocalDatabase::class.java)
            .allowMainThreadQueries()
            .build()
        seedOperatingContext()
        mainClient = DriverWorkflowEngine(db)
        overlayClient = DriverWorkflowEngine(db)
    }

    @After fun tearDown() {
        db.close()
    }

    @Test fun tripLifecycleSurvivesClientReconstructionAndCompletionReplayIsIdempotent() {
        val shiftAt = Instant.now().minusSeconds(4).toString()
        val shiftCommand = JSONObject()
            .put("schemaVersion", 1).put("workflowVersion", 2)
            .put("commandId", "trip-lifecycle-shift").put("eventId", "trip-lifecycle-shift")
            .put("eventType", "shift_start").put("originSurface", "pwa")
            .put("transitionAt", shiftAt).put("expectedPriorState", "idle")
            .put("expectedRevision", 0).put("idempotencyKey", "trip-lifecycle-shift")
            .put("odometer", JSONObject().put("schemaVersion", 1).put("readingKm", 52000))
        val queuedShift = mainClient.queueCommand(shiftCommand)
        complete(mainClient, queuedShift)
        assertEquals("shift_active", mainClient.snapshot().getString("state"))

        // The overlay creates and commits each trip command through the shared engine.
        val tripCreated = overlayClient.queueOverlayTripTransition("trip_create")
        val afterCreate = complete(overlayClient, tripCreated)
        assertEquals("going_to_pickup", afterCreate.getString("state"))
        val tripId = afterCreate.getString("activeTripId")
        assertNotNull(afterCreate.optJSONObject("tripContext"))

        // Destroy/recreate both application clients. They own no state independent of Room.
        mainClient = DriverWorkflowEngine(db)
        assertEquals("Main/PWA client must reconstruct the overlay's committed trip",
            afterCreate.toString(), mainClient.snapshot().toString())
        overlayClient = DriverWorkflowEngine(db)
        assertEquals("A restarted overlay client must reconstruct the same trip",
            afterCreate.toString(), overlayClient.snapshot().toString())

        val rideStarted = overlayClient.queueOverlayTripTransition("start_ride")
        val afterStart = complete(overlayClient, rideStarted)
        assertEquals("trip_active", afterStart.getString("state"))
        assertEquals(tripId, afterStart.getString("activeTripId"))

        val rideEnded = overlayClient.queueOverlayTripTransition("end_ride")
        val endCommand = rideEnded.getJSONObject("command")
        val endGps = gpsFor(endCommand.getString("transitionAt"))
        val afterEnd = overlayClient.complete(endCommand.getString("eventId"), endGps)
        assertEquals("shift_active", afterEnd.getString("state"))
        assertEquals("", afterEnd.optString("activeTripId"))

        val obligationId = "work:trip-financial-obligation:$tripId"
        val obligationBeforeReplay = db.records().get(obligationId)?.json
        assertNotNull("Trip completion must create its durable financial obligation", obligationBeforeReplay)
        val eventsBeforeReplay = DriverWorkflowStore.listEvents(db).map { it.toString() }
        val outboxBeforeReplay = db.records().list()
            .filter { it.id.startsWith("driver-outbox:") }.associate { it.id to it.json }

        // A fresh Main/PWA engine may replay the same acknowledgement after host recreation.
        mainClient = DriverWorkflowEngine(db)
        val replayed = mainClient.complete(endCommand.getString("eventId"), endGps)
        assertEquals(afterEnd.toString(), replayed.toString())
        assertEquals("Replay must not duplicate committed events",
            eventsBeforeReplay, DriverWorkflowStore.listEvents(db).map { it.toString() })
        assertEquals("Replay must not duplicate outbox writes", outboxBeforeReplay,
            db.records().list().filter { it.id.startsWith("driver-outbox:") }.associate { it.id to it.json })
        assertEquals("Replay must not duplicate financial obligations", obligationBeforeReplay,
            db.records().get(obligationId)?.json)
        assertEquals("Exactly one event per committed transition", 4, DriverWorkflowStore.listEvents(db).size)
        assertEquals("Exactly one outbox row per committed transition", 4,
            db.records().list().count { it.id.startsWith("driver-outbox:") })
        assertEquals(afterEnd.toString(), DriverWorkflowEngine(db).snapshot().toString())
    }

    private fun complete(engine: DriverWorkflowEngine, intent: JSONObject): JSONObject {
        val command = intent.getJSONObject("command")
        return engine.complete(command.getString("eventId"), gpsFor(command.getString("transitionAt")))
    }

    private fun gpsFor(transitionAt: String) = JSONObject()
        .put("latitude", 19.076).put("longitude", 72.8777)
        .put("horizontalAccuracyM", 8.0).put("fixAt", transitionAt)
        .put("provider", "trip-lifecycle-acceptance")

    private fun seedOperatingContext() {
        val now = Instant.now().minusSeconds(60).toString()
        fun putRecord(id: String, data: JSONObject) {
            val envelope = JSONObject().put("id", id).put("schemaVersion", 1)
                .put("createdAt", now).put("updatedAt", now).put("source", "android")
                .put("revision", 1).put("data", data)
            db.records().put(StoredRecord(id, envelope.toString(), 1, now))
        }
        putRecord("work:selected-driver", JSONObject()
            .put("schemaVersion", 1).put("driverId", "trip-lifecycle-driver"))
        putRecord("feature:driver-records:driver:trip-lifecycle-driver", JSONObject()
            .put("schemaVersion", 1).put("driverId", "trip-lifecycle-driver")
            .put("name", "Trip Lifecycle Driver").put("lifecycleState", "active"))
        putRecord("feature:driver-records:assignment:trip-lifecycle-driver", JSONObject()
            .put("schemaVersion", 1).put("driverId", "trip-lifecycle-driver")
            .put("assignments", org.json.JSONArray().put(JSONObject()
                .put("assignmentId", "trip-lifecycle-assignment")
                .put("vehicleId", "feature:vehicle:MH01OR4567").put("assignedAt", now))))
        putRecord("feature:vehicle:MH01OR4567", JSONObject()
            .put("schemaVersion", 1).put("registrationNumber", "MH01OR4567")
            .put("make", "Test").put("model", "Sedan").put("vehicleType", "Sedan")
            .put("fuelType", "Petrol").put("yearOfManufacture", 2024)
            .put("ownership", "Owned").put("lifecycleState", "active"))
    }
}
