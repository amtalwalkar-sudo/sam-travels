package `in`.samtravels.app

import android.content.Context
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import androidx.test.ext.junit.runners.AndroidJUnit4

@RunWith(AndroidJUnit4::class)
class DriverWorkflowGpsEvidenceTest {
    private val db = Room.inMemoryDatabaseBuilder(
        ApplicationProvider.getApplicationContext<Context>(),
        LocalDatabase::class.java,
    ).allowMainThreadQueries().build()

    @After fun closeDatabase() = db.close()

    private fun command(id: String): JSONObject {
        DriverWorkflowIdentityTestFixtures.seed(db, "driver-test")
        return JSONObject()
            .put("schemaVersion", 1).put("commandId", id).put("eventId", id)
            .put("eventType", "shift_start").put("originSurface", "native_overlay")
            .put("transitionAt", java.time.Instant.now().toString())
            .put("expectedPriorState", "idle").put("expectedRevision", 0)
            .put("idempotencyKey", id)
    }

    private fun gps() = JSONObject()
        .put("latitude", 19.076).put("longitude", 72.8777)
        .put("horizontalAccuracyM", 8.0)
        .put("fixAt", java.time.Instant.now().toString())
        .put("provider", "android-test")

    @Test fun businessActionsCommitAndAllowNextActionWhileGpsEvidenceIsPending() {
        val first = command("event-no-gps")
        DriverWorkflowStore.queue(db, first)
        val firstSnapshot = DriverWorkflowStore.complete(db, "event-no-gps", null)
        assertEquals("shift_active", firstSnapshot.getString("state"))
        assertEquals(1, firstSnapshot.getInt("revision"))
        assertEquals("pending", LocationEvidenceStore.getDriverEvent(db, "event-no-gps")!!.getString("status"))

        val second = JSONObject()
            .put("schemaVersion", 1).put("commandId", "event-next").put("eventId", "event-next")
            .put("eventType", "shift_end").put("originSurface", "native_overlay")
            .put("transitionAt", java.time.Instant.now().toString())
            .put("expectedPriorState", "shift_active").put("expectedRevision", 1)
            .put("idempotencyKey", "event-next")
        DriverWorkflowStore.queue(db, second)
        val secondSnapshot = DriverWorkflowStore.complete(db, "event-next", null)
        assertEquals("idle", secondSnapshot.getString("state"))
        assertEquals(2, secondSnapshot.getInt("revision"))
        assertEquals(2, db.logBookEvents().list().size)
        assertEquals(2, db.records().list().count { it.id.startsWith("driver-outbox:") })
        assertEquals(2, LocationEvidenceStore.listPendingDriverEvents(db).size)

        val event = JSONObject(db.logBookEvents().list().first { it.eventId == "event-no-gps" }.json)
        assertFalse(event.has("gps"))
        assertEquals("pending", event.getString("evidenceStatus"))
        val transitionAt = first.getString("transitionAt")
        val fix = JSONObject().put("latitude", 19.076).put("longitude", 72.8777)
            .put("horizontalAccuracyM", 8.0).put("fixAt", transitionAt).put("provider", "android-test")
        LocationEvidenceStore.recordDriverEvent(db, "event-no-gps", fix)
        assertEquals("verified", LocationEvidenceStore.getDriverEvent(db, "event-no-gps")!!.getString("status"))
        DriverWorkflowStore.complete(db, "event-no-gps", null)
        assertEquals(2, db.logBookEvents().list().size)
        assertEquals(2, db.records().list().count { it.id.startsWith("driver-outbox:") })
    }

    @Test fun failedShiftGpsEvidenceCanRecoverOnForegroundResumeWithoutReplayingTheShift() {
        val eventId = "event-resume-gps-recovery"
        val transitionAt = java.time.Instant.now().toString()
        val command = JSONObject()
            .put("schemaVersion", 1).put("commandId", eventId).put("eventId", eventId)
            .put("eventType", "shift_start").put("originSurface", "native_overlay")
            .put("transitionAt", transitionAt).put("expectedPriorState", "idle")
            .put("expectedRevision", 0).put("idempotencyKey", eventId)
        DriverWorkflowIdentityTestFixtures.seed(db, "driver-resume-recovery")
        DriverWorkflowStore.queue(db, command)
        DriverWorkflowStore.complete(db, eventId, null)
        LocationEvidenceStore.failDriverEvent(db, eventId, "background_execution_deferred")

        val recovered = LocationEvidenceStore.reactivateDriverEvent(db, eventId)
        assertEquals("pending", recovered.getString("status"))
        assertFalse(recovered.has("reason"))
        assertEquals("shift_active", DriverWorkflowStore.snapshot(db).getString("state"))
        assertEquals(1, DriverWorkflowStore.listEvents(db).size)
        assertEquals(1, db.records().list().count { it.id.startsWith("driver-outbox:") })
    }

    @Test fun fuelEvidenceUsesTheSameIndependentPendingVerifiedAndFailedContract() {
        val eventId = "fuel:feature:business-expenses:fuel:test-entry"
        val transitionAt = java.time.Instant.now().toString()
        LocationEvidenceStore.ensurePending(db, "fuel_entry", eventId, transitionAt)
        val id = LocationEvidenceStore.recordId("fuel_entry", eventId)
        assertEquals("pending", JSONObject(db.records().get(id)!!.json)
            .getJSONObject("data").getString("status"))

        LocationEvidenceStore.verify(db, "fuel_entry", eventId, gps())
        val verified = JSONObject(db.records().get(id)!!.json).getJSONObject("data")
        assertEquals("fuel_entry", verified.getString("subjectType"))
        assertEquals(eventId, verified.getString("subjectId"))
        assertEquals("verified", verified.getString("status"))
        assertTrue(verified.has("gps"))

        LocationEvidenceStore.fail(db, "fuel_entry", eventId, "late_retry")
        assertEquals("verified", JSONObject(db.records().get(id)!!.json)
            .getJSONObject("data").getString("status"))

        val failedEventId = "fuel:feature:business-expenses:fuel:failed-entry"
        LocationEvidenceStore.ensurePending(db, "fuel_entry", failedEventId, transitionAt)
        LocationEvidenceStore.fail(db, "fuel_entry", failedEventId, "permission_denied")
        val failed = JSONObject(db.records().get(LocationEvidenceStore.recordId("fuel_entry", failedEventId))!!.json)
            .getJSONObject("data")
        assertEquals("failed", failed.getString("status"))
        assertEquals("permission_denied", failed.getString("reason"))
    }

 }
