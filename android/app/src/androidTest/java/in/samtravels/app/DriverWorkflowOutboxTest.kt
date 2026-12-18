package `in`.samtravels.app

import android.content.Context
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.json.JSONObject
import org.junit.Test
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.runner.RunWith
import java.time.Instant
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

@RunWith(AndroidJUnit4::class)
class DriverWorkflowOutboxTest {
    private fun command(id: String) = JSONObject()
        .put("schemaVersion", 1).put("commandId", id).put("eventId", id)
        .put("eventType", "shift_start").put("originSurface", "native_overlay")
        .put("transitionAt", Instant.now().toString()).put("expectedPriorState", "idle")
        .put("expectedRevision", 0).put("idempotencyKey", id)

    private fun gps(at: String) = JSONObject()
        .put("latitude", 19.076).put("longitude", 72.8777)
        .put("horizontalAccuracyM", 8.0).put("fixAt", at).put("provider", "android-test")

    @Test fun durableOutboxAcknowledgementSurvivesRoomReopenAndExcludesDeliveredEvents() {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val databaseName = "driver-workflow-outbox-ack-test.db"
        context.deleteDatabase(databaseName)
        val first = Room.databaseBuilder(context, LocalDatabase::class.java, databaseName)
            .allowMainThreadQueries().build()
        val at = Instant.now()
        DriverWorkflowIdentityTestFixtures.seed(first, "outbox-driver", "outbox-person")
        DriverWorkflowStore.queue(
            first,
            command("durable-outbox-ack").put("transitionAt", at.toString()),
            at,
        )
        DriverWorkflowStore.complete(first, "durable-outbox-ack", gps(at.toString()), at)
        assertEquals(1, DriverWorkflowOutbox.listUndeliveredEvents(first).size)
        DriverWorkflowOutbox.markEventDelivered(first, "durable-outbox-ack")
        assertTrue(DriverWorkflowOutbox.listUndeliveredEvents(first).isEmpty())
        first.close()

        val reopened = Room.databaseBuilder(context, LocalDatabase::class.java, databaseName)
            .allowMainThreadQueries().build()
        try {
            assertTrue(DriverWorkflowOutbox.listUndeliveredEvents(reopened).isEmpty())
            val outbox = JSONObject(reopened.records().get("driver-outbox:1")!!.json)
            assertEquals(true, outbox.getBoolean("delivered"))
            assertEquals(1, DriverWorkflowStore.listEvents(reopened).size)
        } finally {
            reopened.close()
            context.deleteDatabase(databaseName)
        }
    }
    @Test fun simultaneousDuplicateCompletionCreatesOneRoomEventRevisionAndOutboxRow() {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val databaseName = "driver-workflow-concurrent-completion.db"
        context.deleteDatabase(databaseName)
        val db = Room.databaseBuilder(context, LocalDatabase::class.java, databaseName)
            .allowMainThreadQueries().build()
        val at = Instant.now()
        try {
            DriverWorkflowIdentityTestFixtures.seed(db, "concurrent-completion-driver", "concurrent-completion-person")
            DriverWorkflowStore.queue(db, command("concurrent-completion").put("transitionAt", at.toString()), at)
            val fix = gps(at.toString())
            val ready = CountDownLatch(2)
            val release = CountDownLatch(1)
            val executor = Executors.newFixedThreadPool(2)
            try {
                val calls = (1..2).map {
                    executor.submit<JSONObject> {
                        ready.countDown()
                        check(release.await(5, TimeUnit.SECONDS))
                        DriverWorkflowStore.complete(db, "concurrent-completion", fix, at.plusSeconds(1))
                    }
                }
                assertTrue(ready.await(5, TimeUnit.SECONDS))
                release.countDown()
                val snapshots = calls.map { it.get(10, TimeUnit.SECONDS) }
                assertEquals(snapshots[0].toString(), snapshots[1].toString())
                assertEquals(1, DriverWorkflowStore.listEvents(db).size)
                assertEquals(1, DriverWorkflowStore.snapshot(db).getInt("revision"))
                assertEquals(1, DriverWorkflowStore.listIntents(db).count {
                    it.optString("status") == "recorded"
                })
                assertEquals(1, db.records().list().count { it.id.startsWith("driver-outbox:") })
            } finally {
                release.countDown()
                executor.shutdownNow()
            }
        } finally {
            db.close()
            context.deleteDatabase(databaseName)
        }
    }

}
