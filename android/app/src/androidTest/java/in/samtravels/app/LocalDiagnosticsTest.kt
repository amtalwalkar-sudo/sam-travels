package `in`.samtravels.app

import android.content.Context
import android.content.ContextWrapper
import android.content.SharedPreferences
import androidx.room.Room
import org.json.JSONObject
import java.time.Instant
import androidx.test.core.app.ApplicationProvider
import org.json.JSONArray
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class LocalDiagnosticsTest {
    @Test fun recorderBoundsEntriesAndExportsOnlySanitizedMetadata() {
        val context = ApplicationProvider.getApplicationContext<Context>()
        context.getSharedPreferences("sam_travels_local_diagnostics", Context.MODE_PRIVATE).edit().clear().commit()
        repeat(245) {
            LocalDiagnostics.record(context, "recovery", "restore_snapshot", "backup", "rolled_back")
        }
        val entries = LocalDiagnostics.export(context)
        assertEquals(200, entries.length())
        val first = entries.getJSONObject(0)
        assertTrue(first.has("timestamp"))
        assertEquals("failure", first.getString("outcome"))
        assertEquals(1, first.getInt("schemaVersion"))
        assertFalse(entries.toString().contains("latitude"))
        assertFalse(entries.toString().contains("longitude"))
        context.getSharedPreferences("sam_travels_local_diagnostics", Context.MODE_PRIVATE).edit().clear().commit()
    }

    @Test fun tokenSanitizationDoesNotRetainPayloadText() {
        val context = ApplicationProvider.getApplicationContext<Context>()
        context.getSharedPreferences("sam_travels_local_diagnostics", Context.MODE_PRIVATE).edit().clear().commit()
        LocalDiagnostics.record(context, "coordinates 19.076,72.877", "restore private payload", "failure", "retry failed")
        val entry = LocalDiagnostics.export(context).getJSONObject(0)
        assertEquals("unknown", entry.getString("subsystem"))
        assertEquals("unknown", entry.getString("operation"))
        assertEquals("unknown", entry.getString("failureCategory"))
        context.getSharedPreferences("sam_travels_local_diagnostics", Context.MODE_PRIVATE).edit().clear().commit()
    }

    @Test fun diagnosticsStorageFailureDoesNotBlockAuthoritativeRoomWorkflowCommit() {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val failingDiagnosticsContext = object : ContextWrapper(context) {
            override fun getSharedPreferences(name: String, mode: Int): SharedPreferences {
                throw IllegalStateException("diagnostics_storage_unavailable")
            }
        }
        val database = Room.inMemoryDatabaseBuilder(context, LocalDatabase::class.java)
            .allowMainThreadQueries().build()
        val at = Instant.parse("2026-11-14T12:00:00Z")
        try {
            DriverWorkflowIdentityTestFixtures.seed(database, "diagnostics-isolation-driver", "diagnostics-isolation-person")
            LocalDiagnostics.record(failingDiagnosticsContext, "workflow", "queue_intent", "workflow", "retry_required")
            LocalDiagnostics.recordEvent(failingDiagnosticsContext, JSONObject()
                .put("stage", "contribution").put("code", "contribution_invalid")
                .put("outcome", "failure").put("occurredAt", at.toString())
                .put("ownerFeatureId", "work"))
            val command = JSONObject()
                .put("schemaVersion", 1).put("commandId", "diagnostics-room-commit")
                .put("eventId", "diagnostics-room-commit").put("eventType", "shift_start")
                .put("originSurface", "native_overlay").put("transitionAt", at.toString())
                .put("expectedPriorState", "idle").put("expectedRevision", 0)
                .put("idempotencyKey", "diagnostics-room-commit")
            DriverWorkflowStore.queue(database, command, at)
            assertEquals(1, DriverWorkflowStore.listIntents(database).size)
            assertEquals("pending_location", DriverWorkflowStore.listIntents(database).single().optString("status"))
            assertEquals(0, DriverWorkflowStore.listEvents(database).size)
        } finally {
            database.close()
        }
    }
}
