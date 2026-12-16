package `in`.samtravels.app

import android.os.Process
import android.provider.Settings
import androidx.room.Room
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import androidx.test.ext.junit.runners.AndroidJUnit4
import java.time.Instant

/**
 * CI prepares an active overlay trip, force-stops both packages, and reboots
 * Android before recovery. The second instrumentation invocation proves that
 * Main/PWA and overlay clients reconstruct the same committed trip from Room,
 * then complete it exactly once.
 */
@RunWith(AndroidJUnit4::class)
class DriverWorkflowProcessRestartTest {
    private val databaseName = "driver-workflow-process-restart.db"
    private val markerId = "driver-process-restart-marker"

    @Test fun preparePendingWorkflowForProcessRestart() {
        val app = InstrumentationRegistry.getInstrumentation().targetContext.applicationContext
        app.deleteDatabase(databaseName)
        val db = Room.databaseBuilder(app, LocalDatabase::class.java, databaseName)
            .addMigrations(LocalDatabase.MIGRATION_1_2, LocalDatabase.MIGRATION_2_3)
            .allowMainThreadQueries().build()
        val created = Instant.now().minusSeconds(120).toString()
        fun putRecord(id: String, data: JSONObject) {
            val envelope = JSONObject().put("id", id).put("schemaVersion", 1).put("createdAt", created)
                .put("updatedAt", created).put("source", "android").put("revision", 1).put("data", data)
            db.records().put(StoredRecord(id, envelope.toString(), 1, created))
        }
        try {
            putRecord("work:selected-driver", JSONObject().put("schemaVersion", 1).put("driverId", "restart-driver"))
            putRecord("identity:driver-person-link:restart-driver", JSONObject().put("schemaVersion", 1)
                .put("driverId", "restart-driver").put("personId", "restart-person"))
            putRecord("identity:person:restart-person", JSONObject().put("schemaVersion", 1)
                .put("personId", "restart-person").put("displayName", "Restart Driver")
                .put("roles", JSONArray().put("driver")).put("status", "active"))
            putRecord("feature:driver-records:driver:restart-driver", JSONObject().put("schemaVersion", 1)
                .put("driverId", "restart-driver").put("name", "Restart Driver").put("lifecycleState", "active"))
            putRecord("feature:driver-records:assignment:restart-driver", JSONObject().put("schemaVersion", 1)
                .put("driverId", "restart-driver").put("assignments", JSONArray().put(JSONObject()
                    .put("assignmentId", "restart-assignment").put("vehicleId", "feature:vehicle:MH01JK7890")
                    .put("assignedAt", created))))
            putRecord("feature:vehicle:MH01JK7890", JSONObject().put("schemaVersion", 1)
                .put("registrationNumber", "MH01JK7890").put("make", "Make").put("model", "Model")
                .put("vehicleType", "Sedan").put("fuelType", "Petrol").put("yearOfManufacture", 2024)
                .put("ownership", "Owned").put("lifecycleState", "active"))

            val shiftAt = Instant.now().minusSeconds(3).toString()
            val shift = JSONObject().put("schemaVersion", 1).put("workflowVersion", 2)
                .put("commandId", "restart-active-shift").put("eventId", "restart-active-shift")
                .put("eventType", "shift_start").put("originSurface", "pwa")
                .put("transitionAt", shiftAt).put("expectedPriorState", "idle")
                .put("expectedRevision", 0).put("idempotencyKey", "restart-active-shift")
                .put("odometer", JSONObject().put("schemaVersion", 1).put("readingKm", 12000))
                .put("driverContext", JSONObject().put("schemaVersion", 1)
                    .put("driverId", "restart-driver").put("assignmentId", "restart-assignment")
                    .put("vehicleId", "feature:vehicle:MH01JK7890"))
            DriverWorkflowStore.queue(db, shift)
            DriverWorkflowStore.complete(db, "restart-active-shift", gpsFor(shiftAt, "restart-process-test"))

            // The overlay owns trip operations. Commit an active trip before the
            // OS reboot so the restart assertion covers a real in-progress trip.
            val overlayBeforeRestart = DriverWorkflowEngine(db)
            val tripCreated = overlayBeforeRestart.queueOverlayTripTransition("trip_create")
            complete(overlayBeforeRestart, tripCreated, "restart-trip-create")
            val rideStarted = overlayBeforeRestart.queueOverlayTripTransition("start_ride")
            val activeTrip = complete(overlayBeforeRestart, rideStarted, "restart-start-ride")
            assertEquals("trip_active", activeTrip.getString("state"))
            assertTrue("Created trip must have a durable ID", activeTrip.optString("activeTripId").isNotBlank())

            val events = DriverWorkflowStore.listEvents(db)
            val outbox = db.records().list().filter { it.id.startsWith("driver-outbox:") }
                .associate { it.id to it.json }
            val obligations = db.records().list()
                .filter { it.id.startsWith("work:trip-financial-obligation:") }
                .associate { it.id to it.json }
            assertTrue("An active trip must not yet have a completion obligation", obligations.isEmpty())
            putRecord(markerId, JSONObject()
                .put("preparedPid", Process.myPid())
                .put("preparedBootCount", Settings.Global.getInt(app.contentResolver, Settings.Global.BOOT_COUNT, -1))
                .put("preparedSnapshot", DriverWorkflowStore.snapshot(db).toString())
                .put("preparedEvents", JSONArray(events.map { it.toString() }))
                .put("preparedOutbox", JSONObject(outbox))
                .put("preparedObligations", JSONObject(obligations))
                .put("tripId", activeTrip.getString("activeTripId"))
                .put("databasePath", app.getDatabasePath(databaseName).absolutePath))
        } finally {
            db.close()
        }
        assertTrue("Durable Room database must exist before process restart",
            app.getDatabasePath(databaseName).exists())
    }

