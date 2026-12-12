package `in`.samtravels.app

import android.content.Context
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.net.URLEncoder
import java.time.Instant

@RunWith(AndroidJUnit4::class)
class DriverWorkflowContinuationRotationRollbackTest {
    private data class Fixture(
        val context: Context,
        val databaseName: String,
        val builder: androidx.room.RoomDatabase.Builder<LocalDatabase>,
        var db: LocalDatabase,
        val driverId: String,
        val vehicleId: String,
        val shiftId: String,
        val shiftStartedAt: String,
    )

    private fun openFixture(label: String): Fixture {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val databaseName = "workflow-continuation-rotation-$label.db"
        context.deleteDatabase(databaseName)
        val builder = Room.databaseBuilder(context, LocalDatabase::class.java, databaseName)
            .addMigrations(LocalDatabase.MIGRATION_1_2, LocalDatabase.MIGRATION_2_3)
            .allowMainThreadQueries()
        val db = builder.build()
        val driverId = "rollback-driver"
        val vehicleId = "feature:vehicle:ROLLBACK123"
        val shiftId = "rollback-shift-start"
        val startedAt = "2026-11-08T20:00:00.000Z"
        DriverWorkflowIdentityTestFixtures.seedOperatingPair(
            db, driverId, "rollback-person", "ROLLBACK123", "rollback-assignment", startedAt,
        )
        val start = command(shiftId, "shift_start", "idle", 0, startedAt).put(
            "odometer", JSONObject().put("schemaVersion", 1).put("readingKm", 45000),
        )
        DriverWorkflowStore.queue(db, start, Instant.parse(startedAt))
        DriverWorkflowStore.complete(db, shiftId, gps(startedAt), Instant.parse(startedAt))
        return Fixture(context, databaseName, builder, db, driverId, vehicleId, shiftId, startedAt)
    }

    private fun command(
        id: String, type: String, state: String, revision: Int, at: String,
    ) = JSONObject().put("schemaVersion", 1).put("workflowVersion", 2)
        .put("commandId", id).put("eventId", id).put("eventType", type)
        .put("originSurface", "native_overlay").put("transitionAt", at)
        .put("expectedPriorState", state).put("expectedRevision", revision).put("idempotencyKey", id)

    private fun gps(at: String) = JSONObject().put("latitude", 19.076).put("longitude", 72.8777)
        .put("horizontalAccuracyM", 8.0).put("fixAt", at).put("provider", "android-room-rollback")

    @Test fun continuationClaimAndIntentInsertRollBackTogetherAcrossReopen() {
        val f = openFixture("claim-intent")
        val tripId = "rollback-trip"
        val continuationId = "work:trip-financial-continuation:$tripId"
        val eventId = "rollback-trip-create-claim"
        val now = "2026-11-08T22:35:00.000Z"
        try {
            val data = JSONObject().put("schemaVersion", 1).put("kind", "trip_financial_continuation")
                .put("tripId", tripId).put("continuationId", continuationId).put("status", "pending")
            val envelope = JSONObject().put("id", continuationId).put("schemaVersion", 1)
                .put("createdAt", now).put("updatedAt", now).put("source", "android")
                .put("revision", 1).put("data", data)
            f.db.records().put(StoredRecord(continuationId, envelope.toString(), 1, now))
            f.db.openHelper.writableDatabase.execSQL(
                "CREATE TRIGGER fail_claim_intent BEFORE INSERT ON records " +
                    "WHEN NEW.id = 'driver-intent:$eventId' " +
                    "BEGIN SELECT RAISE(ABORT, 'injected_claim_intent_failure'); END",
            )
            val tripCreate = command(eventId, "trip_create", "shift_active", 1, now)
            val failure = runCatching {
                DriverWorkflowStore.queue(f.db, tripCreate, Instant.parse(now), continuationId)
            }.exceptionOrNull()
            assertTrue("intent append must fail after continuation claim", failure != null)
            f.db.openHelper.writableDatabase.execSQL("DROP TRIGGER fail_claim_intent")

            fun assertPendingUnclaimed() {
                val stored = JSONObject(f.db.records().get(continuationId)!!.json)
                val claimed = stored.getJSONObject("data")
                assertEquals("pending", claimed.getString("status"))
                assertEquals(1, stored.getInt("revision"))
                assertTrue(!claimed.has("attemptEventId"))
                assertTrue(!claimed.has("attemptTransitionAt"))
                assertNull(f.db.records().get("driver-intent:$eventId"))
            }
            assertPendingUnclaimed()
            f.db.close()
            f.db = f.builder.build()
            assertPendingUnclaimed()
        } finally {
            f.db.close()
            f.context.deleteDatabase(f.databaseName)
        }
    }

