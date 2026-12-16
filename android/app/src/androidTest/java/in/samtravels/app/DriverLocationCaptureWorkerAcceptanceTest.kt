package `in`.samtravels.app

import android.Manifest
import android.content.Context
import android.location.Location
import android.location.LocationListener
import android.os.Looper
import android.os.SystemClock
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.work.WorkInfo
import androidx.work.WorkManager
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.time.Instant
import java.util.concurrent.TimeUnit

/** Executes the actual WorkManager worker against Room and a dual-provider Android location source. */
@RunWith(AndroidJUnit4::class)
class DriverLocationCaptureWorkerAcceptanceTest {
    private val context: Context = InstrumentationRegistry.getInstrumentation().targetContext.applicationContext
    private val databaseName = "driver-location-worker-acceptance.db"

    private class FakeBackend : DriverLocationBackend {
        val requested = mutableListOf<String>()
        @Volatile var listener: LocationListener? = null
        @Volatile var removals = 0

        override fun isProviderEnabled(provider: String) = provider == "gps" || provider == "network"
        override fun requestLocationUpdates(provider: String, listener: LocationListener, looper: Looper?) {
            requested += provider
            this.listener = listener
        }
        override fun removeUpdates(listener: LocationListener) {
            if (this.listener === listener) this.listener = null
            removals += 1
        }
    }

    @After fun cleanup() {
        DriverLocationSourceFactory.overrideForTests = null
        DriverOverlayDatabaseFactory.databaseNameOverrideForTests = null
        context.deleteDatabase(databaseName)
    }

    @Test fun twelveDriverGpsAttemptsRemainConsumedAcrossDatabaseReopen() {
        DriverOverlayDatabaseFactory.databaseNameOverrideForTests = databaseName
        val eventId = "worker-driver-attempt-budget"
        val transitionAt = Instant.now().toString()
        val db = DriverOverlayDatabaseFactory.open(context)
        try {
            DriverWorkflowIdentityTestFixtures.seed(db, "worker-driver-attempt-budget")
            val command = JSONObject()
                .put("schemaVersion", 1).put("commandId", eventId).put("eventId", eventId)
                .put("eventType", "shift_start").put("originSurface", "native_overlay")
                .put("transitionAt", transitionAt).put("expectedPriorState", "idle")
                .put("expectedRevision", 0).put("idempotencyKey", eventId)
            DriverWorkflowStore.queue(db, command)
            DriverWorkflowStore.complete(db, eventId, null)

            repeat(DriverRecoveryPolicy.MAX_GPS_ACQUISITION_ATTEMPTS) { completed ->
                assertEquals(completed + 1, LocationEvidenceStore.claimDriverEventAttempt(db, eventId))
            }
            assertNull("A thirteenth acquisition must never be reserved",
                LocationEvidenceStore.claimDriverEventAttempt(db, eventId))
            assertEquals(DriverRecoveryPolicy.MAX_GPS_ACQUISITION_ATTEMPTS,
                LocationEvidenceStore.getDriverEvent(db, eventId)!!.optInt("attemptCount"))
            assertEquals(1, DriverWorkflowStore.listEvents(db).size)
            assertEquals(1, db.records().list().count { it.id.startsWith("driver-outbox:") })
        } finally {
            db.close()
        }

        val reopened = DriverOverlayDatabaseFactory.open(context)
        try {
            assertEquals(DriverRecoveryPolicy.MAX_GPS_ACQUISITION_ATTEMPTS,
                LocationEvidenceStore.getDriverEvent(reopened, eventId)!!.optInt("attemptCount"))
            assertNull("Process recovery must not reset the exhausted attempt budget",
                LocationEvidenceStore.claimDriverEventAttempt(reopened, eventId))
            assertEquals(1, DriverWorkflowStore.listEvents(reopened).size)
            assertEquals(1, reopened.records().list().count { it.id.startsWith("driver-outbox:") })
        } finally {
            reopened.close()
        }
    }