    @Test fun recoverPendingWorkflowAfterProcessRestart() {
        val app = InstrumentationRegistry.getInstrumentation().targetContext.applicationContext
        val databaseFile = app.getDatabasePath(databaseName)
        assertTrue("Room database file must survive the force-stop and OS reboot", databaseFile.exists())
        val db = Room.databaseBuilder(app, LocalDatabase::class.java, databaseName)
            .addMigrations(LocalDatabase.MIGRATION_1_2, LocalDatabase.MIGRATION_2_3)
            .allowMainThreadQueries().build()
        try {
            val markerRow = db.records().get(markerId)
            assertNotNull("Room restart marker must survive", markerRow)
            val marker = JSONObject(markerRow!!.json).getJSONObject("data")
            val preparedBootCount = marker.getInt("preparedBootCount")
            val currentBootCount = Settings.Global.getInt(app.contentResolver, Settings.Global.BOOT_COUNT, -1)
            assertTrue("Emulator must expose a readable Android boot counter", preparedBootCount >= 0 && currentBootCount >= 0)
            assertTrue("Android OS boot counter must advance between prepare and recovery",
                currentBootCount > preparedBootCount)
            assertNotEquals("Instrumentation process must be new after restart",
                marker.getInt("preparedPid"), Process.myPid())
            assertEquals("Same Room database path must be reopened",
                marker.getString("databasePath"), databaseFile.absolutePath)

            val beforeRecovery = DriverWorkflowStore.snapshot(db)
            assertEquals(marker.getString("preparedSnapshot"), beforeRecovery.toString())
            assertEquals("trip_active", beforeRecovery.getString("state"))
            assertEquals(marker.getString("tripId"), beforeRecovery.getString("activeTripId"))
            assertEquals(emptyList<String>(), NativeStartupRecovery.ensure(db))

            // Main/PWA and overlay are reconstructed as independent engine clients
            // over the same authoritative Room state after the OS restart.
            val mainClient = DriverWorkflowEngine(db)
            assertEquals(marker.getString("preparedSnapshot"), mainClient.snapshot().toString())
            val overlayClient = DriverWorkflowEngine(db)
            assertEquals(mainClient.snapshot().toString(), overlayClient.snapshot().toString())
            assertEquals(marker.getJSONArray("preparedEvents").toString(),
                JSONArray(DriverWorkflowStore.listEvents(db).map { it.toString() }).toString())
            assertEquals(marker.getJSONObject("preparedOutbox").toString(),
                JSONObject(db.records().list().filter { it.id.startsWith("driver-outbox:") }
                    .associate { it.id to it.json }).toString())
            assertEquals(marker.getJSONObject("preparedObligations").toString(),
                JSONObject(db.records().list().filter { it.id.startsWith("work:trip-financial-obligation:") }
                    .associate { it.id to it.json }).toString())

            // Continue the same trip after restart and prove completion/replay
            // creates one financial obligation, one event, and one outbox row.
            val endIntent = overlayClient.queueOverlayTripTransition("end_ride")
            val endCommand = endIntent.getJSONObject("command")
            val gps = gpsFor(endCommand.getString("transitionAt"), "android-process-restart-test")
            val completed = overlayClient.complete(endCommand.getString("eventId"), gps)
            assertEquals("shift_active", completed.getString("state"))
            assertEquals("", completed.optString("activeTripId"))
            val obligationId = "work:trip-financial-obligation:${marker.getString("tripId")}"
            val obligation = db.records().get(obligationId)?.json
            assertNotNull("Restarted trip completion must create its durable financial obligation", obligation)
            val eventsAfterCompletion = DriverWorkflowStore.listEvents(db).map { it.toString() }
            val outboxAfterCompletion = db.records().list().filter { it.id.startsWith("driver-outbox:") }
                .associate { it.id to it.json }
            assertEquals(4, eventsAfterCompletion.size)
            assertEquals(4, outboxAfterCompletion.size)

            val replayed = DriverWorkflowEngine(db).complete(endCommand.getString("eventId"), gps)
            assertEquals(completed.toString(), replayed.toString())
            assertEquals("Replay must not duplicate committed events",
                eventsAfterCompletion, DriverWorkflowStore.listEvents(db).map { it.toString() })
            assertEquals("Replay must not duplicate outbox writes", outboxAfterCompletion,
                db.records().list().filter { it.id.startsWith("driver-outbox:") }.associate { it.id to it.json })
            assertEquals("Replay must not duplicate financial obligations", obligation,
                db.records().get(obligationId)?.json)
            assertEquals(completed.toString(), mainClient.snapshot().toString())
        } finally {
            db.close()
            app.deleteDatabase(databaseName)
        }
    }

    private fun complete(engine: DriverWorkflowEngine, intent: JSONObject, provider: String): JSONObject {
        val command = intent.getJSONObject("command")
        return engine.complete(command.getString("eventId"),
            gpsFor(command.getString("transitionAt"), provider))
    }

    private fun gpsFor(transitionAt: String, provider: String) = JSONObject()
        .put("latitude", 19.076).put("longitude", 72.8777)
        .put("horizontalAccuracyM", 8.0).put("fixAt", transitionAt)
        .put("provider", provider)
}
