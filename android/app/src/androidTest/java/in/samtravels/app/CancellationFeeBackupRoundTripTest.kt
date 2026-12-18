package `in`.samtravels.app

import android.content.Context
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class CancellationFeeBackupRoundTripTest {
    @Test fun cancellationFeeBackupRoundTrip() {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val database = Room.inMemoryDatabaseBuilder(context, LocalDatabase::class.java)
            .allowMainThreadQueries().build()
        try {
            val now = "2026-11-10T04:00:00.000Z"
            val cancellationContext = JSONObject("""{"schemaVersion":1,"shiftId":"test-shift","driverId":"test-driver","assignmentId":"test-assignment","vehicleId":"feature:vehicle:test","operationalDate":"2026-11-14"}""")
            DriverCancellationFeeStore.createPendingObligation(database, "cancelled-trip-1", "cancel-event-1", now, cancellationContext)
            fun sourceEvent(id: String, type: String, revision: Int, prior: String, context: JSONObject? = null) {
                val command = JSONObject().put("schemaVersion", 1).put("workflowVersion", 2)
                    .put("commandId", id).put("eventId", id).put("eventType", type)
                    .put("originSurface", "pwa").put("transitionAt", now)
                    .put("expectedPriorState", prior).put("expectedRevision", revision - 1)
                    .put("idempotencyKey", id)
                context?.let { command.put("tripContext", JSONObject(it.toString())) }
                val gps = JSONObject().put("latitude", 19.076).put("longitude", 72.8777)
                    .put("horizontalAccuracyM", 8).put("provider", "backup-test").put("fixAt", now)
                val event = JSONObject().put("eventId", id).put("revision", revision)
                    .put("committedAt", now).put("command", command).put("gps", gps)
                database.logBookEvents().put(LogBookEventRecord(id, event.toString(), 1, now))
            }
            sourceEvent("cancelled-trip-1", "trip_create", 1, "shift_active", cancellationContext)
            sourceEvent("cancel-event-1", "cancel_ride", 2, "going_to_pickup")
            DriverCancellationFeeStore.ensureCancellationFeeDraft(database, "cancelled-trip-1")
            DriverCancellationFeeStore.updateCancellationFeeDraft(database, "cancelled-trip-1", 0L)

            val exported = NativeBackupCoverage.exportBusinessRecords(database, NativeBackupRecovery::isInternalRecord)
            NativeBackupCoverage.validateBusinessRecords(exported)
            val obligationId = "work:trip-financial-obligation:cancelled-trip-1"
            val draftId = "__sam_travels_form_working_copy__:work.trip-cancellation-fee:cancelled-trip-1"
            val rows = (0 until exported.length()).map { exported.getJSONObject(it) }
            assertTrue(rows.any { it.optString("id") == obligationId })
            assertTrue(rows.any { it.optString("id") == draftId })

            NativeBackupCoverage.replaceBusinessRecords(database, JSONArray())
            assertTrue(database.records().get(obligationId) == null)
            assertTrue(database.records().get(draftId) == null)
            NativeBackupCoverage.replaceBusinessRecords(database, exported)

            val restoredObligation = JSONObject(database.records().get(obligationId)!!.json)
            assertEquals("pending", restoredObligation.getJSONObject("data").getString("status"))
            val restoredDraft = JSONObject(database.records().get(draftId)!!.json).getJSONObject("data")
            assertEquals("work.trip-cancellation-fee", restoredDraft.getString("formId"))
            assertEquals(0L, restoredDraft.getJSONObject("values").getLong("cancellationFeePaise"))
            assertEquals("in_progress", restoredDraft.getString("status"))
        } finally { database.close() }
    }
}
