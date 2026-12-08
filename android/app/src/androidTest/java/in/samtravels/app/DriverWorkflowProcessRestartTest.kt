package `in`.samtravels.app

import android.content.Context
import android.os.Process
import android.provider.Settings
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Assert.assertNotNull
import org.junit.Test
import org.junit.runner.RunWith

/**
 * CI runs these methods in separate instrumentation invocations, force-stops both
 * app/test packages, and reboots the Android OS between preparation and recovery.
 * The persisted Android boot counter proves that recovery follows a full OS reboot,
 * not merely process death or closing/reopening Room in one process.
 */
@RunWith(AndroidJUnit4::class)
class DriverWorkflowProcessRestartTest {
    private val databaseName = "driver-workflow-process-restart.db"

    @Test fun preparePendingWorkflowForProcessRestart() {
        val app = InstrumentationRegistry.getInstrumentation().targetContext.applicationContext
        app.deleteDatabase(databaseName)
        val db = Room.databaseBuilder(app, LocalDatabase::class.java, databaseName)
            .addMigrations(LocalDatabase.MIGRATION_1_2, LocalDatabase.MIGRATION_2_3)
            .allowMainThreadQueries().build()
        val created = java.time.Instant.now().minusSeconds(120).toString()
        fun putRecord(id: String, data: JSONObject) {
            val envelope = JSONObject().put("id", id).put("schemaVersion", 1).put("createdAt", created)
                .put("updatedAt", created).put("source", "android").put("revision", 1).put("data", data)
            db.records().put(StoredRecord(id, envelope.toString(), 1, created))
        }
        fun command(id: String, event: String, state: String, revision: Int, at: String) = JSONObject()
            .put("schemaVersion", 1).put("workflowVersion", 2).put("commandId", id).put("eventId", id)
            .put("eventType", event).put("originSurface", "native_overlay").put("transitionAt", at)
            .put("expectedPriorState", state).put("expectedRevision", revision).put("idempotencyKey", id).apply {
                if (event == "shift_start") {
                    put("odometer", JSONObject().put("schemaVersion", 1).put("readingKm", 12000))
                    put("driverContext", JSONObject().put("schemaVersion", 1)
                        .put("driverId", "restart-driver")
                        .put("assignmentId", "restart-assignment")
                        .put("vehicleId", "feature:vehicle:MH01JK7890"))
                }
            }
        try {
            putRecord("work:selected-driver", JSONObject().put("schemaVersion", 1).put("driverId", "restart-driver"))
            putRecord("identity:driver-person-link:restart-driver", JSONObject().put("schemaVersion", 1).put("driverId", "restart-driver").put("personId", "restart-person"))
            putRecord("identity:person:restart-person", JSONObject().put("schemaVersion", 1).put("personId", "restart-person")
                .put("displayName", "Restart Driver").put("roles", JSONArray().put("driver")).put("status", "active"))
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

            val shiftAt = java.time.Instant.now().minusSeconds(3).toString()
            DriverWorkflowStore.queue(db, command("restart-active-shift", "shift_start", "idle", 0, shiftAt))
            DriverWorkflowStore.complete(db, "restart-active-shift", JSONObject().put("latitude", 19.076)
                .put("longitude", 72.8777).put("horizontalAccuracyM", 8.0).put("fixAt", shiftAt).put("provider", "android-test"))
            val pendingAt = java.time.Instant.now().toString()
            DriverWorkflowStore.queue(db, command("restart-pending-trip", "trip_create", "shift_active", 1, pendingAt))
            assertEquals("shift_active", DriverWorkflowStore.snapshot(db).getString("state"))
            assertEquals("pending_location", JSONObject(db.records().get("driver-intent:restart-pending-trip")!!.json)
                .getString("status"))
            putRecord("driver-process-restart-marker", JSONObject()
                .put("preparedPid", Process.myPid())
                .put("preparedBootCount", Settings.Global.getInt(app.contentResolver, Settings.Global.BOOT_COUNT, -1))
                .put("preparedPendingAt", pendingAt)
                .put("preparedAppPackage", app.packageName)
                .put("preparedDbPath", app.getDatabasePath(databaseName).absolutePath))
        } finally {
            db.close()
        }
        val databaseFile = app.getDatabasePath(databaseName)
        assertEquals(true, databaseFile.exists())
    }

