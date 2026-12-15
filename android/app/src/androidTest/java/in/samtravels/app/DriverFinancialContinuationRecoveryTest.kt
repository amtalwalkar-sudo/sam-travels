package `in`.samtravels.app

import android.content.Context
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import java.time.Instant

@RunWith(AndroidJUnit4::class)
class DriverFinancialContinuationRecoveryTest {
    private lateinit var db: LocalDatabase
    private lateinit var engine: DriverWorkflowEngine
    private val databaseName = "driver-financial-continuation-recovery.db"

    @Before fun setUp() {
        val context = ApplicationProvider.getApplicationContext<Context>()
        context.deleteDatabase(databaseName)
        db = openDatabase()
        DriverWorkflowIdentityTestFixtures.seedOperatingPair(
            db, "continuation-driver", "continuation-person", "CONT123", "continuation-assignment",
            Instant.now().minusSeconds(60).toString(),
        )
        engine = DriverWorkflowEngine(db)
        startShift()
    }

    @After fun tearDown() {
        val context = ApplicationProvider.getApplicationContext<Context>()
        db.close()
        context.deleteDatabase(databaseName)
    }

    @Test fun pendingContinuationSurvivesRecoveryWithoutCreatingOrQueueingATrip() {
        val continuationId = seedContinuation("source-pending-trip", "pending", null)
        val eventsBefore = engine.events().map { it.toString() }
        val intentsBefore = engine.intents().map { it.toString() }

        engine.reconcileFinancialContinuations()
        engine.reconcileFinancialContinuations()

        assertEquals(eventsBefore, engine.events().map { it.toString() })
        assertEquals(intentsBefore, engine.intents().map { it.toString() })
        val row = JSONObject(db.records().get(continuationId)!!.json)
        assertEquals("pending", row.getJSONObject("data").getString("status"))
        assertEquals(1, row.getInt("revision"))
    }

    @Test fun explicitNextTripRetryAfterRoomRestartReusesThePersistedContinuationAttempt() {
        val continuationId = seedContinuation("source-restarted-explicit-retry", "pending", null)

        val firstAttempt = engine.queueOverlayTripTransition("trip_create")
        val firstCommand = firstAttempt.getJSONObject("command")
        val eventId = firstCommand.getString("eventId")
        assertEquals("pending_location", firstAttempt.getJSONObject("intent").getString("status"))
        val attempting = JSONObject(db.records().get(continuationId)!!.json)
        assertEquals("attempting", attempting.getJSONObject("data").getString("status"))
        assertEquals(eventId, attempting.getJSONObject("data").getString("attemptEventId"))

        val eventsBeforeRestart = engine.events().map { it.toString() }
        val intentsBeforeRestart = engine.intents().map { it.toString() }
        db.close()
        db = openDatabase()
        engine = DriverWorkflowEngine(db)

        engine.reconcileFinancialContinuations()
        assertEquals("Recovery must not auto-create or commit a next trip",
            eventsBeforeRestart, engine.events().map { it.toString() })
        assertEquals("Recovery must retain the original pending GPS intent",
            intentsBeforeRestart, engine.intents().map { it.toString() })
        assertEquals("attempting", JSONObject(db.records().get(continuationId)!!.json)
            .getJSONObject("data").getString("status"))

        val explicitRetry = engine.queueOverlayTripTransition("trip_create")
        assertEquals("The explicit retry must reuse the original event ID",
            eventId, explicitRetry.getJSONObject("command").getString("eventId"))
        assertEquals("Only one durable intent may exist for the attempt", 1,
            engine.intents().count { it.optJSONObject("command")?.optString("eventId") == eventId })

        engine.complete(eventId, gps(firstCommand.getString("transitionAt")))
        val completed = JSONObject(db.records().get(continuationId)!!.json).getJSONObject("data")
        assertEquals("completed", completed.getString("status"))
        assertEquals(eventId, completed.getString("completedEventId"))
        assertEquals(1, engine.events().count { it.optString("eventId") == eventId })
    }

    @Test fun uncommittedAttemptRemainsAttemptingAndIsNeverAutomaticallyResumed() {
        val attemptId = "not-yet-committed-trip-create"
        val continuationId = seedContinuation("source-uncommitted-trip", "attempting", attemptId)
        val eventsBefore = engine.events().map { it.toString() }
        val intentsBefore = engine.intents().map { it.toString() }

        engine.reconcileFinancialContinuations()

        val row = JSONObject(db.records().get(continuationId)!!.json)
        assertEquals("attempting", row.getJSONObject("data").getString("status"))
        assertEquals(attemptId, row.getJSONObject("data").getString("attemptEventId"))
        assertEquals(eventsBefore, engine.events().map { it.toString() })
        assertEquals(intentsBefore, engine.intents().map { it.toString() })
    }

    @Test fun alreadyCommittedTripCreateIsAcknowledgedExactlyOnceAfterFreshEngineRecovery() {
        val eventId = "committed-next-trip"
        val intent = queueTripCreate(eventId)
        val command = intent.getJSONObject("command")
        engine.complete(eventId, gps(command.getString("transitionAt")))
        val continuationId = seedContinuation("source-committed-trip", "attempting", eventId)
        val eventsBefore = engine.events().map { it.toString() }
        val outboxBefore = db.records().list().filter { it.id.startsWith("driver-outbox:") }
            .associate { it.id to it.json }

        db.close()
        db = openDatabase()
        engine = DriverWorkflowEngine(db)
        engine.reconcileFinancialContinuations()
        val completed = JSONObject(db.records().get(continuationId)!!.json)
        assertEquals("completed", completed.getJSONObject("data").getString("status"))
        assertEquals(eventId, completed.getJSONObject("data").getString("completedEventId"))
        assertEquals(3, completed.getInt("revision"))

        val acknowledgedRaw = db.records().get(continuationId)!!.json
        engine = DriverWorkflowEngine(db)
        engine.reconcileFinancialContinuations()
        assertEquals(acknowledgedRaw, db.records().get(continuationId)!!.json)
        assertEquals(eventsBefore, engine.events().map { it.toString() })
        assertEquals(outboxBefore, db.records().list().filter { it.id.startsWith("driver-outbox:") }
            .associate { it.id to it.json })
    }

