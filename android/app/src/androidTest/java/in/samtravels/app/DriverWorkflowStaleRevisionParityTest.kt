package `in`.samtravels.app

import android.content.Context
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.time.Instant

@RunWith(AndroidJUnit4::class)
class DriverWorkflowStaleRevisionParityTest {
    private val db = Room.inMemoryDatabaseBuilder(
        ApplicationProvider.getApplicationContext<Context>(), LocalDatabase::class.java,
    ).allowMainThreadQueries().build()

    @After fun closeDatabase() = db.close()

    private val cases by lazy {
        val fixture = JSONObject(InstrumentationRegistry.getInstrumentation().context.assets
            .open("driver-workflow-parity-v1.json").bufferedReader().use { it.readText() })
        fixture.getJSONArray("commandTransitionCases")
    }

    private fun staleCommand(row: JSONObject): JSONObject {
        val eventType = row.getString("eventType")
        val id = "stale-revision-" + row.getString("id")
        val rotationAt = "2026-11-08T22:30:00.000Z"
        val transitionAt = if (eventType == "shift_rotate") rotationAt else "2026-11-08T10:00:00.000Z"
        val command = JSONObject()
            .put("schemaVersion", 1)
            .put("commandId", id)
            .put("eventId", id)
            .put("eventType", eventType)
            .put("originSurface", "native_overlay")
            .put("transitionAt", transitionAt)
            .put("expectedPriorState", row.getString("from"))
            .put("expectedRevision", 0)
            .put("idempotencyKey", id)
        if (row.getInt("workflowVersion") == 2) command.put("workflowVersion", 2)
        when (eventType) {
            "shift_start" -> command.put("odometer", JSONObject()
                .put("schemaVersion", 1).put("readingKm", 1000))
            "shift_end" -> command.put("odometer", JSONObject()
                .put("schemaVersion", 1).put("readingKm", 1100).put("businessKm", 100))
            "shift_rotate" -> {
                command.put("odometer", JSONObject()
                    .put("schemaVersion", 1).put("readingKm", 1100).put("businessKm", 100))
                command.put("rotation", JSONObject()
                    .put("schemaVersion", 1)
                    .put("outgoingShiftId", "stale-shift")
                    .put("outgoingShiftStartedAt", "2026-11-08T20:00:00.000Z")
                    .put("outgoingStartOdometerKm", 1000)
                    .put("boundaryAt", rotationAt))
            }
        }
        return command
    }

    @Test fun everySupportedCommandPersistsTheSameStaleRevisionConflictWithoutPartialWrites() {
        for (index in 0 until cases.length()) {
            db.clearAllTables()
            val row = cases.getJSONObject(index)
            val command = staleCommand(row)
            val transitionAt = command.getString("transitionAt")
            val projection = JSONObject()
                .put("schemaVersion", 1)
                .put("revision", 1)
                .put("state", row.getString("from"))
            db.records().put(StoredRecord(
                "driver-state", JSONObject().put("value", projection).toString(), 1, transitionAt,
            ))

            val failure = runCatching {
                DriverWorkflowStore.queue(db, command, Instant.parse(transitionAt))
            }.exceptionOrNull()

            assertEquals(row.getString("id"), "stale_revision", failure?.message)
            val current = DriverWorkflowStore.snapshot(db)
            assertEquals(1, current.getInt("revision"))
            assertEquals(row.getString("from"), current.getString("state"))
            assertTrue(DriverWorkflowStore.listPending(db).isEmpty())
            assertTrue(DriverWorkflowStore.listIntents(db).isEmpty())
            assertTrue(DriverWorkflowStore.listEvents(db).isEmpty())
            assertTrue(db.records().list().none { it.id.startsWith("driver-outbox:") })

            val conflicts = db.records().list()
                .filter { it.id.startsWith("operational-conflict:stale_revision:") }
            assertEquals(row.getString("id"), 1, conflicts.size)
            val conflict = JSONObject(conflicts.single().json).getJSONObject("data")
            assertEquals("operational_command_conflict", conflict.getString("kind"))
            assertEquals("stale_revision", conflict.getString("decision"))
            assertEquals(1, conflict.getInt("currentRevision"))
            assertEquals(row.getString("from"), conflict.getString("currentState"))
            assertTrue(conflict.getJSONArray("relatedEventIds").length() == 0)
            val incoming = conflict.getJSONObject("incomingCommand")
            assertEquals(command.getString("eventId"), incoming.getString("eventId"))
            assertEquals(command.getString("eventType"), incoming.getString("eventType"))
            assertEquals(0, incoming.getInt("expectedRevision"))
            assertEquals(row.getString("from"), incoming.getString("expectedPriorState"))
        }
    }
}
