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
class DriverWorkflowSideRecordAtomicFailureTest {
    private fun runFailureCase(eventType: String, initialState: String, revision: Int) {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val databaseName = "driver-workflow-side-record-$eventType.db"
        context.deleteDatabase(databaseName)
        val builder = Room.databaseBuilder(context, LocalDatabase::class.java, databaseName)
            .addMigrations(LocalDatabase.MIGRATION_1_2, LocalDatabase.MIGRATION_2_3)
            .allowMainThreadQueries()
        var db = builder.build()
        val at = Instant.now().minusSeconds(2)
        val now = at.toString()
        val driverId = "side-record-driver"
        val assignmentId = "side-record-assignment"
        val vehicleId = "feature:vehicle:ATOMIC123"
        val shiftId = "side-record-shift"
        val tripId = "side-record-trip"
        val eventId = "side-record-$eventType"
        val contextSnapshot = JSONObject()
            .put("schemaVersion", 1).put("driverId", driverId)
            .put("assignmentId", assignmentId).put("vehicleId", vehicleId)
            .put("selectionRevision", 1).put("driverRevision", 1)
            .put("vehicleRevision", 1).put("assignmentRevision", 1)
        val tripSnapshot = JSONObject()
            .put("schemaVersion", 1).put("shiftId", shiftId).put("driverId", driverId)
            .put("assignmentId", assignmentId).put("vehicleId", vehicleId)
            .put("operationalDate", DriverWorkflowStore.operationalDateAt(now))
        val sideRecordId = when (eventType) {
            "end_ride", "cancel_ride" -> "work:trip-financial-obligation:$tripId"
            "shift_end" -> "work:daily-business-km:" + URLEncoder.encode(vehicleId, "UTF-8") +
                ":" + DriverWorkflowStore.operationalDateAt(at.minusSeconds(3600).toString())
            else -> error("unsupported_test_event")
        }
        val triggerName = "fail_side_record_$eventType"

        try {
            DriverWorkflowIdentityTestFixtures.seedOperatingPair(
                db, driverId, "side-record-person", "ATOMIC123", assignmentId, now,
            )
            val selectedRow = db.records().get("work:selected-driver")!!
            val selectedEnvelope = JSONObject(selectedRow.json)
            selectedEnvelope.getJSONObject("data").put("lockedShiftId", shiftId)
            db.records().put(StoredRecord(
                selectedRow.id, selectedEnvelope.toString(), selectedRow.schemaVersion, now,
            ))

            val state = JSONObject()
                .put("schemaVersion", 1).put("revision", revision).put("state", initialState)
                .put("shiftId", shiftId).put("shiftStartedAt", at.minusSeconds(3600).toString())
                .put("shiftStartOdometerKm", 45000).put("lastConfirmedOdometerKm", 45000)
                .put("shiftContext", contextSnapshot)
            if (eventType != "shift_end") {
                state.put("activeTripId", tripId).put("tripContext", tripSnapshot)
            }
            if (eventType == "end_ride") state.put("tripStartedAt", at.minusSeconds(60).toString())
            db.records().put(StoredRecord(
                "driver-state", JSONObject().put("value", state).toString(), 1, now,
            ))

            val command = JSONObject()
                .put("schemaVersion", 1).put("workflowVersion", 2)
                .put("commandId", eventId).put("eventId", eventId).put("eventType", eventType)
                .put("originSurface", "native_overlay").put("transitionAt", now)
                .put("expectedPriorState", initialState).put("expectedRevision", revision)
                .put("idempotencyKey", eventId)
            if (eventType == "shift_end") {
                command.put("odometer", JSONObject().put("schemaVersion", 1)
                    .put("readingKm", 45100).put("businessKm", 100))
            }
            DriverWorkflowStore.queue(db, command, at)
            db.openHelper.writableDatabase.execSQL(
                "CREATE TRIGGER $triggerName BEFORE INSERT ON records WHEN NEW.id = '$sideRecordId' " +
                    "BEGIN SELECT RAISE(ABORT, 'injected_side_record_write_failure'); END",
            )

            val failure = runCatching {
                DriverWorkflowStore.complete(
                    db, eventId,
                    JSONObject().put("latitude", 19.076).put("longitude", 72.8777)
                        .put("horizontalAccuracyM", 8.0).put("fixAt", now)
                        .put("provider", "android-side-record-atomicity"),
                    at.plusSeconds(1),
                )
            }.exceptionOrNull()
            assertTrue("$eventType side-record write must fail", failure != null)
            db.openHelper.writableDatabase.execSQL("DROP TRIGGER $triggerName")

            fun assertRolledBack() {
                assertEquals(initialState, DriverWorkflowStore.snapshot(db).getString("state"))
                assertEquals(revision, DriverWorkflowStore.snapshot(db).getInt("revision"))
                assertTrue(DriverWorkflowStore.listEvents(db).isEmpty())
                assertEquals(
                    "pending_location",
                    JSONObject(db.records().get("driver-intent:$eventId")!!.json).getString("status"),
                )
                assertNull(db.records().get(sideRecordId))
                assertTrue(db.records().list().none { it.id.startsWith("driver-outbox:") })
                if (eventType == "shift_end") {
                    assertEquals(
                        shiftId,
                        JSONObject(db.records().get("work:selected-driver")!!.json)
                            .getJSONObject("data").getString("lockedShiftId"),
                    )
                }
            }
            assertRolledBack()
            db.close()
            db = builder.build()
            assertRolledBack()
        } finally {
            db.close()
            context.deleteDatabase(databaseName)
        }
    }

    @Test fun completedRideObligationFailureRollsBackRoomTransitionAcrossReopen() =
        runFailureCase("end_ride", "trip_active", 4)

    @Test fun cancellationFeeObligationFailureRollsBackRoomTransitionAcrossReopen() =
        runFailureCase("cancel_ride", "going_to_pickup", 5)

    @Test fun dailyDistanceProjectionFailureRollsBackRoomShiftEndAcrossReopen() =
        runFailureCase("shift_end", "shift_active", 6)
}
