package `in`.samtravels.app

import android.content.Context
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** End-to-end Room durability acceptance for a completed ride whose Fare is entered after End Shift. */
class DriverWorkflowPendingFareRoomAcceptanceTest {
    @Test fun pendingFareDoesNotBlockManualEndShiftAndSurvivesRoomCloseReopen() {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val databaseName = "driver-pending-fare-end-shift-acceptance.db"
        context.deleteDatabase(databaseName)
        try {
            var db = Room.databaseBuilder(context, LocalDatabase::class.java, databaseName)
                .addMigrations(LocalDatabase.MIGRATION_1_2, LocalDatabase.MIGRATION_2_3)
                .allowMainThreadQueries().build()
            val driverId = "pending-fare-driver"
            val tripId = "pending-fare-trip"
            val now = java.time.Instant.now()
            DriverWorkflowIdentityTestFixtures.seedOperatingPair(
                db, driverId, "pending-fare-person", "MH01PF1234", "pending-fare-assignment", now.toString(),
            )

            fun command(
                id: String,
                event: String,
                state: String,
                revision: Int,
                offsetSeconds: Long,
                odometer: JSONObject? = null,
            ) = JSONObject().put("schemaVersion", 1).put("workflowVersion", 2)
                .put("commandId", id).put("eventId", id).put("eventType", event)
                .put("originSurface", "native_overlay")
                .put("transitionAt", now.plusSeconds(offsetSeconds).toString())
                .put("expectedPriorState", state).put("expectedRevision", revision)
                .put("idempotencyKey", id).apply { if (odometer != null) put("odometer", odometer) }

            fun complete(
                id: String,
                event: String,
                state: String,
                revision: Int,
                offsetSeconds: Long,
                odometer: JSONObject? = null,
            ): JSONObject {
                val at = now.plusSeconds(offsetSeconds)
                DriverWorkflowStore.queue(db, command(id, event, state, revision, offsetSeconds, odometer), at)
                val gps = if (event == "shift_rotate") null else JSONObject()
                    .put("latitude", 19.076).put("longitude", 72.8777)
                    .put("horizontalAccuracyM", 8).put("fixAt", at.toString())
                    .put("provider", "wp07-room-acceptance")
                return DriverWorkflowStore.complete(db, id, gps, at.plusSeconds(1))
            }

            try {
                complete("pending-fare-shift-start", "shift_start", "idle", 0, 1,
                    JSONObject().put("schemaVersion", 1).put("readingKm", 45000))
                complete(tripId, "trip_create", "shift_active", 1, 2)
                complete("pending-fare-ride-start", "start_ride", "going_to_pickup", 2, 3)
                complete("pending-fare-ride-end", "end_ride", "trip_active", 3, 4)

                val pendingBeforeEnd = DriverTripFinancialStore.pendingObligations(db).single()
                assertEquals(tripId, pendingBeforeEnd.getJSONObject("data").getString("tripId"))
                assertEquals("completed_ride_financials", pendingBeforeEnd.getJSONObject("data").getString("kind"))
                assertEquals("pending", pendingBeforeEnd.getJSONObject("data").getString("status"))

                // The pending completed-ride Fare is deliberately left untouched.
                val ended = complete("pending-fare-shift-end", "shift_end", "shift_active", 4, 5,
                    JSONObject().put("schemaVersion", 1).put("readingKm", 45200).put("businessKm", 200))
                assertEquals("idle", ended.getString("state"))
                assertEquals(5, ended.getInt("revision"))
                assertEquals("pending-fare-shift-end", ended.getString("lastEventId"))
                assertEquals("pending", DriverTripFinancialStore.pendingObligations(db).single()
                    .getJSONObject("data").getString("status"))
                assertEquals(5, DriverWorkflowStore.listEvents(db).size)
            } finally {
                db.close()
            }

            // Reopen the same on-disk Room database: both the ended shift and Fare obligation must survive.
            db = Room.databaseBuilder(context, LocalDatabase::class.java, databaseName)
                .addMigrations(LocalDatabase.MIGRATION_1_2, LocalDatabase.MIGRATION_2_3)
                .allowMainThreadQueries().build()
            try {
                val restoredState = DriverWorkflowStore.snapshot(db)
                assertEquals("idle", restoredState.getString("state"))
                assertEquals(5, restoredState.getInt("revision"))
                assertEquals("pending-fare-shift-end", restoredState.getString("lastEventId"))
                val restoredObligation = DriverTripFinancialStore.pendingObligations(db).single()
                assertEquals(tripId, restoredObligation.getJSONObject("data").getString("tripId"))
                assertEquals("pending", restoredObligation.getJSONObject("data").getString("status"))

                DriverTripFinancialStore.ensureDraft(db, tripId)
                val zeroFare = JSONObject().put("farePaise", 0L)
                DriverTripFinancialStore.updateDraft(db, tripId, zeroFare)
                val submitted = DriverTripFinancialStore.submit(db, tripId, zeroFare)
                assertEquals("submitted", submitted.getJSONObject("data").getString("status"))
                assertEquals(0L, submitted.getJSONObject("data").getLong("farePaise"))

                // Financial finalization must not reopen, revise, or synthesize Work events.
                val afterFare = DriverWorkflowStore.snapshot(db)
                assertEquals("idle", afterFare.getString("state"))
                assertEquals(5, afterFare.getInt("revision"))
                assertEquals("pending-fare-shift-end", afterFare.getString("lastEventId"))
                assertEquals(5, DriverWorkflowStore.listEvents(db).size)
                assertTrue(DriverTripFinancialStore.pendingObligations(db).isEmpty())
                assertNotNull(db.records().get("work:trip-financial-continuation:$tripId"))
            } finally {
                db.close()
            }
        } finally {
            context.deleteDatabase(databaseName)
        }
    }
}
