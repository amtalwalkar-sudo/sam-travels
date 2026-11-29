package `in`.samtravels.app

import android.content.Context
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Test
import java.time.Instant

class DriverWorkflowConflictEvidenceTest {
    @Test fun competingConflictEvidenceSurvivesRoomBackupRestoreAndReopen() {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val databaseName = "driver-workflow-conflict-evidence.db"
        context.deleteDatabase(databaseName)
        val first = Room.databaseBuilder(context, LocalDatabase::class.java, databaseName)
            .allowMainThreadQueries().build()
        val at = Instant.now()
        fun queuedCommand(id: String, surface: String) = JSONObject()
            .put("schemaVersion", 1).put("commandId", id).put("eventId", id)
            .put("eventType", "shift_start").put("originSurface", surface)
            .put("transitionAt", at.toString()).put("expectedPriorState", "idle")
            .put("expectedRevision", 0).put("idempotencyKey", id)

        try {
            DriverWorkflowIdentityTestFixtures.seed(first, "conflict-driver", "conflict-person")
            DriverWorkflowStore.queue(first, queuedCommand("conflict-owner", "pwa"), at)
            val rejection = runCatching {
                DriverWorkflowStore.queue(first, queuedCommand("conflict-loser", "native_overlay"), at)
            }.exceptionOrNull()
            assertEquals("competing_transition_pending", rejection?.message)
            val evidence = first.records().list().filter { row ->
                JSONObject(row.json).optJSONObject("data")?.optString("kind") == "operational_command_conflict"
            }
            assertEquals(1, evidence.size)
            assertEquals("competing_revision_conflict",
                JSONObject(evidence.single().json).getJSONObject("data").getString("decision"))

            val fix = JSONObject().put("latitude", 19.076).put("longitude", 72.8777)
                .put("horizontalAccuracyM", 8).put("fixAt", at.toString()).put("provider", "conflict-backup-test")
            DriverWorkflowStore.complete(first, "conflict-owner", fix, at.plusSeconds(1))
            val acceptedState = JSONObject(first.records().get("driver-state")!!.json).getJSONObject("value")
            assertEquals("shift_active", acceptedState.getString("state"))
            assertEquals(1, acceptedState.getInt("revision"))

            val backup = NativeBackupCoverage.exportBusinessRecords(first) { id -> id.startsWith("__sam_travels_") }
            first.runInTransaction { NativeBackupCoverage.replaceBusinessRecords(first, backup) }
            val restored = first.records().list().filter { row ->
                JSONObject(row.json).optJSONObject("data")?.optString("kind") == "operational_command_conflict"
            }
            assertEquals(1, restored.size)
            assertEquals("competing_revision_conflict", JSONObject(restored.single().json).getJSONObject("data").getString("decision"))
            assertEquals("conflict-owner", JSONObject(restored.single().json).getJSONObject("data").getJSONArray("relatedEventIds").getString(0))
            assertEquals(listOf("conflict-owner"), DriverWorkflowStore.listIntents(first).map { it.getJSONObject("command").getString("eventId") })
            assertEquals(listOf("conflict-owner"), first.logBookEvents().list().map { it.eventId })
            val restoredState = JSONObject(first.records().get("driver-state")!!.json).getJSONObject("value")
            assertEquals("shift_active", restoredState.getString("state"))
            assertEquals(1, restoredState.getInt("revision"))
            assertEquals(1, first.records().list().count { it.id.startsWith("driver-outbox:") })
        } finally {
            first.close()
        }

        val reopened = Room.databaseBuilder(context, LocalDatabase::class.java, databaseName)
            .allowMainThreadQueries().build()
        try {
            val evidence = reopened.records().list().filter { row ->
                JSONObject(row.json).optJSONObject("data")?.optString("kind") == "operational_command_conflict"
            }
            assertEquals(1, evidence.size)
            assertEquals("conflict-owner",
                evidence.single().let { JSONObject(it.json).getJSONObject("data").getJSONArray("relatedEventIds").getString(0) })
            assertEquals(1, DriverWorkflowStore.listIntents(reopened).size)
            assertEquals(listOf("conflict-owner"), reopened.logBookEvents().list().map { it.eventId })
            val reopenedState = JSONObject(reopened.records().get("driver-state")!!.json).getJSONObject("value")
            assertEquals("shift_active", reopenedState.getString("state"))
            assertEquals(1, reopenedState.getInt("revision"))
        } finally {
            reopened.close()
            context.deleteDatabase(databaseName)
        }
    }
}