    @Test fun attemptingContinuationRejectsACommittedEventWithTheWrongType() {
        val eventId = "committed-wrong-event"
        val command = JSONObject().put("schemaVersion", 1).put("workflowVersion", 2)
            .put("commandId", eventId).put("eventId", eventId).put("eventType", "shift_end")
            .put("originSurface", "pwa").put("transitionAt", Instant.now().minusSeconds(2).toString())
            .put("expectedPriorState", "shift_active").put("expectedRevision", 1)
            .put("idempotencyKey", eventId)
            .put("odometer", JSONObject().put("schemaVersion", 1).put("readingKm", 50010).put("businessKm", 10))
        DriverWorkflowStore.queue(db, command)
        engine.complete(eventId, gps(command.getString("transitionAt")))
        val continuationId = seedContinuation("source-conflicting-trip", "attempting", eventId)
        val before = db.records().get(continuationId)!!.json

        val failure = runCatching { engine.reconcileFinancialContinuations() }.exceptionOrNull()

        assertTrue(failure != null)
        assertEquals(before, db.records().get(continuationId)!!.json)
        assertEquals("recorded", JSONObject(db.records().get("driver-intent:$eventId")!!.json).getString("status"))
    }

    private fun openDatabase(): LocalDatabase =
        Room.databaseBuilder(
            ApplicationProvider.getApplicationContext<Context>(), LocalDatabase::class.java, databaseName,
        ).addMigrations(LocalDatabase.MIGRATION_1_2, LocalDatabase.MIGRATION_2_3)
            .allowMainThreadQueries().build()

    private fun startShift() {
        val at = Instant.now().minusSeconds(10).toString()
        val command = JSONObject().put("schemaVersion", 1).put("workflowVersion", 2)
            .put("commandId", "continuation-shift-start").put("eventId", "continuation-shift-start")
            .put("eventType", "shift_start").put("originSurface", "pwa").put("transitionAt", at)
            .put("expectedPriorState", "idle").put("expectedRevision", 0)
            .put("idempotencyKey", "continuation-shift-start")
            .put("odometer", JSONObject().put("schemaVersion", 1).put("readingKm", 50000))
        DriverWorkflowStore.queue(db, command, Instant.parse(at))
        DriverWorkflowStore.complete(db, command.getString("eventId"), gps(at), Instant.parse(at).plusSeconds(1))
    }

    private fun queueTripCreate(eventId: String): JSONObject {
        val current = engine.snapshot()
        val at = Instant.now().minusSeconds(2).toString()
        val command = JSONObject().put("schemaVersion", 1).put("workflowVersion", 2)
            .put("commandId", eventId).put("eventId", eventId).put("eventType", "trip_create")
            .put("originSurface", "native_overlay").put("transitionAt", at)
            .put("expectedPriorState", current.getString("state")).put("expectedRevision", current.getInt("revision"))
            .put("idempotencyKey", eventId)
        return engine.queueCommand(command)
    }

    private fun seedContinuation(tripId: String, status: String, attemptEventId: String?): String {
        val now = Instant.now().minusSeconds(3).toString()
        val continuationId = "work:trip-financial-continuation:$tripId"
        val sourceEventId = "source-event-$tripId"
        val sourceId = "work:trip-financial-obligation:$tripId"
        val source = JSONObject().put("id", sourceId).put("schemaVersion", 1)
            .put("createdAt", now).put("updatedAt", now).put("source", "android").put("revision", 2)
            .put("data", JSONObject().put("schemaVersion", 1).put("tripId", tripId)
                .put("kind", "completed_ride_financials").put("status", "submitted")
                .put("endRideEventId", sourceEventId).put("createdAt", now))
        db.records().put(StoredRecord(sourceId, source.toString(), 1, now))
        val data = JSONObject().put("schemaVersion", 1).put("kind", "trip_financial_continuation")
            .put("continuationId", continuationId).put("tripId", tripId)
            .put("sourceKind", "completed_ride_financials").put("sourceObligationId", sourceId)
            .put("sourceEventId", sourceEventId).put("status", status)
            .put("createdAt", now).put("updatedAt", now)
        if (attemptEventId != null) data.put("attemptEventId", attemptEventId).put("attemptTransitionAt", now)
        val envelope = JSONObject().put("id", continuationId).put("schemaVersion", 1)
            .put("createdAt", now).put("updatedAt", now).put("source", "android")
            .put("revision", if (attemptEventId == null) 1 else 2).put("data", data)
        db.records().put(StoredRecord(continuationId, envelope.toString(), envelope.getInt("revision"), now))
        return continuationId
    }

    private fun gps(at: String) = JSONObject().put("latitude", 19.076).put("longitude", 72.8777)
        .put("horizontalAccuracyM", 8.0).put("fixAt", at).put("provider", "continuation-recovery-test")
}