    @Test fun tripCreateAcknowledgementFailureRollsBackEventStateIntentAndOutboxAcrossReopen() {
        val f = openFixture("trip-create-ack")
        val tripId = "ack-rollback-trip"
        val continuationId = "work:trip-financial-continuation:$tripId"
        val eventId = "rollback-trip-create-ack"
        val now = "2026-11-08T22:35:00.000Z"
        try {
            val data = JSONObject().put("schemaVersion", 1).put("kind", "trip_financial_continuation")
                .put("tripId", tripId).put("continuationId", continuationId)
                .put("status", "attempting").put("attemptEventId", eventId)
                .put("attemptTransitionAt", now)
            val envelope = JSONObject().put("id", continuationId).put("schemaVersion", 1)
                .put("createdAt", now).put("updatedAt", now).put("source", "android")
                .put("revision", 2).put("data", data)
            f.db.records().put(StoredRecord(continuationId, envelope.toString(), 1, now))
            val tripCreate = command(eventId, "trip_create", "shift_active", 1, now)
            DriverWorkflowStore.queue(f.db, tripCreate, Instant.parse(now))
            f.db.openHelper.writableDatabase.execSQL(
                "CREATE TRIGGER fail_trip_create_ack BEFORE INSERT ON records " +
                    "WHEN NEW.id = '$continuationId' " +
                    "BEGIN SELECT RAISE(ABORT, 'injected_trip_create_ack_failure'); END",
            )
            val failure = runCatching {
                DriverWorkflowStore.complete(f.db, eventId, gps(now), Instant.parse(now).plusSeconds(1))
            }.exceptionOrNull()
            assertTrue("continuation acknowledgement must fail after event writes", failure != null)
            f.db.openHelper.writableDatabase.execSQL("DROP TRIGGER fail_trip_create_ack")

            fun assertCompletionRolledBack() {
                val state = DriverWorkflowStore.snapshot(f.db)
                assertEquals("shift_active", state.getString("state"))
                assertEquals(1, state.getInt("revision"))
                assertEquals(f.shiftId, state.getString("shiftId"))
                assertEquals(1, DriverWorkflowStore.listEvents(f.db).size)
                assertTrue(DriverWorkflowStore.listEvents(f.db).none { it.optString("eventId") == eventId })
                val intent = JSONObject(f.db.records().get("driver-intent:$eventId")!!.json)
                assertEquals("pending_location", intent.getString("status"))
                assertTrue(f.db.records().list().any { it.id == "driver-outbox:1" })
                assertNull(f.db.records().get("driver-outbox:2"))
                val continuation = JSONObject(f.db.records().get(continuationId)!!.json)
                assertEquals(2, continuation.getInt("revision"))
                assertEquals("attempting", continuation.getJSONObject("data").getString("status"))
                assertEquals(eventId, continuation.getJSONObject("data").getString("attemptEventId"))
            }
            assertCompletionRolledBack()
            f.db.close()
            f.db = f.builder.build()
            assertCompletionRolledBack()
        } finally {
            f.db.close()
            f.context.deleteDatabase(f.databaseName)
        }
    }

    @Test fun rotationProjectionFailureRollsBackShiftAndSelectedDriverSideRecordAcrossReopen() =
        assertRotationSideRecordRollback("projection")

    @Test fun rotationSelectedDriverLockFailureRollsBackProjectionAndShiftAcrossReopen() =
        assertRotationSideRecordRollback("selected-driver")

