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
            database.logBookEvents().put(LogBookEventRecord(
                "cancel-event-1",
                JSONObject().put("eventId", "cancel-event-1").put("revision", 2)
                    .put("command", JSONObject().put("eventId", "cancel-event-1").put("eventType", "cancel_ride"))
                    .toString(), 1, now,
            ))
            database.logBookEvents().put(LogBookEventRecord(
                "cancelled-trip-1",
                JSONObject().put("eventId", "cancelled-trip-1").put("revision", 1)
                    .put("command", JSONObject().put("eventId", "cancelled-trip-1").put("eventType", "trip_create")
                        .put("tripContext", cancellationContext))
                    .toString(), 1, now,
            ))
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