    @Test fun recoverPendingWorkflowAfterProcessRestart() {
        val app = InstrumentationRegistry.getInstrumentation().targetContext.applicationContext
        val databaseFile = app.getDatabasePath(databaseName)
        assertEquals("Room database file must survive the force-stop boundary", true, databaseFile.exists())
        val db = Room.databaseBuilder(app, LocalDatabase::class.java, databaseName)
            .addMigrations(LocalDatabase.MIGRATION_1_2, LocalDatabase.MIGRATION_2_3)
            .allowMainThreadQueries().build()
        try {
            val markerRow = db.records().get("driver-process-restart-marker")
            assertNotNull("Room restart marker must survive the force-stop boundary", markerRow)
            val marker = JSONObject(markerRow!!.json).getJSONObject("data")
            val preparedBootCount = marker.getInt("preparedBootCount")
            val currentBootCount = Settings.Global.getInt(app.contentResolver, Settings.Global.BOOT_COUNT, -1)
            assertTrue("Emulator must expose a readable Android boot counter", preparedBootCount >= 0 && currentBootCount >= 0)
            assertTrue(
                "Android OS boot counter must advance between prepare and recovery phases",
                currentBootCount > preparedBootCount,
            )
            assertNotEquals("CI must restart the instrumentation process between phases",
                marker.getInt("preparedPid"), Process.myPid())
            assertEquals("Instrumentation must reopen the same target application package",
                marker.getString("preparedAppPackage"), app.packageName)
            assertEquals("Instrumentation must reopen the same Room database path",
                marker.getString("preparedDbPath"), databaseFile.absolutePath)
            val persistedStateRow = db.records().get("driver-state")
            assertNotNull("Persisted driver-state row must exist before startup recovery", persistedStateRow)
            val persistedState = JSONObject(persistedStateRow!!.json).getJSONObject("value").getString("state")
            assertEquals("Persisted Room state before startup recovery", "shift_active", persistedState)
            val persistedIntent = db.records().get("driver-intent:restart-pending-trip")
            assertNotNull("Pending intent row must exist before startup recovery", persistedIntent)
            assertEquals("shift_active", DriverWorkflowStore.snapshot(db).getString("state"))
            assertEquals(emptyList<String>(), NativeStartupRecovery.ensure(db))
            assertEquals("Startup recovery must not alter a valid persisted active shift", "shift_active", DriverWorkflowStore.snapshot(db).getString("state"))
            val pending = DriverWorkflowStore.listPending(db)
                .singleOrNull { it.getJSONObject("command").getString("eventId") == "restart-pending-trip" }
            assertNotNull("Pending transition must survive actual process death", pending)
            assertEquals("pending_location", pending!!.getString("status"))
            val recovered = DriverWorkflowStore.reactivate(db, "restart-pending-trip")
            assertEquals("pending_location", recovered.getString("status"))

            // The restart is deliberately beyond the original evidence window.
            // Recovery must commit the saved action without inventing a historical fix.
            val transitionAt = java.time.Instant.parse(marker.getString("preparedPendingAt"))
            val expiredAt = transitionAt.plusSeconds(31)
            val completed = DriverWorkflowStore.complete(
                db, "restart-pending-trip", null, expiredAt,
            )
            assertEquals("going_to_pickup", completed.getString("state"))
            assertEquals(2, completed.getInt("revision"))
            assertEquals(2, DriverWorkflowStore.listEvents(db).size)
            assertEquals(2, db.records().list().count { it.id.startsWith("driver-outbox:") })
            assertEquals("recorded", JSONObject(
                db.records().get("driver-intent:restart-pending-trip")!!.json,
            ).getString("status"))
            assertEquals("pending", DriverWorkflowStore.getGpsEvidence(db, "restart-pending-trip")!!
                .getString("status"))

            // The evidence worker observes expiry independently; the committed
            // action and its outbox are not rolled back or replayed.
            LocationEvidenceStore.fail(
                db, "driver_event", "restart-pending-trip", "gps_recovery_window_expired", expiredAt,
            )
            assertEquals("failed", DriverWorkflowStore.getGpsEvidence(db, "restart-pending-trip")!!
                .getString("status"))
            assertEquals("gps_recovery_window_expired",
                DriverWorkflowStore.getGpsEvidence(db, "restart-pending-trip")!!.getString("reason"))
            assertFalse(JSONObject(DriverWorkflowStore.listEvents(db).last().toString()).has("gps"))

            // Replaying completion for the same command must return the committed
            // projection and must not append another event or outbox entry.
            val replayed = DriverWorkflowStore.complete(
                db, "restart-pending-trip", null, expiredAt.plusSeconds(1),
            )
            assertEquals(2, replayed.getInt("revision"))
            assertEquals(2, DriverWorkflowStore.listEvents(db).size)
            assertEquals(2, db.records().list().count { it.id.startsWith("driver-outbox:") })
            assertEquals("recorded", DriverWorkflowStore.getIntent(db, "restart-pending-trip")!!
                .getString("status"))
        } finally {
            db.close()
            app.deleteDatabase(databaseName)
        }
    }
}
