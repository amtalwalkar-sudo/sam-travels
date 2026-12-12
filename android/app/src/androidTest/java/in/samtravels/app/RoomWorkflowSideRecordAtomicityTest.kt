package `in`.samtravels.app

import android.content.Context
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.time.Instant

/**
 * Failure-injection evidence for Work side records that participate in the
 * authoritative Room workflow transaction. These tests use the production
 * DriverWorkflowStore and its Room gateways, not mocked repository results.
 */
@RunWith(AndroidJUnit4::class)
class RoomWorkflowSideRecordAtomicityTest {
    private fun builder(context: Context, name: String) =
        Room.databaseBuilder(context, LocalDatabase::class.java, name)
            .addMigrations(LocalDatabase.MIGRATION_1_2, LocalDatabase.MIGRATION_2_3)
            .allowMainThreadQueries()

    private fun gps(at: Instant) = JSONObject()
        .put("latitude", 19.076).put("longitude", 72.8777)
        .put("horizontalAccuracyM", 8.0).put("fixAt", at.toString())
        .put("provider", "room-side-record-atomicity-test")

    private fun command(id: String, type: String, prior: String, revision: Int, at: Instant) =
        JSONObject().put("schemaVersion", 1).put("workflowVersion", 2)
            .put("commandId", id).put("eventId", id).put("eventType", type)
            .put("originSurface", "native_overlay").put("transitionAt", at.toString())
            .put("expectedPriorState", prior).put("expectedRevision", revision)
            .put("idempotencyKey", id)

    private fun driverContext(driverId: String = "side-record-driver") =
        JSONObject().put("schemaVersion", 1).put("driverId", driverId)
            .put("assignmentId", "side-record-assignment")
            .put("vehicleId", "feature:vehicle:SIDE123")

    private fun putSelectedLock(db: LocalDatabase, now: String, driverId: String, shiftId: String) {
        val id = "work:selected-driver"
        val envelope = JSONObject().put("id", id).put("schemaVersion", 1)
            .put("createdAt", now).put("updatedAt", now).put("source", "android")
            .put("revision", 1).put("data", JSONObject().put("schemaVersion", 1)
                .put("driverId", driverId).put("lockedShiftId", shiftId))
        db.records().put(StoredRecord(id, envelope.toString(), 1, now))
    }

    private fun putState(db: LocalDatabase, state: JSONObject, now: String) {
        db.records().put(StoredRecord("driver-state", JSONObject().put("value", state).toString(), 1, now))
    }

    private fun continuationEnvelope(tripId: String, now: String, status: String = "pending", eventId: String? = null): JSONObject {
        val id = "work:trip-financial-continuation:$tripId"
        val data = JSONObject().put("schemaVersion", 1).put("kind", "trip_financial_continuation")
            .put("continuationId", id).put("tripId", tripId).put("sourceKind", "completed_ride_financials")
            .put("sourceObligationId", "work:trip-financial-obligation:$tripId")
            .put("sourceEventId", "source-end-event").put("status", status)
            .put("createdAt", now).put("updatedAt", now)
        if (eventId != null) data.put("attemptEventId", eventId).put("attemptTransitionAt", now)
        return JSONObject().put("id", id).put("schemaVersion", 1).put("createdAt", now)
            .put("updatedAt", now).put("source", "android").put("revision", if (status == "pending") 1 else 2)
            .put("data", data)
    }

