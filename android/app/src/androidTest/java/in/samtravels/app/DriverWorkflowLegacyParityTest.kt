package `in`.samtravels.app

import android.content.Context
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.time.Instant

@RunWith(AndroidJUnit4::class)
class DriverWorkflowLegacyParityTest {
    private val db = Room.inMemoryDatabaseBuilder(
        ApplicationProvider.getApplicationContext<Context>(), LocalDatabase::class.java,
    ).allowMainThreadQueries().build()

    @After fun closeDatabase() = db.close()

    private val fixture by lazy {
        JSONObject(InstrumentationRegistry.getInstrumentation().context.assets
            .open("driver-workflow-parity-v1.json").bufferedReader().use { it.readText() })
    }

    private val transitionAt = "2026-11-08T10:00:00.000Z"
    private fun seed(state: String) {
        DriverWorkflowIdentityTestFixtures.seedOperatingPair(
            db, "legacy-driver", "legacy-person", "MH01LP1234", "legacy-assignment", transitionAt,
        )
        val driverRow = db.records().get("feature:driver-records:driver:legacy-driver")!!
        val driverEnvelope = JSONObject(driverRow.json)
        driverEnvelope.getJSONObject("data").put("selectedForWork", true)
        db.records().put(StoredRecord(driverRow.id, driverEnvelope.toString(), driverRow.schemaVersion, transitionAt))
        val projection = JSONObject().put("schemaVersion", 1).put("revision", 0).put("state", state)
        db.records().put(StoredRecord("driver-state", JSONObject().put("value", projection).toString(), 1, transitionAt))
    }

    private fun command(
        id: String,
        eventType: String,
        state: String,
        revision: Int,
    ): JSONObject = JSONObject()
        .put("schemaVersion", 1).put("commandId", id).put("eventId", id)
        .put("eventType", eventType).put("originSurface", "native_overlay")
        .put("transitionAt", transitionAt).put("expectedPriorState", state)
        .put("expectedRevision", revision).put("idempotencyKey", id)
        .apply {
            if (eventType == "trip_start") put("driverContext", JSONObject()
                .put("schemaVersion", 1).put("driverId", "legacy-driver")
                .put("assignmentId", "legacy-assignment").put("vehicleId", "feature:vehicle:MH01LP1234"))
            if (eventType in setOf("trip_create", "start_ride", "end_ride", "cancel_ride")) put("workflowVersion", 2)
        }

    private fun gps() = JSONObject().put("latitude", 19.076).put("longitude", 72.8777)
        .put("horizontalAccuracyM", 8).put("fixAt", transitionAt).put("provider", "legacy-parity-test")

    @Test fun legacyTripStartEndAndRideCancelCommitSameStateAndRevisionSequencesAsPwa() {
        val cases = fixture.getJSONArray("legacyCommandCases")
        for (index in 0 until cases.length()) {
            val row = cases.getJSONObject(index)
            seed("shift_active")
            var state = "shift_active"
            var revision = 0
            val commands = row.getJSONArray("commands")
            val expectedStates = row.getJSONArray("expectedStates")
            for (commandIndex in 0 until commands.length()) {
                val eventType = commands.getString(commandIndex)
                val id = row.getString("id") + "-" + eventType
                DriverWorkflowStore.queue(db, command(id, eventType, state, revision), Instant.parse(transitionAt))
                val priorState = state
                val next = DriverWorkflowStore.complete(db, id, gps(), Instant.parse(transitionAt))
                val expected = (0 until fixture.getJSONArray("commandTransitionCases").length())
                    .map { fixture.getJSONArray("commandTransitionCases").getJSONObject(it) }
                    .first { it.getString("eventType") == eventType }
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
                assertEquals("driver-state:$revision", outbox.getString("id"))
                assertEquals(id, outbox.getString("eventId"))
                assertEquals(revision, outbox.getInt("revision"))
                assertEquals("logbook.work-driver-events.v1", outbox.getString("integrationId"))
                assertEquals("work.driver-event-committed", outbox.getString("eventName"))
                assertTrue(!outbox.getBoolean("delivered"))
            }
            assertEquals(row.getString("id"), row.getInt("expectedRevision"), revision)
            assertEquals(2, db.logBookEvents().list().size)
            assertEquals(2, db.records().list().count { it.id.startsWith("driver-outbox:") })
            db.clearAllTables()
        }
    }

    @Test fun invalidLegacyAndV2TransitionsAreRejectedBeforeDurableIntentOrEventWrites() {
        val cases = fixture.getJSONArray("invalidTransitionCases")
        for (index in 0 until cases.length()) {
            val row = cases.getJSONObject(index)
            val state = row.getString("from")
            seed(state)
            val id = "invalid-" + row.getString("id")
            val eventType = row.getString("eventType")
            val failure = runCatching {
                DriverWorkflowStore.queue(db, command(id, eventType, state, 0), Instant.parse(transitionAt))
            }.exceptionOrNull()
            assertEquals(row.getString("id"), "invalid_transition", failure?.message)
            assertEquals(state, DriverWorkflowStore.snapshot(db).getString("state"))
            assertEquals(0, DriverWorkflowStore.snapshot(db).getInt("revision"))
            assertNull(db.records().get("driver-intent:$id"))
            assertTrue(db.logBookEvents().list().isEmpty())
            assertTrue(db.records().list().none { it.id.startsWith("driver-outbox:") })
            db.clearAllTables()
        }
    }
}
