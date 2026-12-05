package `in`.samtravels.app

import android.content.Context
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Test

class FuelHistoricalRoomParityTest {
    @Test fun roomBackupRestorePreservesTheCanonicalFuelAndWorkProjectionInputs() {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val fixture = InstrumentationRegistry.getInstrumentation().context.assets
            .open("fuel-historical-projection-v1.json")
            .bufferedReader().use { JSONObject(it.readText()) }
        val records = fixture.getJSONArray("records")
        val expected = fixture.getJSONObject("expected")
        val db = Room.inMemoryDatabaseBuilder(context, LocalDatabase::class.java)
            .allowMainThreadQueries().build()
        val owners = listOf(
            NativeVehicleBackup.register(),
            NativeBusinessExpensesBackup.register(),
            NativePerformanceBackup.register(),
        )
        try {
            for (index in 0 until records.length()) {
                val source = records.getJSONObject(index)
                RecordEnvelopeContract.validate(source)
                db.records().put(StoredRecord(
                    source.getString("id"), source.toString(),
                    source.getInt("schemaVersion"), source.getString("updatedAt"),
                ))
            }
            val snapshot = NativeBackupCoverage.exportBusinessRecords(db) { false }
            NativeBackupCoverage.validateBusinessRecords(snapshot, requireExplicitOwnerTags = true)
            NativeBackupCoverage.replaceBusinessRecords(db, JSONArray())
            NativeBackupCoverage.replaceBusinessRecords(db, snapshot)

            val restored = mutableMapOf<String, JSONObject>()
            for (index in 0 until records.length()) {
                val source = records.getJSONObject(index)
                val id = source.getString("id")
                val roomRow = db.records().get(id)
                assertNotNull("Room backup restore lost $id", roomRow)
                val envelope = JSONObject(roomRow!!.json)
                assertEquals(source.getInt("revision"), envelope.getInt("revision"))
                assertEquals(source.getJSONObject("data").toString(), envelope.getJSONObject("data").toString())
                restored[id] = envelope
            }

            val purchaseIds = expected.getJSONArray("sourcePurchaseIds")
            val purchaseRevisions = expected.getJSONArray("sourcePurchaseRevisions")
            for (index in 0 until purchaseIds.length()) {
                val purchase = restored[purchaseIds.getString(index)]
                    ?: throw AssertionError("missing restored Fuel purchase")
                assertEquals(purchaseRevisions.getInt(index), purchase.getInt("revision"))
            }
            val dailyId = expected.getString("dailyBusinessKmRecordId")
            val daily = restored[dailyId] ?: throw AssertionError("missing restored Work daily-distance record")
            assertEquals(expected.getInt("dailyBusinessKmRevision"), daily.getInt("revision"))
            val dailyData = daily.getJSONObject("data")
            assertEquals(expected.getInt("businessKm"), dailyData.getInt("totalBusinessKm"))
            assertEquals(0, dailyData.getInt("unallocatedBusinessKm"))
            val shift = dailyData.getJSONArray("entries").getJSONObject(0)
            val shiftEvents = expected.getJSONArray("shiftEventIds")
            assertEquals(shiftEvents.getString(0), shift.getString("shiftStartEventId"))
            assertEquals(shiftEvents.getString(1), shift.getString("shiftEndEventId"))
        } finally {
            owners.asReversed().forEach { it.close() }
            db.close()
        }
    }
}