    @Test fun completedRideObligationFailureRollsBackWorkflowAcrossRoomReopenAndRetry() {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val name = "room-completed-ride-obligation-atomicity.db"
        context.deleteDatabase(name)
        val builder = builder(context, name)
        var db = builder.build()
        val at = Instant.now()
        val driverId = "completed-ride-driver"
        val shiftContext = driverContext(driverId)
        val tripContext = JSONObject(shiftContext.toString()).put("shiftId", "completed-ride-shift")
            .put("operationalDate", DriverWorkflowStore.operationalDateAt(at.toString()))
        val tripId = "completed-ride-trip"
        val eventId = "completed-ride-end-event"
        try {
            DriverWorkflowIdentityTestFixtures.seed(db, driverId, "completed-ride-person")
            val state = JSONObject().put("schemaVersion", 1).put("revision", 3).put("state", "trip_active")
                .put("shiftId", "completed-ride-shift").put("shiftStartedAt", at.toString())
                .put("shiftContext", shiftContext).put("activeTripId", tripId).put("tripContext", tripContext)
                .put("tripStartedAt", at.toString())
            putState(db, state, at.toString())
            val cmd = command(eventId, "end_ride", "trip_active", 3, at)
            DriverWorkflowStore.queue(db, cmd, at)
            db.openHelper.writableDatabase.execSQL(
                "CREATE TRIGGER fail_completed_ride_obligation BEFORE INSERT ON records " +
                    "WHEN NEW.id = 'work:trip-financial-obligation:$tripId' " +
                    "BEGIN SELECT RAISE(ABORT, 'injected_completed_ride_obligation_failure'); END",
            )
            assertTrue(runCatching { DriverWorkflowStore.complete(db, eventId, gps(at), at) }.isFailure)
            db.openHelper.writableDatabase.execSQL("DROP TRIGGER fail_completed_ride_obligation")

            fun assertRolledBack() {
                val current = DriverWorkflowStore.snapshot(db)
                assertEquals("trip_active", current.getString("state"))
                assertEquals(3, current.getInt("revision"))
                assertEquals(tripId, current.getString("activeTripId"))
                assertEquals("pending_location",
                    JSONObject(db.records().get("driver-intent:$eventId")!!.json).getString("status"))
                assertNull(db.records().get("work:trip-financial-obligation:$tripId"))
                assertTrue(DriverWorkflowStore.listEvents(db).none { it.optString("eventId") == eventId })
                assertNull(db.records().get("driver-outbox:4"))
            }
            assertRolledBack()
            db.close()
            db = builder.build()
            assertRolledBack()

            val committed = DriverWorkflowStore.complete(db, eventId, gps(at), at)
            assertEquals("shift_active", committed.getString("state"))
            val obligation = JSONObject(db.records().get("work:trip-financial-obligation:$tripId")!!.json)
                .getJSONObject("data")
            assertEquals("completed_ride_financials", obligation.getString("kind"))
            assertEquals("pending", obligation.getString("status"))
            assertEquals(eventId, obligation.getString("endRideEventId"))
        } finally {
            db.close()
            context.deleteDatabase(name)
        }
    }

    @Test fun dailyDistanceProjectionRollsBackWhenLaterWorkflowWriteFailsAcrossReopenAndRetry() {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val name = "room-daily-distance-projection-atomicity.db"
        context.deleteDatabase(name)
        val builder = builder(context, name)
        var db = builder.build()
        val at = Instant.now()
        val driverId = "daily-distance-driver"
        val shiftId = "daily-distance-shift"
        val vehicleId = "feature:vehicle:SIDE123"
        val operationalDate = DriverWorkflowStore.operationalDateAt(at.toString())
        val projectionId = "work:daily-business-km:" + java.net.URLEncoder.encode(vehicleId, "UTF-8") + ":" + operationalDate
        val eventId = "daily-distance-shift-end"
        try {
            DriverWorkflowIdentityTestFixtures.seed(db, driverId, "daily-distance-person")
            putState(db, JSONObject().put("schemaVersion", 1).put("revision", 1).put("state", "shift_active")
                .put("shiftId", shiftId).put("shiftStartedAt", at.toString())
                .put("shiftStartOdometerKm", 100).put("shiftStartPersonalKm", 0)
                .put("lastConfirmedOdometerKm", 100).put("shiftContext", driverContext(driverId)), at.toString())
            putSelectedLock(db, at.toString(), driverId, shiftId)
            val cmd = command(eventId, "shift_end", "shift_active", 1, at)
                .put("odometer", JSONObject().put("schemaVersion", 1).put("readingKm", 120).put("businessKm", 20))
            DriverWorkflowStore.queue(db, cmd, at)
            // The projection is written before the event/state/intent/outbox tail.
            // Fail that later tail to prove the earlier projection joins the same transaction.
            db.openHelper.writableDatabase.execSQL(
                "CREATE TRIGGER fail_daily_projection_tail BEFORE INSERT ON records " +
                    "WHEN NEW.id = 'driver-outbox:2' " +
                    "BEGIN SELECT RAISE(ABORT, 'injected_daily_projection_tail_failure'); END",
            )
            assertTrue(runCatching { DriverWorkflowStore.complete(db, eventId, gps(at), at) }.isFailure)
            db.openHelper.writableDatabase.execSQL("DROP TRIGGER fail_daily_projection_tail")

            fun assertRolledBack() {
                val current = DriverWorkflowStore.snapshot(db)
                assertEquals("shift_active", current.getString("state"))
                assertEquals(1, current.getInt("revision"))
                assertEquals(shiftId, current.getString("shiftId"))
                assertNull(db.records().get(projectionId))
                assertEquals(shiftId, JSONObject(db.records().get("work:selected-driver")!!.json)
                    .getJSONObject("data").getString("lockedShiftId"))
                assertEquals("pending_location",
                    JSONObject(db.records().get("driver-intent:$eventId")!!.json).getString("status"))
                assertTrue(DriverWorkflowStore.listEvents(db).none { it.optString("eventId") == eventId })
            }
            assertRolledBack()
            db.close()
            db = builder.build()
            assertRolledBack()

            val ended = DriverWorkflowStore.complete(db, eventId, gps(at), at)
            assertEquals("idle", ended.getString("state"))
            val projection = JSONObject(db.records().get(projectionId)!!.json).getJSONObject("data")
            assertEquals(20L, projection.getLong("totalBusinessKm"))
            assertEquals(1, projection.getJSONArray("entries").length())
        } finally {
            db.close()
            context.deleteDatabase(name)
        }
    }