    @Test fun appStartupRecoveryRequeuesCommittedFailedDriverEvidenceAfterBackgroundDeferral() {
        val packageName = context.packageName
        listOf(
            Manifest.permission.ACCESS_FINE_LOCATION,
            Manifest.permission.ACCESS_COARSE_LOCATION,
            Manifest.permission.ACCESS_BACKGROUND_LOCATION,
        ).forEach { permission ->
            val result = InstrumentationRegistry.getInstrumentation().uiAutomation.executeShellCommand("pm grant $packageName $permission")
            android.os.ParcelFileDescriptor.AutoCloseInputStream(result).bufferedReader().use { it.readText() }
        }

        DriverOverlayDatabaseFactory.databaseNameOverrideForTests = databaseName
        val db = DriverOverlayDatabaseFactory.open(context)
        val eventId = "worker-startup-recovery-event"
        val transitionAt = Instant.now().toString()
        try {
            DriverWorkflowIdentityTestFixtures.seed(db, "worker-startup-recovery")
            val command = JSONObject()
                .put("schemaVersion", 1).put("commandId", eventId).put("eventId", eventId)
                .put("eventType", "shift_start").put("originSurface", "native_overlay")
                .put("transitionAt", transitionAt).put("expectedPriorState", "idle")
                .put("expectedRevision", 0).put("idempotencyKey", eventId)
            DriverWorkflowStore.queue(db, command)
            assertEquals("shift_active", DriverWorkflowStore.complete(db, eventId, null).getString("state"))
            LocationEvidenceStore.failDriverEvent(db, eventId, "background_execution_deferred")
            assertEquals("failed", LocationEvidenceStore.getDriverEvent(db, eventId)!!.getString("status"))
        } finally {
            db.close()
        }

        val backend = FakeBackend()
        DriverLocationSourceFactory.overrideForTests = AndroidDriverLocationSource(backend)
        DriverLocationCaptureScheduler.scheduleRecovery(context)
        val deadline = SystemClock.uptimeMillis() + 15_000L
        while (SystemClock.uptimeMillis() < deadline && backend.requested.size < 2) {
            SystemClock.sleep(50)
        }
        assertEquals("Startup recovery must re-enqueue both location providers", listOf("gps", "network"), backend.requested)
        val fix = Location("network").apply {
            latitude = 19.0761
            longitude = 72.8778
            accuracy = 12f
            time = Instant.parse(transitionAt).toEpochMilli()
            elapsedRealtimeNanos = SystemClock.elapsedRealtimeNanos()
        }
        backend.listener!!.onLocationChanged(fix)

        val uniqueName = "sam-travels-driver-gps-" + eventId
        val workManager = WorkManager.getInstance(context)
        val workerDeadline = SystemClock.uptimeMillis() + 15_000L
        var workInfos = emptyList<WorkInfo>()
        while (SystemClock.uptimeMillis() < workerDeadline) {
            workInfos = workManager.getWorkInfosForUniqueWork(uniqueName).get(2, TimeUnit.SECONDS)
            if (workInfos.any { it.state.isFinished }) break
            SystemClock.sleep(100)
        }
        assertTrue("Recovered event evidence worker must finish successfully: $workInfos",
            workInfos.any { it.state == WorkInfo.State.SUCCEEDED })
        val verifiedDb = DriverOverlayDatabaseFactory.open(context)
        try {
            assertEquals("verified", LocationEvidenceStore.getDriverEvent(verifiedDb, eventId)!!.getString("status"))
            assertEquals("Startup recovery must never replay the committed shift action", 1, DriverWorkflowStore.listEvents(verifiedDb).size)
            assertEquals(1, verifiedDb.records().list().count { it.id.startsWith("driver-outbox:") })
        } finally {
            verifiedDb.close()
        }
    }

