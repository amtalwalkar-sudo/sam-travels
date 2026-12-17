package `in`.samtravels.app

import android.app.ActivityManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.ParcelFileDescriptor
import android.os.Process
import android.os.SystemClock
import android.provider.Settings
import androidx.room.Room
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

/**
 * The CI reboot phase prepares a pending native-overlay command, force-stops
 * both packages, reboots Android, and invokes the recovery method separately.
 * Recovery starts the real foreground overlay service against the same Room
 * file and verifies the authorized business event commits once while expired
 * GPS evidence becomes a terminal event-scoped sidecar failure.
 */
@RunWith(AndroidJUnit4::class)
class DriverOverlayProcessRestartTest {
    private val databaseName = "sam-travels.db"
    private val markerId = "driver-overlay-process-restart-marker"
    private val commandId = "overlay-reboot-expired-trip-create"

    @Test fun preparePendingNativeOverlayCommandForOsReboot() {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val app = instrumentation.targetContext.applicationContext
        app.stopService(Intent(app, DriverOverlayService::class.java))
        val ui = instrumentation.uiAutomation
        shell(ui, "appops set ${app.packageName} SYSTEM_ALERT_WINDOW allow")
        shell(ui, "pm grant ${app.packageName} android.permission.ACCESS_FINE_LOCATION")
        shell(ui, "pm grant ${app.packageName} android.permission.ACCESS_COARSE_LOCATION")
        shell(ui, "pm grant ${app.packageName} android.permission.ACCESS_BACKGROUND_LOCATION")
        assertTrue("Overlay permission must be granted before the reboot fixture", Settings.canDrawOverlays(app))
        assertEquals(PackageManager.PERMISSION_GRANTED,
            app.checkSelfPermission(android.Manifest.permission.ACCESS_FINE_LOCATION))
        assertEquals(PackageManager.PERMISSION_GRANTED,
            app.checkSelfPermission(android.Manifest.permission.ACCESS_BACKGROUND_LOCATION))

        app.getSharedPreferences("sam_travels_driver_overlay", Context.MODE_PRIVATE).edit()
            .putBoolean("overlay_enabled", false)
            .putBoolean("overlay_activation_pending", false)
            .putBoolean("boot_resume_deferred", false)
            .commit()
        app.deleteDatabase(databaseName)
        val db = Room.databaseBuilder(app, LocalDatabase::class.java, databaseName)
            .addMigrations(LocalDatabase.MIGRATION_1_2, LocalDatabase.MIGRATION_2_3)
            .allowMainThreadQueries().build()
        val created = java.time.Instant.now().minusSeconds(180).toString()
        fun putRecord(id: String, data: JSONObject) {
            val envelope = JSONObject().put("id", id).put("schemaVersion", 1)
                .put("createdAt", created).put("updatedAt", created)
                .put("source", "android").put("revision", 1).put("data", data)
            db.records().put(StoredRecord(id, envelope.toString(), 1, created))
        }
        try {
            putRecord("work:selected-driver", JSONObject().put("schemaVersion", 1)
                .put("driverId", "overlay-reboot-driver"))
            putRecord("identity:driver-person-link:overlay-reboot-driver", JSONObject()
                .put("schemaVersion", 1).put("driverId", "overlay-reboot-driver")
                .put("personId", "overlay-reboot-person"))
            putRecord("identity:person:overlay-reboot-person", JSONObject()
                .put("schemaVersion", 1).put("personId", "overlay-reboot-person")
                .put("displayName", "Overlay Reboot Driver").put("roles", JSONArray().put("driver"))
                .put("status", "active"))
            putRecord("feature:driver-records:driver:overlay-reboot-driver", JSONObject()
                .put("schemaVersion", 1).put("driverId", "overlay-reboot-driver")
                .put("name", "Overlay Reboot Driver").put("lifecycleState", "active"))
            putRecord("feature:driver-records:assignment:overlay-reboot-driver", JSONObject()
                .put("schemaVersion", 1).put("driverId", "overlay-reboot-driver")
                .put("assignments", JSONArray().put(JSONObject()
                    .put("assignmentId", "overlay-reboot-assignment")
                    .put("vehicleId", "feature:vehicle:MH01OR4567").put("assignedAt", created))))
            putRecord("feature:vehicle:MH01OR4567", JSONObject().put("schemaVersion", 1)
                .put("registrationNumber", "MH01OR4567").put("make", "Make").put("model", "Model")
                .put("vehicleType", "Sedan").put("fuelType", "Petrol")
                .put("yearOfManufacture", 2024).put("ownership", "Owned").put("lifecycleState", "active"))

            val shiftAt = java.time.Instant.now().minusSeconds(5).toString()
            val shiftCommand = JSONObject().put("schemaVersion", 1).put("workflowVersion", 2)
                .put("commandId", "overlay-reboot-active-shift").put("eventId", "overlay-reboot-active-shift")
                .put("eventType", "shift_start").put("originSurface", "pwa")
                .put("transitionAt", shiftAt).put("expectedPriorState", "idle")
                .put("expectedRevision", 0).put("idempotencyKey", "overlay-reboot-active-shift")
                .put("odometer", JSONObject().put("schemaVersion", 1).put("readingKm", 52000))
                .put("driverContext", JSONObject().put("schemaVersion", 1)
                    .put("driverId", "overlay-reboot-driver")
                    .put("assignmentId", "overlay-reboot-assignment")
                    .put("vehicleId", "feature:vehicle:MH01OR4567"))
            DriverWorkflowStore.queue(db, shiftCommand)
            DriverWorkflowStore.complete(db, "overlay-reboot-active-shift", JSONObject()
                .put("latitude", 19.076).put("longitude", 72.8777)
                .put("horizontalAccuracyM", 8.0).put("fixAt", shiftAt)
                .put("provider", "android-overlay-os-reboot-test"))

            val expiredAt = java.time.Instant.now().minusSeconds(120).toString()
            val pendingCommand = JSONObject().put("schemaVersion", 1).put("workflowVersion", 2)
                .put("commandId", commandId).put("eventId", commandId)
                .put("eventType", "trip_create").put("originSurface", "native_overlay")
                .put("transitionAt", expiredAt).put("expectedPriorState", "shift_active")
                .put("expectedRevision", DriverWorkflowStore.snapshot(db).getInt("revision"))
                .put("idempotencyKey", commandId)
            DriverWorkflowStore.queue(db, pendingCommand)
            assertEquals("shift_active", DriverWorkflowStore.snapshot(db).getString("state"))
            assertEquals("pending_location", JSONObject(db.records().get("driver-intent:$commandId")!!.json)
                .getString("status"))

            val eventsBefore = DriverWorkflowStore.listEvents(db).map { it.toString() }
            val outboxBefore = db.records().list().filter { it.id.startsWith("driver-outbox:") }
                .associate { it.id to it.json }
            val obligationsBefore = db.records().list()
                .filter { it.id.startsWith("work:trip-financial-obligation:") }
                .associate { it.id to it.json }
            val snapshotBefore = DriverWorkflowStore.snapshot(db).toString()
            putRecord(markerId, JSONObject()
                .put("preparedPid", Process.myPid())
                .put("preparedBootCount", android.provider.Settings.Global.getInt(
                    app.contentResolver, android.provider.Settings.Global.BOOT_COUNT, -1))
                .put("preparedSnapshot", snapshotBefore)
                .put("preparedEvents", JSONArray(eventsBefore))
                .put("preparedOutbox", JSONObject(outboxBefore))
                .put("preparedObligations", JSONObject(obligationsBefore))
                .put("commandId", commandId))
        } finally {
            db.close()
        }
        assertTrue("The authoritative Room database must exist before reboot",
            app.getDatabasePath(databaseName).exists())
    }