    @Test fun financialContinuationClaimRollsBackWithIntentInsertAcrossRoomReopenAndRetry() {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val name = "room-financial-continuation-claim-atomicity.db"
        context.deleteDatabase(name)
        val builder = builder(context, name)
        var db = builder.build()
        val at = Instant.now()
        val tripId = "continuation-claim-trip"
        val continuationId = "work:trip-financial-continuation:$tripId"
        val eventId = "continuation-claim-event"
        try {
            DriverWorkflowIdentityTestFixtures.seed(db, "continuation-claim-driver", "continuation-claim-person")
            putState(db, JSONObject().put("schemaVersion", 1).put("revision", 5).put("state", "shift_active")
                .put("shiftId", "continuation-claim-shift").put("shiftStartedAt", at.toString())
                .put("shiftStartOdometerKm", 100).put("lastConfirmedOdometerKm", 100)
                .put("shiftContext", driverContext("continuation-claim-driver")), at.toString())
            val pending = continuationEnvelope(tripId, at.toString())
            db.records().put(StoredRecord(continuationId, pending.toString(), 1, at.toString()))
            val cmd = command(eventId, "trip_create", "shift_active", 5, at)
            db.openHelper.writableDatabase.execSQL(
                "CREATE TRIGGER fail_continuation_claim_intent BEFORE INSERT ON records " +
                    "WHEN NEW.id = 'driver-intent:$eventId' " +
                    "BEGIN SELECT RAISE(ABORT, 'injected_continuation_claim_intent_failure'); END",
            )
            assertTrue(runCatching { DriverWorkflowStore.queue(db, cmd, at, continuationId) }.isFailure)
            db.openHelper.writableDatabase.execSQL("DROP TRIGGER fail_continuation_claim_intent")

            fun assertPendingAndUnclaimed() {
                val continuation = JSONObject(db.records().get(continuationId)!!.json)
                assertEquals(1, continuation.getInt("revision"))
                assertEquals("pending", continuation.getJSONObject("data").getString("status"))
                assertFalse(continuation.getJSONObject("data").has("attemptEventId"))
                assertNull(db.records().get("driver-intent:$eventId"))
            }
            assertPendingAndUnclaimed()
            db.close()
            db = builder.build()
            assertPendingAndUnclaimed()

            val intent = DriverWorkflowStore.queue(db, cmd, at, continuationId)
            assertEquals("pending_location", intent.getString("status"))
            val claimed = JSONObject(db.records().get(continuationId)!!.json)
            assertEquals(2, claimed.getInt("revision"))
            assertEquals("attempting", claimed.getJSONObject("data").getString("status"))
            assertEquals(eventId, claimed.getJSONObject("data").getString("attemptEventId"))
        } finally {
            db.close()
            context.deleteDatabase(name)
        }
    }