    private fun assertRotationSideRecordRollback(failurePoint: String) {
        val f = openFixture("rotation-$failurePoint")
        val eventId = "rollback-shift-rotation"
        val boundaryAt = "2026-11-08T22:30:00.000Z"
        val transitionAt = "2026-11-08T22:35:00.000Z"
        val dailyId = "work:daily-business-km:" + URLEncoder.encode(f.vehicleId, "UTF-8") + ":2026-11-08"
        try {
            val rotation = JSONObject().put("schemaVersion", 1).put("outgoingShiftId", f.shiftId)
                .put("outgoingShiftStartedAt", f.shiftStartedAt).put("outgoingStartOdometerKm", 45000)
                .put("boundaryAt", boundaryAt)
            val rotate = command(eventId, "shift_rotate", "shift_active", 1, transitionAt)
                .put("odometer", JSONObject().put("schemaVersion", 1).put("readingKm", 45100).put("businessKm", 100))
                .put("rotation", rotation)
            DriverWorkflowStore.queue(f.db, rotate, Instant.parse(transitionAt))
            val trigger = if (failurePoint == "projection") {
                "CREATE TRIGGER fail_rotation_projection BEFORE INSERT ON records WHEN NEW.id = '$dailyId' " +
                    "BEGIN SELECT RAISE(ABORT, 'injected_rotation_projection_failure'); END"
            } else {
                "CREATE TRIGGER fail_rotation_selected BEFORE INSERT ON records WHEN NEW.id = 'work:selected-driver' " +
                    "BEGIN SELECT RAISE(ABORT, 'injected_rotation_selected_driver_failure'); END"
            }
            f.db.openHelper.writableDatabase.execSQL(trigger)
            val failure = runCatching {
                DriverWorkflowStore.complete(f.db, eventId, gps(transitionAt), Instant.parse(transitionAt).plusSeconds(1))
            }.exceptionOrNull()
            assertTrue("$failurePoint rotation side-record write must fail", failure != null)
            f.db.openHelper.writableDatabase.execSQL(
                if (failurePoint == "projection") "DROP TRIGGER fail_rotation_projection"
                else "DROP TRIGGER fail_rotation_selected",
            )

            fun assertRotationRolledBack() {
                val state = DriverWorkflowStore.snapshot(f.db)
                assertEquals("shift_active", state.getString("state"))
                assertEquals(1, state.getInt("revision"))
                assertEquals(f.shiftId, state.getString("shiftId"))
                assertEquals(f.shiftStartedAt, state.getString("shiftStartedAt"))
                assertEquals(1, DriverWorkflowStore.listEvents(f.db).size)
                assertTrue(DriverWorkflowStore.listEvents(f.db).none { it.optString("eventId") == eventId })
                assertEquals(
                    "pending_location",
                    JSONObject(f.db.records().get("driver-intent:$eventId")!!.json).getString("status"),
                )
                assertEquals(f.shiftId, JSONObject(f.db.records().get("work:selected-driver")!!.json)
                    .getJSONObject("data").getString("lockedShiftId"))
                assertNull(f.db.records().get(dailyId))
                assertEquals(1, f.db.records().list().count { it.id.startsWith("driver-outbox:") })
            }
            assertRotationRolledBack()
            f.db.close()
            f.db = f.builder.build()
            assertRotationRolledBack()

            // Retry the exact durable intent after reopen. The earlier injected
            // failure must not leave a partial projection or shift-lock update.
            val retried = DriverWorkflowStore.complete(
                f.db, eventId, gps(transitionAt), Instant.parse(transitionAt).plusSeconds(1),
            )
            assertEquals("shift_active", retried.getString("state"))
            assertEquals(2, retried.getInt("revision"))
            assertEquals(eventId, retried.getString("shiftId"))
            assertEquals(boundaryAt, retried.getString("shiftStartedAt"))
            assertEquals(45100, retried.getLong("shiftStartOdometerKm"))
            assertEquals(eventId, JSONObject(f.db.records().get("work:selected-driver")!!.json)
                .getJSONObject("data").getString("lockedShiftId"))
            val projection = JSONObject(f.db.records().get(dailyId)!!.json).getJSONObject("data")
            assertEquals(100L, projection.getLong("totalBusinessKm"))
            assertTrue(DriverWorkflowStore.listEvents(f.db).any { it.optString("eventId") == eventId })
            assertTrue(f.db.records().get("driver-outbox:2") != null)
        } finally {
            f.db.close()
            f.context.deleteDatabase(f.databaseName)
        }
    }
}