    @Test fun workManagerCapturesFreshFixCommitsSidecarAndSchedulesTimelineDrain() {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val packageName = context.packageName
        listOf(
            Manifest.permission.ACCESS_FINE_LOCATION,
            Manifest.permission.ACCESS_COARSE_LOCATION,
            Manifest.permission.ACCESS_BACKGROUND_LOCATION,
        ).forEach { permission ->
            val result = instrumentation.uiAutomation.executeShellCommand("pm grant $packageName $permission")
            android.os.ParcelFileDescriptor.AutoCloseInputStream(result).bufferedReader().use { it.readText() }
        }

        DriverOverlayDatabaseFactory.databaseNameOverrideForTests = databaseName
        val db = DriverOverlayDatabaseFactory.open(context)
        val eventId = "worker-driver-event"
        val transitionAt = Instant.now().toString()
        try {
            DriverWorkflowIdentityTestFixtures.seed(db, "worker-driver")
            val command = JSONObject()
                .put("schemaVersion", 1).put("commandId", eventId).put("eventId", eventId)
                .put("eventType", "shift_start").put("originSurface", "native_overlay")
                .put("transitionAt", transitionAt).put("expectedPriorState", "idle")
                .put("expectedRevision", 0).put("idempotencyKey", eventId)
            DriverWorkflowStore.queue(db, command)
            val committed = DriverWorkflowStore.complete(db, eventId, null)
            assertEquals("shift_active", committed.getString("state"))
            assertEquals("pending", LocationEvidenceStore.getDriverEvent(db, eventId)!!.getString("status"))
        } finally {
            db.close()
        }

        val backend = FakeBackend()
        DriverLocationSourceFactory.overrideForTests = AndroidDriverLocationSource(backend)
        val workManager = WorkManager.getInstance(context)
        DriverLocationCaptureScheduler.schedule(context, eventId)
        val uniqueName = "sam-travels-driver-gps-" + eventId
        val registrationDeadline = SystemClock.uptimeMillis() + 10_000L
        while (SystemClock.uptimeMillis() < registrationDeadline && backend.requested.size < 2) {
            SystemClock.sleep(50)
        }
        val listener = backend.listener
        assertNotNull("WorkManager must execute the durable GPS worker", listener)
        assertEquals(listOf("gps", "network"), backend.requested)

        val fix = Location("gps").apply {
            latitude = 19.076
            longitude = 72.8777
            accuracy = 8f
            time = Instant.parse(transitionAt).toEpochMilli()
            elapsedRealtimeNanos = SystemClock.elapsedRealtimeNanos()
        }
        listener!!.onLocationChanged(fix)

        val workerDeadline = SystemClock.uptimeMillis() + 15_000L
        var workInfos = emptyList<WorkInfo>()
        while (SystemClock.uptimeMillis() < workerDeadline) {
            workInfos = workManager.getWorkInfosForUniqueWork(uniqueName).get(2, TimeUnit.SECONDS)
            if (workInfos.any { it.state.isFinished }) break
            SystemClock.sleep(100)
        }
        assertTrue("Driver GPS WorkManager request must finish successfully: $workInfos",
            workInfos.any { it.state == WorkInfo.State.SUCCEEDED })
        assertEquals("Both providers share one listener cleanup", 1, backend.removals)
        assertEquals(null, backend.listener)

        val verifiedDb = DriverOverlayDatabaseFactory.open(context)
        try {
            assertEquals("verified", LocationEvidenceStore.getDriverEvent(verifiedDb, eventId)!!.getString("status"))
            assertEquals(1, DriverWorkflowStore.listEvents(verifiedDb).size)
            assertEquals(1, verifiedDb.records().list().count { it.id.startsWith("driver-outbox:") })
            val timelineWork = workManager.getWorkInfosForUniqueWork("sam-travels-timeline-enrichment")
                .get(5, TimeUnit.SECONDS)
            assertTrue("Verified GPS must schedule a Timeline drain", timelineWork.isNotEmpty())
        } finally {
            verifiedDb.close()
        }
    }
}