    @Test fun nativeOverlayServiceRecoversExpiredIntentAfterOsReboot() {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val app = instrumentation.targetContext.applicationContext
        val databaseFile = app.getDatabasePath(databaseName)
        assertTrue("Room database must survive the Android OS reboot", databaseFile.exists())
        assertTrue("Overlay permission must remain granted after reboot", Settings.canDrawOverlays(app))
        val db = Room.databaseBuilder(app, LocalDatabase::class.java, databaseName)
            .addMigrations(LocalDatabase.MIGRATION_1_2, LocalDatabase.MIGRATION_2_3)
            .allowMainThreadQueries().build()
        try {
            val markerRow = db.records().get(markerId)
            assertNotNull("Native overlay reboot marker must survive", markerRow)
            val marker = JSONObject(markerRow!!.json).getJSONObject("data")
            val preparedBootCount = marker.getInt("preparedBootCount")
            val currentBootCount = android.provider.Settings.Global.getInt(
                app.contentResolver, android.provider.Settings.Global.BOOT_COUNT, -1)
            assertTrue("Android boot counter must advance across the recovery boundary",
                preparedBootCount >= 0 && currentBootCount > preparedBootCount)
            assertNotEquals("Instrumentation process must be new after reboot",
                marker.getInt("preparedPid"), Process.myPid())

            // Re-assert the fixture's explicit location grants after the OS reboot.
            // Some emulator images restore runtime grants asynchronously across a
            // force-stop/reboot boundary; the service must be tested with the same
            // granted background-location precondition as the preparation phase.
            shell(instrumentation.uiAutomation, "pm grant ${app.packageName} android.permission.ACCESS_FINE_LOCATION")
            shell(instrumentation.uiAutomation, "pm grant ${app.packageName} android.permission.ACCESS_COARSE_LOCATION")
            shell(instrumentation.uiAutomation, "pm grant ${app.packageName} android.permission.ACCESS_BACKGROUND_LOCATION")
            assertEquals(PackageManager.PERMISSION_GRANTED,
                app.checkSelfPermission(android.Manifest.permission.ACCESS_FINE_LOCATION))
            assertEquals(PackageManager.PERMISSION_GRANTED,
                app.checkSelfPermission(android.Manifest.permission.ACCESS_BACKGROUND_LOCATION))

            assertEquals(marker.getString("preparedSnapshot"), DriverWorkflowStore.snapshot(db).toString())
            assertEquals("pending_location", JSONObject(db.records().get("driver-intent:$commandId")!!.json)
                .getString("status"))
            assertEquals(marker.getJSONArray("preparedEvents").toString(),
                JSONArray(DriverWorkflowStore.listEvents(db).map { it.toString() }).toString())
            assertEquals("Outbox rows must persist across reboot before app startup",
                marker.getJSONObject("preparedOutbox").toString(),
                JSONObject(db.records().list().filter { it.id.startsWith("driver-outbox:") }
                    .associate { it.id to it.json }).toString())

            // Android 14+ permits a location foreground service only while the app
            // is in an eligible foreground state. The reboot leaves the app force-stopped,
            // so bring the real host activity to the foreground before starting the service.
            val hostActivity = instrumentation.startActivitySync(
                Intent(app, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            )
            assertTrue("Host activity must be foregrounded before location FGS startup",
                waitUntil(5_000) { hostActivity.hasWindowFocus() })
            // MainActivity's WebView may replay the durable shift-start outbox event.
            // Let that independent app-startup work settle before taking the baseline
            // used to prove that the overlay service itself adds no outbox side effects.
            val hostStartupOutboxSettled = waitUntil(15_000) {
                val rows = db.records().list().filter { it.id.startsWith("driver-outbox:") }
                rows.isNotEmpty() && rows.all { JSONObject(it.json).optBoolean("delivered", false) }
            }
            assertTrue("Host app startup must settle the pre-existing outbox replay before service recovery",
                hostStartupOutboxSettled)
            val outboxBeforeService = JSONObject(db.records().list()
                .filter { it.id.startsWith("driver-outbox:") }
                .associate { it.id to it.json })
            instrumentation.runOnMainSync {
                val serviceIntent = Intent(app, DriverOverlayService::class.java)
                if (Build.VERSION.SDK_INT >= 26) app.startForegroundService(serviceIntent)
                else app.startService(serviceIntent)
            }
            val serviceRunning = waitUntil(15_000) {
                (app.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager)
                    .getRunningServices(100).any { it.service.className == DriverOverlayService::class.java.name }
            }
            assertTrue("Actual native overlay foreground service must start after OS reboot; logs=" +
                shell(instrumentation.uiAutomation,
                    "logcat -d -v brief -s DriverOverlayService:I DriverOverlayService:E").takeLast(6000),
                serviceRunning)

            val recovered = waitUntil(15_000) {
                LocationEvidenceStore.getDriverEvent(db, commandId)?.let { evidence ->
                    evidence.optString("status") == "failed" &&
                        evidence.optString("reason") == "gps_recovery_window_expired"
                } == true
            }
            assertTrue("Expired event GPS evidence must become a terminal sidecar failure after service recovery; logs=" +
                shell(instrumentation.uiAutomation,
                    "logcat -d -v brief -s DriverOverlayService:I DriverOverlayService:E").takeLast(6000),
                recovered)

            val intent = JSONObject(db.records().get("driver-intent:$commandId")!!.json)
            assertEquals(commandId, intent.getJSONObject("command").getString("eventId"))
            assertEquals("trip_create", intent.getJSONObject("command").getString("eventType"))
            assertEquals("recorded", intent.getString("status"))
            val evidence = LocationEvidenceStore.getDriverEvent(db, commandId)!!
            assertEquals(commandId, evidence.getString("subjectId"))
            assertEquals(intent.getJSONObject("command").getString("transitionAt"), evidence.getString("transitionAt"))
            assertEquals("failed", evidence.getString("status"))
            assertEquals("gps_recovery_window_expired", evidence.getString("reason"))

            val beforeSnapshot = JSONObject(marker.getString("preparedSnapshot"))
            val afterSnapshot = DriverWorkflowStore.snapshot(db)
            assertEquals("The authorized trip_create must commit once despite expired GPS evidence",
                beforeSnapshot.getInt("revision") + 1, afterSnapshot.getInt("revision"))
            assertEquals("going_to_pickup", afterSnapshot.getString("state"))
            assertEquals(commandId, afterSnapshot.getString("lastEventId"))
            assertEquals("Main/PWA application client must reconstruct the same committed snapshot",
                afterSnapshot.toString(), DriverWorkflowEngine(db).snapshot().toString())

            val beforeEvents = marker.getJSONArray("preparedEvents")
            val eventsAfter = DriverWorkflowStore.listEvents(db)
            assertEquals("Expired GPS recovery must not duplicate or omit the business event",
                beforeEvents.length() + 1, eventsAfter.size)
            val recoveredEvents = eventsAfter.filter { it.optString("eventId") == commandId }
            assertEquals(1, recoveredEvents.size)
            assertEquals("trip_create", recoveredEvents.single().getJSONObject("command").getString("eventType"))

            val outboxAfter = db.records().list().filter { it.id.startsWith("driver-outbox:") }
            assertEquals("The committed business event must append exactly one outbox row",
                outboxBeforeService.size + 1, outboxAfter.size)
            val recoveredOutbox = outboxAfter.single { JSONObject(it.json).optString("id") == "driver-state:${afterSnapshot.getInt("revision")}" }
            assertEquals(commandId, JSONObject(recoveredOutbox.json).getString("eventId"))

            assertEquals("Expired GPS recovery must not create financial obligations",
                marker.getJSONObject("preparedObligations").toString(),
                JSONObject(db.records().list().filter { it.id.startsWith("work:trip-financial-obligation:") }
                    .associate { it.id to it.json }).toString())
        } finally {
            instrumentation.runOnMainSync {
                app.stopService(Intent(app, DriverOverlayService::class.java))
            }
            waitUntil(10_000) {
                !(app.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager)
                    .getRunningServices(100).any { it.service.className == DriverOverlayService::class.java.name }
            }
            app.getSharedPreferences("sam_travels_driver_overlay", Context.MODE_PRIVATE).edit()
                .putBoolean("overlay_enabled", false).commit()
            db.close()
        }
    }

    private fun shell(ui: android.app.UiAutomation, command: String): String =
        ParcelFileDescriptor.AutoCloseInputStream(ui.executeShellCommand(command))
            .bufferedReader().use { it.readText() }

    private fun waitUntil(timeoutMs: Long, condition: () -> Boolean): Boolean {
        val end = SystemClock.uptimeMillis() + timeoutMs
        while (SystemClock.uptimeMillis() < end) {
            if (condition()) return true
            SystemClock.sleep(100)
        }
        return condition()
    }
}
