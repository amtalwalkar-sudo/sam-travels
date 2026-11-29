package `in`.samtravels.app

import android.content.Context
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import androidx.test.ext.junit.runners.AndroidJUnit4

@RunWith(AndroidJUnit4::class)
class NativeBackupHeadlessSnapshotRegistrationTest {
    @Test fun headlessSnapshotBuildRegistersOwnersFromAnEmptyProcessRegistry() {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val database = Room.inMemoryDatabaseBuilder(context, LocalDatabase::class.java)
            .allowMainThreadQueries().build()
        try {
            // The class-level @Before deliberately registers owners for the other
            // tests. Clear all process-local feature registries here to model a
            // WorkManager process that has not created MainActivity.
            NativeBackupCoverage.dynamicFeatureParticipants.clear()
            NativeBackupCoverage.dynamicFeatureRecordPrefixes.clear()
            NativeBackupCoverage.dynamicFeatureRelationshipValidators.clear()
            assertEquals(setOf("platform-records", "work-driver-state", "logbook-events"),
                NativeBackupCoverage.registeredParticipantIds())

            database.logBookEvents().put(LogBookEventRecord(
                "headless-fresh-process-event",
                """{"eventId":"headless-fresh-process-event","kind":"trip_completed"}""",
                1,
                "2026-11-10T04:00:00.000Z",
            ))
            var bundle: NativeSnapshotBundle? = null
            database.runInTransaction {
                bundle = NativeSnapshotBuilder.build(
                    database, NativeBackupRecovery::isInternalRecord, "test-version", "2026-11-10T04:01:00.000Z",
                )
            }
            val result = bundle ?: error("snapshot_bundle_missing")
            assertEquals(setOf(
                "platform-records", "work-driver-state", "logbook-events",
                "business-settings-records", "vehicle-records", "driver-records",
                "compliance-records", "maintenance-records", "finance-records",
                "finance-payment-records", "finance-prepayment-records",
                "business-expenses-records", "performance-records",
            ), NativeBackupCoverage.registeredParticipantIds())
            val canonicalOwners = (0 until result.manifest.getJSONArray("participants").length())
                .map { result.manifest.getJSONArray("participants").getJSONObject(it).getString("id") }.toSet()
            assertEquals(setOf(
                "platform-records", "work-driver-state", "logbook-events",
                "business-settings-records", "vehicle-records", "driver-records",
                "compliance-records", "maintenance-records", "finance-records",
                "business-expenses-records", "performance-records",
            ), canonicalOwners)
            val records = result.snapshot.getJSONArray("records")
            val logBookRow = (0 until records.length()).map { records.getJSONObject(it) }
                .single { it.optString("id") == "headless-fresh-process-event" }
            assertEquals("logbook-events", logBookRow.getString("participantId"))
        } finally {
            // Restore the test process registry so subsequent instrumentation
            // methods retain the same fixture setup as their @Before contract.
            ensureAllNativeFeatureBackupParticipantsRegistered()
            database.close()
        }
    }
}
