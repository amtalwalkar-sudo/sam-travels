package `in`.samtravels.app

import android.content.Context
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.json.JSONObject
import org.junit.Test
import org.junit.runner.RunWith
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import java.time.Instant

@RunWith(AndroidJUnit4::class)
class OperationalBoundaryRotationRecoveryTest {
    @Test fun confirmedRotationAfterDowntimeSurvivesRoomReopenAndRecordedReplayExactlyOnce() {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val databaseName = "operational-boundary-confirmed-rotation.db"
        context.deleteDatabase(databaseName)
        val builder = Room.databaseBuilder(context, LocalDatabase::class.java, databaseName).allowMainThreadQueries()
        var db = builder.build()
        val shiftStartedAt = "2026-11-08T20:00:00.000Z"
        val boundaryAt = "2026-11-08T22:30:00.000Z"
        val rotationAt = "2026-11-08T22:35:00.000Z"
        val vehicleId = "feature:vehicle:MH01OR1234"

        fun command(
            id: String, eventType: String, state: String, revision: Int, at: String,
            odometer: JSONObject, rotation: JSONObject? = null,
        ) = JSONObject().put("schemaVersion", 1).put("workflowVersion", 2)
            .put("commandId", id).put("eventId", id).put("eventType", eventType)
            .put("originSurface", "native_overlay").put("transitionAt", at)
            .put("expectedPriorState", state).put("expectedRevision", revision)
            .put("idempotencyKey", id).put("odometer", odometer).apply {
                if (rotation != null) put("rotation", rotation)
            }

        fun gps(at: String) = JSONObject().put("latitude", 19.076).put("longitude", 72.8777)
            .put("horizontalAccuracyM", 8.0).put("fixAt", at).put("provider", "boundary-rotation-recovery")

        try {
            DriverWorkflowIdentityTestFixtures.seedOperatingPair(
                db, "boundary-rotation-driver", "boundary-rotation-person",
                "MH01OR1234", "boundary-rotation-assignment", shiftStartedAt,
            )
            val startId = "boundary-recovery-shift-start"
            DriverWorkflowStore.queue(
                db, command(startId, "shift_start", "idle", 0, shiftStartedAt,
                    JSONObject().put("schemaVersion", 1).put("readingKm", 1000)),
                Instant.parse(shiftStartedAt),
            )
            DriverWorkflowStore.complete(db, startId, gps(shiftStartedAt), Instant.parse(shiftStartedAt))
            db.close()

            // The app is unavailable across 04:00; the deterministic boundary is recomputed on reopen.
            db = builder.build()
            val rotationId = "boundary-recovery-confirmed-rotation"
            val rotation = JSONObject().put("schemaVersion", 1).put("outgoingShiftId", startId)
                .put("outgoingShiftStartedAt", shiftStartedAt).put("outgoingStartOdometerKm", 1000)
                .put("boundaryAt", boundaryAt)
            val rotateCommand = command(
                rotationId, "shift_rotate", "shift_active", 1, rotationAt,
                JSONObject().put("schemaVersion", 1).put("readingKm", 1100).put("businessKm", 100),
                rotation,
            )
            DriverWorkflowStore.queue(db, rotateCommand, Instant.parse(rotationAt))
            val rotated = DriverWorkflowStore.complete(db, rotationId, gps(rotationAt), Instant.parse(rotationAt))
            assertEquals("shift_active", rotated.getString("state"))
            assertEquals(2, rotated.getInt("revision"))
            assertEquals(rotationId, rotated.getString("shiftId"))
            assertEquals(boundaryAt, rotated.getString("shiftStartedAt"))
            assertEquals(1100L, rotated.getLong("shiftStartOdometerKm"))

            val dailyId = "work:daily-business-km:" + java.net.URLEncoder.encode(vehicleId, "UTF-8") + ":2026-11-08"
            val dailyRow = db.records().get(dailyId)
            assertNotNull(dailyRow)
            val daily = JSONObject(dailyRow!!.json).getJSONObject("data")
            assertEquals(100L, daily.getLong("totalBusinessKm"))
            assertEquals(0L, daily.getLong("unallocatedBusinessKm"))
            assertEquals(1, daily.getJSONArray("entries").length())
            assertEquals(boundaryAt, daily.getJSONArray("entries").getJSONObject(0).getString("shiftEndedAt"))
            assertEquals(rotationId, daily.getJSONArray("entries").getJSONObject(0).getString("shiftEndEventId"))

            db.close()
            db = builder.build()
            val replayed = DriverWorkflowStore.complete(
                db, rotationId, gps(rotationAt), Instant.parse("2026-11-08T22:36:00.000Z"),
            )
            assertEquals(2, replayed.getInt("revision"))
            assertEquals(rotationId, replayed.getString("shiftId"))
            assertEquals(2, DriverWorkflowStore.listEvents(db).size)
            assertEquals(2, db.records().list().count { it.id.startsWith("driver-outbox:") })
            val replayedDaily = JSONObject(db.records().get(dailyId)!!.json).getJSONObject("data")
            assertEquals(100L, replayedDaily.getLong("totalBusinessKm"))
            assertEquals(1, replayedDaily.getJSONArray("entries").length())
        } finally {
            db.close()
            context.deleteDatabase(databaseName)
        }
    }
}