    @Test fun financialContinuationCompletionRollsBackWithTripCreateAcrossRoomReopenAndRetry() {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val name = "room-financial-continuation-completion-atomicity.db"
        context.deleteDatabase(name)
        val builder = builder(context, name)
        var db = builder.build()
        val at = Instant.now()
        val tripId = "continuation-completion-trip"
        val continuationId = "work:trip-financial-continuation:$tripId"
        val eventId = "continuation-completion-event"
        try {
            DriverWorkflowIdentityTestFixtures.seed(db, "continuation-completion-driver", "continuation-completion-person")
            putState(db, JSONObject().put("schemaVersion", 1).put("revision", 5).put("state", "shift_active")
                .put("shiftId", "continuation-completion-shift").put("shiftStartedAt", at.toString())
                .put("shiftStartOdometerKm", 100).put("lastConfirmedOdometerKm", 100)
                .put("shiftContext", driverContext("continuation-completion-driver")), at.toString())
            val pending = continuationEnvelope(tripId, at.toString())
            db.records().put(StoredRecord(continuationId, pending.toString(), 1, at.toString()))
            val cmd = command(eventId, "trip_create", "shift_active", 5, at)
            DriverWorkflowStore.queue(db, cmd, at, continuationId)
            db.openHelper.writableDatabase.execSQL(
                "CREATE TRIGGER fail_continuation_completion BEFORE INSERT ON records " +
                    "WHEN NEW.id = '$continuationId' AND NEW.revision = 3 " +
                    "BEGIN SELECT RAISE(ABORT, 'injected_continuation_completion_failure'); END",
            )
            assertTrue(runCatching {
                DriverWorkflowStore.complete(db, eventId, gps(at), at.plusSeconds(1))
            }.isFailure)
            db.openHelper.writableDatabase.execSQL("DROP TRIGGER fail_continuation_completion")

            fun assertAttemptingAndWorkflowUncommitted() {
                val continuation = JSONObject(db.records().get(continuationId)!!.json)
                assertEquals(2, continuation.getInt("revision"))
                assertEquals("attempting", continuation.getJSONObject("data").getString("status"))
                assertEquals(eventId, continuation.getJSONObject("data").getString("attemptEventId"))
                assertEquals("shift_active", DriverWorkflowStore.snapshot(db).getString("state"))
                assertEquals(5, DriverWorkflowStore.snapshot(db).getInt("revision"))
                assertEquals("pending_location",
                    JSONObject(db.records().get("driver-intent:$eventId")!!.json).getString("status"))
                assertTrue(DriverWorkflowStore.listEvents(db).none { it.optString("eventId") == eventId })
                assertNull(db.records().get("driver-outbox:6"))
            }
            assertAttemptingAndWorkflowUncommitted()
            db.close()
            db = builder.build()
            assertAttemptingAndWorkflowUncommitted()

            val committed = DriverWorkflowStore.complete(db, eventId, gps(at), at.plusSeconds(1))
            assertEquals("going_to_pickup", committed.getString("state"))
            val completed = JSONObject(db.records().get(continuationId)!!.json)
            assertEquals(3, completed.getInt("revision"))
            assertEquals("completed", completed.getJSONObject("data").getString("status"))
            assertEquals(eventId, completed.getJSONObject("data").getString("completedEventId"))
        } finally {
            db.close()
            context.deleteDatabase(name)
        }
    }


