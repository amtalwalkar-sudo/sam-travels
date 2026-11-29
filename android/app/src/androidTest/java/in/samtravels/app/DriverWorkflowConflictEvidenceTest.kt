package `in`.samtravels.app

import android.content.Context
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Test
import java.time.Instant

class DriverWorkflowConflictEvidenceTest {
    @Test fun competingConflictEvidenceSurvivesRoomReopen() {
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
        } finally {
            reopened.close()
            context.deleteDatabase(databaseName)
        }
    }
}
