package `in`.samtravels.app

import android.content.Context
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class WorkDailyBusinessKilometreBackupTest {
    @Before fun ensureAllFeatureParticipants() {
        NativeBusinessSettingsBackup.ensureRegistered(); NativeVehicleBackup.ensureRegistered()
        NativeDriverRecordsBackup.ensureRegistered(); NativeComplianceBackup.ensureRegistered()
        NativeMaintenanceBackup.ensureRegistered(); NativeFinanceBackup.ensureRegistered()
        NativeBusinessExpensesBackup.ensureRegistered(); NativePerformanceBackup.ensureRegistered()
    }

    @Test fun dailyWorkDistanceBackupMustReconcileWithSourceEvents() {
        val vehicleId = "feature:vehicle:MH01AB1234"
        val startAt = "2026-11-08T10:00:00.000Z"
        val endAt = "2026-11-08T11:00:00.000Z"
        fun event(id: String, eventType: String, at: String, revision: Int, priorState: String, odometer: JSONObject, driverContext: JSONObject? = null): JSONObject {
            val command = JSONObject().put("schemaVersion", 1).put("workflowVersion", 2)
                .put("commandId", id).put("eventId", id).put("eventType", eventType)
                .put("originSurface", "pwa").put("transitionAt", at).put("expectedPriorState", priorState)
                .put("expectedRevision", revision - 1).put("idempotencyKey", id).put("odometer", odometer)
            if (driverContext != null) command.put("driverContext", driverContext)
            return JSONObject().put("eventId", id).put("command", command)
                .put("gps", JSONObject().put("latitude", 19.076).put("longitude", 72.8777)
                    .put("horizontalAccuracyM", 8).put("fixAt", at).put("provider", "backup-test"))
                .put("committedAt", at).put("revision", revision)
        }
        val startEvent = event("shift-start", "shift_start", startAt, 1, "idle",
            JSONObject().put("schemaVersion", 1).put("readingKm", 500),
            JSONObject().put("schemaVersion", 1).put("driverId", "driver-1")
                .put("assignmentId", "assignment-1").put("vehicleId", vehicleId)
                .put("selectionRevision", 1).put("driverRevision", 1).put("vehicleRevision", 1).put("assignmentRevision", 1))
        val endEvent = event("shift-end", "shift_end", endAt, 2, "shift_active",
            JSONObject().put("schemaVersion", 1).put("readingKm", 600).put("businessKm", 100))
        val dailyId = "work:daily-business-km:" + java.net.URLEncoder.encode(vehicleId, "UTF-8") + ":2026-11-08"
        val dailyEnvelope = JSONObject().put("id", dailyId).put("schemaVersion", 1)
            .put("createdAt", endAt).put("updatedAt", endAt).put("source", "integration").put("revision", 1)
            .put("data", JSONObject().put("schemaVersion", 1).put("kind", "daily_business_kilometres")
                .put("sourceEventContractVersion", 1).put("vehicleId", vehicleId).put("operationalDate", "2026-11-08")
                .put("entries", org.json.JSONArray().put(JSONObject().put("shiftId", "shift-start")
                    .put("shiftStartEventId", "shift-start").put("shiftEndEventId", "shift-end")
                    .put("shiftStartedAt", startAt).put("shiftEndedAt", endAt)
                    .put("startOdometerKm", 500).put("endOdometerKm", 600)
                    .put("businessKm", 100).put("personalKm", 0).put("allocationStatus", "allocated")))
                .put("totalBusinessKm", 100).put("unallocatedBusinessKm", 0))
        fun row(id: String, payload: JSONObject, participant: String) = JSONObject()
            .put("id", id).put("json", payload.toString()).put("schemaVersion", 1)
            .put("updatedAt", endAt).put("participantId", participant)
        val valid = JSONArray().put(row(dailyId, dailyEnvelope, "platform-records"))
            .put(row("shift-start", startEvent, "logbook-events"))
            .put(row("shift-end", endEvent, "logbook-events"))
        NativeBackupCoverage.validateBusinessRecords(valid)
        val context = ApplicationProvider.getApplicationContext<Context>()
        val database = Room.inMemoryDatabaseBuilder(context, LocalDatabase::class.java)
            .allowMainThreadQueries().build()
        try {
            NativeBackupCoverage.replaceBusinessRecords(database, valid)
            val restored = JSONObject(database.records().get(dailyId)!!.json).getJSONObject("data")
            assertEquals(100L, restored.getLong("totalBusinessKm"))
            assertEquals(2, database.logBookEvents().list().size)
        } finally { database.close() }

        val mismatched = JSONArray().put(row(dailyId,
            JSONObject(dailyEnvelope.toString()).apply {
                getJSONObject("data").getJSONArray("entries").getJSONObject(0).put("businessKm", 99)
            }, "platform-records"))
            .put(row("shift-start", startEvent, "logbook-events"))
            .put(row("shift-end", endEvent, "logbook-events"))
        org.junit.Assert.assertThrows(IllegalArgumentException::class.java) {
            NativeBackupCoverage.validateBusinessRecords(mismatched)
        }
    }
}
