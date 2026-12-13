package `in`.samtravels.app

import android.content.Context
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.time.Instant

@RunWith(AndroidJUnit4::class)
class DriverWorkflowLegacyRecoveryParityTest {
    private val transitionBase = Instant.now()

    private fun seed(db: LocalDatabase, state: String, at: String) {
        DriverWorkflowIdentityTestFixtures.seedOperatingPair(
            db, "legacy-driver", "legacy-person", "MH01LP1234", "legacy-assignment", at,
        )
        val driverRow = db.records().get("feature:driver-records:driver:legacy-driver")!!
        val driverEnvelope = JSONObject(driverRow.json)
        driverEnvelope.getJSONObject("data").put("selectedForWork", true)
        db.records().put(StoredRecord(driverRow.id, driverEnvelope.toString(), driverRow.schemaVersion, at))
        val projection = JSONObject().put("schemaVersion", 1).put("revision", 0).put("state", state)
        db.records().put(StoredRecord("driver-state", JSONObject().put("value", projection).toString(), 1, at))
    }

    private fun command(id: String, eventType: String, state: String, revision: Int, at: String): JSONObject =
        JSONObject()
            .put("schemaVersion", 1).put("commandId", id).put("eventId", id)
            .put("eventType", eventType).put("originSurface", "native_overlay")
            .put("transitionAt", at).put("expectedPriorState", state)
            .put("expectedRevision", revision).put("idempotencyKey", id)
            .apply {
                if (eventType == "trip_start") put("driverContext", JSONObject()
                    .put("schemaVersion", 1).put("driverId", "legacy-driver")
                    .put("assignmentId", "legacy-assignment")
                    .put("vehicleId", "feature:vehicle:MH01LP1234"))
            }

    private fun gps(at: String) = JSONObject()
        .put("latitude", 19.076).put("longitude", 72.8777)
        .put("horizontalAccuracyM", 8.0).put("fixAt", at)
        .put("provider", "legacy-retry-parity-test")

    @Test fun bothLegacyTerminalAliasesRecoverAndRetryAfterRoomReopenWithPwaParity() {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val fixture = JSONObject(InstrumentationRegistry.getInstrumentation().context.assets
            .open("driver-workflow-parity-v1.json").bufferedReader().use { it.readText() })
        val cases = fixture.getJSONArray("legacyCommandCases")

        for (caseIndex in 0 until cases.length()) {
            val row = cases.getJSONObject(caseIndex)
            val databaseName = "driver-workflow-legacy-retry-$caseIndex.db"
            context.deleteDatabase(databaseName)
            val builder = Room.databaseBuilder(context, LocalDatabase::class.java, databaseName)
                .addMigrations(LocalDatabase.MIGRATION_1_2, LocalDatabase.MIGRATION_2_3)
                .allowMainThreadQueries()
            var db = builder.build()
            try {
                val seededAt = transitionBase.minusSeconds(5).toString()
                seed(db, "shift_active", seededAt)
                var state = "shift_active"
                var revision = 0
                val commands = row.getJSONArray("commands")

                for (commandIndex in 0 until commands.length()) {
                    val eventType = commands.getString(commandIndex)
                    val id = row.getString("id") + "-retry-" + eventType
                    val transitionAt = transitionBase.plusMillis(commandIndex.toLong() * 250L).toString()
                    DriverWorkflowStore.queue(
                        db, command(id, eventType, state, revision, transitionAt), Instant.parse(transitionAt),
                    )
                    DriverWorkflowStore.markNeedsAttention(db, id, "location_unavailable")
                    db.close()
                    db = builder.build()

                    val pending = DriverWorkflowStore.listPending(db).single {
                        it.getJSONObject("command").getString("eventId") == id
                    }
                    assertEquals("needs_attention", pending.getString("status"))
                    assertEquals("location_unavailable", pending.getString("reason"))

                    val resumed = DriverWorkflowStore.reactivate(db, id)
                    assertEquals("pending_location", resumed.getString("status"))
                    val next = DriverWorkflowStore.complete(db, id, gps(transitionAt), Instant.now())
                    val expected = (0 until fixture.getJSONArray("commandTransitionCases").length())
                        .map { fixture.getJSONArray("commandTransitionCases").getJSONObject(it) }
                        .first { it.getString("eventType") == eventType }
                    val priorState = state
                    state = next.getString("state")
                    revision = next.getInt("revision")
                    assertEquals(row.getString("id") + ":" + eventType, expected.getString("to"), state)
                    assertEquals(expected.getString("from"), priorState)
                    val event = DriverWorkflowStore.listEvents(db).single { it.optString("eventId") == id }
                    val committedCommand = event.getJSONObject("command")
                    assertEquals(expected.getString("from"), committedCommand.getString("expectedPriorState"))
                    assertEquals(expected.getInt("workflowVersion"), committedCommand.optInt("workflowVersion", 1))
                    assertEquals(revision, event.getInt("revision"))
                    assertEquals(committedCommand.getInt("expectedRevision") + 1, revision)
                    val outboxRow = db.records().get("driver-outbox:$revision")
                        ?: throw AssertionError("missing_driver_outbox:$revision")
                    val outbox = JSONObject(outboxRow.json)
                    assertEquals(id, outbox.getString("eventId"))
                    assertEquals(revision, outbox.getInt("revision"))
                    assertEquals("logbook.work-driver-events.v1", outbox.getString("integrationId"))
                    assertEquals("work.driver-event-committed", outbox.getString("eventName"))
                    assertTrue(!outbox.getBoolean("delivered"))
                }

                assertEquals(row.getString("id"), row.getInt("expectedRevision"), revision)
                assertEquals(2, DriverWorkflowStore.listEvents(db).size)
                assertEquals(2, db.records().list().count { it.id.startsWith("driver-outbox:") })
            } finally {
                db.close()
                context.deleteDatabase(databaseName)
            }
        }
    }
}
