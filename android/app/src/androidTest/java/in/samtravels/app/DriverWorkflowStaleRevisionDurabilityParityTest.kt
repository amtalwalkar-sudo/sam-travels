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
class DriverWorkflowStaleRevisionDurabilityParityTest {
    private val context = ApplicationProvider.getApplicationContext<Context>()
    private val databaseName = "driver-workflow-stale-revision-durability.db"
    private val builder = Room.databaseBuilder(context, LocalDatabase::class.java, databaseName)
        .addMigrations(LocalDatabase.MIGRATION_1_2, LocalDatabase.MIGRATION_2_3)
        .allowMainThreadQueries()
    private lateinit var db: LocalDatabase

    @After fun cleanup() {
        if (::db.isInitialized && db.isOpen) db.close()
        context.deleteDatabase(databaseName)
    }

    private fun cases() = JSONObject(
        InstrumentationRegistry.getInstrumentation().context.assets
            .open("driver-workflow-parity-v1.json").bufferedReader().use { it.readText() },
    ).getJSONArray("commandTransitionCases")

    private fun staleCommand(row: JSONObject): JSONObject {
        val eventType = row.getString("eventType")
        val id = "stale-revision-durable-" + row.getString("id")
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

    private fun assertDurableConflict(row: JSONObject, command: JSONObject) {
        val current = DriverWorkflowStore.snapshot(db)
        assertEquals(1, current.getInt("revision"))
        assertEquals(row.getString("from"), current.getString("state"))
        assertTrue(DriverWorkflowStore.listPending(db).isEmpty())
        assertTrue(DriverWorkflowStore.listIntents(db).isEmpty())
        assertTrue(DriverWorkflowStore.listEvents(db).isEmpty())
        assertTrue(db.records().list().none { it.id.startsWith("driver-outbox:") })

        val conflicts = db.records().list()
            .filter { it.id.startsWith("operational-conflict:stale_revision:") }
        assertEquals(1, conflicts.size)
        val conflict = JSONObject(conflicts.single().json).getJSONObject("data")
        assertEquals("operational_command_conflict", conflict.getString("kind"))
        assertEquals("stale_revision", conflict.getString("decision"))
        assertEquals(1, conflict.getInt("currentRevision"))
        assertEquals(row.getString("from"), conflict.getString("currentState"))
        assertEquals(0, conflict.getJSONArray("relatedEventIds").length())
        val incoming = conflict.getJSONObject("incomingCommand")
        assertEquals(command.getString("eventId"), incoming.getString("eventId"))
        assertEquals(command.getString("eventType"), incoming.getString("eventType"))
        assertEquals(0, incoming.getInt("expectedRevision"))
        assertEquals(row.getString("from"), incoming.getString("expectedPriorState"))
    }

    @Test fun allTenStaleRevisionConflictsSurviveRoomCloseAndReopenWithoutPartialWrites() {
        context.deleteDatabase(databaseName)
        db = builder.build()
        val commandCases = cases()
        for (index in 0 until commandCases.length()) {
            if (db.isOpen) db.close()
            context.deleteDatabase(databaseName)
            db = builder.build()

            val row = commandCases.getJSONObject(index)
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
            assertEquals("stale_revision", failure?.message)
            assertDurableConflict(row, command)

            db.close()
            db = builder.build()
            assertDurableConflict(row, command)
        }
    }
}