    @Test fun completedRideFinancialSubmissionSideRecordFailuresRollbackAcrossRoomReopenAndRetry() {
        val context = ApplicationProvider.getApplicationContext<Context>()
        data class FailureBoundary(val name: String, val trigger: String)
        val boundaries = listOf(
            FailureBoundary(
                "obligation",
                "CREATE TRIGGER fail_completed_financial_obligation BEFORE INSERT ON records " +
                    "WHEN NEW.id = 'work:trip-financial-obligation:completed-financial-atomic-trip' " +
                    "BEGIN SELECT RAISE(ABORT, 'injected_completed_financial_obligation_failure'); END",
            ),
            FailureBoundary(
                "draft",
                "CREATE TRIGGER fail_completed_financial_draft BEFORE INSERT ON records " +
                    "WHEN NEW.id = '__sam_travels_form_working_copy__:work.trip-completed-financials:completed-financial-atomic-trip' " +
                    "BEGIN SELECT RAISE(ABORT, 'injected_completed_financial_draft_failure'); END",
            ),
            FailureBoundary(
                "continuation",
                "CREATE TRIGGER fail_completed_financial_continuation BEFORE INSERT ON records " +
                    "WHEN NEW.id = 'work:trip-financial-continuation:completed-financial-atomic-trip' " +
                    "BEGIN SELECT RAISE(ABORT, 'injected_completed_financial_continuation_failure'); END",
            ),
        )
        boundaries.forEachIndexed { index, boundary ->
            val databaseName = "room-completed-financial-submit-atomicity-$index.db"
            context.deleteDatabase(databaseName)
            val databaseBuilder = builder(context, databaseName)
            var db = databaseBuilder.build()
            val now = Instant.now()
            val tripId = "completed-financial-atomic-trip"
            val obligationId = "work:trip-financial-obligation:$tripId"
            val draftId = "__sam_travels_form_working_copy__:work.trip-completed-financials:$tripId"
            val continuationId = "work:trip-financial-continuation:$tripId"
            val driverId = "completed-financial-driver-$index"
            val shiftContext = driverContext(driverId)
            val values = JSONObject().put("farePaise", 12500L)
            try {
                DriverWorkflowIdentityTestFixtures.seed(db, driverId, "completed-financial-person-$index")
                putState(db, JSONObject().put("schemaVersion", 1).put("revision", 5)
                    .put("state", "shift_active").put("shiftId", "completed-financial-shift")
                    .put("shiftStartedAt", now.toString()).put("shiftStartOdometerKm", 100)
                    .put("lastConfirmedOdometerKm", 100).put("shiftContext", shiftContext), now.toString())
                DriverTripFinancialStore.createPendingObligation(
                    db, tripId, "completed-financial-end-event", now.toString(),
                    JSONObject(shiftContext.toString()).put("shiftId", "completed-financial-shift")
                        .put("operationalDate", DriverWorkflowStore.operationalDateAt(now.toString())),
                )
                DriverTripFinancialStore.ensureDraft(db, tripId)
                DriverTripFinancialStore.updateDraft(db, tripId, values)
                db.openHelper.writableDatabase.execSQL(boundary.trigger)

                assertTrue(
                    "${boundary.name} submission write must fail",
                    runCatching { DriverTripFinancialStore.submit(db, tripId, values) }.isFailure,
                )
                db.openHelper.writableDatabase.execSQL("DROP TRIGGER fail_completed_financial_${boundary.name}")

                fun assertSubmissionRolledBack() {
                    val obligation = JSONObject(db.records().get(obligationId)!!.json).getJSONObject("data")
                    val draft = JSONObject(db.records().get(draftId)!!.json).getJSONObject("data")
                    assertEquals("pending", obligation.getString("status"))
                    assertFalse(obligation.has("operationId"))
                    assertEquals("in_progress", draft.getString("status"))
                    assertEquals(12500L, draft.getJSONObject("values").getLong("farePaise"))
                    assertNull(db.records().get(continuationId))
                }
                assertSubmissionRolledBack()
                db.close()
                db = databaseBuilder.build()
                assertSubmissionRolledBack()

                val submitted = DriverTripFinancialStore.submit(db, tripId, values)
                assertEquals("submitted", submitted.getJSONObject("data").getString("status"))
                assertEquals("submitted", JSONObject(db.records().get(draftId)!!.json)
                    .getJSONObject("data").getString("status"))
                val continuation = JSONObject(db.records().get(continuationId)!!.json).getJSONObject("data")
                assertEquals("pending", continuation.getString("status"))
                assertEquals("completed_ride_financials", continuation.getString("sourceKind"))
            } finally {
                db.close()
                context.deleteDatabase(databaseName)
            }
        }
    }

}
