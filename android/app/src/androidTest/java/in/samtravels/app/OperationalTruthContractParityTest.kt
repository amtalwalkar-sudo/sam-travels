package `in`.samtravels.app

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class OperationalTruthContractParityTest {
    private val fixture by lazy {
        JSONObject(InstrumentationRegistry.getInstrumentation().context.assets
            .open("operational-truth-v1.json").bufferedReader().use { it.readText() })
    }

    private fun command(
        eventId: String = "event-1",
        commandId: String = "command-1",
        idempotencyKey: String = "idem-1",
        expectedRevision: Int = 5,
        transitionAt: String = "2026-11-08T10:00:00.000Z",
    ) = JSONObject()
        .put("schemaVersion", 1).put("workflowVersion", 2)
        .put("eventId", eventId).put("commandId", commandId).put("idempotencyKey", idempotencyKey)
        .put("eventType", "trip_create").put("originSurface", "pwa")
        .put("transitionAt", transitionAt).put("expectedPriorState", "shift_active")
        .put("expectedRevision", expectedRevision)

    @Test fun tripTransitionsMatchSharedLanguageNeutralFixture() {
        val rows = fixture.getJSONArray("tripTransitions")
        for (index in 0 until rows.length()) {
            val row = rows.getJSONObject(index)
            val expected = if (row.isNull("expected")) null else row.getString("expected")
            assertEquals(row.getString("id"), expected,
                DriverTransitionPolicy.target(row.getString("from"), row.getString("event")))
        }
    }

    @Test fun operationalDateMatchesShared0400AsiaKolkataFixtures() {
        val rows = fixture.getJSONArray("operationalDateCases")
        for (index in 0 until rows.length()) {
            val row = rows.getJSONObject(index)
            assertEquals(row.getString("id"), row.getString("expected"),
                DriverWorkflowStore.operationalDateAt(row.getString("instant")))
        }
    }

    @Test fun nextOperationalBoundaryMatchesSharedFixture() {
        val rows = fixture.getJSONArray("operationalBoundaryCases")
        for (index in 0 until rows.length()) {
            val row = rows.getJSONObject(index)
            assertEquals(row.getString("id"), row.getString("expected"),
                java.time.format.DateTimeFormatterBuilder().appendInstant(3).toFormatter()
                    .format(OperationalBoundaryPolicy.nextBoundaryAt(row.getString("shiftStartedAt"))))
        }
    }

    @Test fun clockCorrectionsKeepOneDeterministicBoundaryWithoutAutoRotation() {
        val rows = fixture.getJSONArray("clockChangeCases")
        for (index in 0 until rows.length()) {
            val row = rows.getJSONObject(index)
            val startedAt = row.getString("shiftStartedAt")
            assertEquals(row.getString("id"), row.getString("expectedBoundary"),
                java.time.format.DateTimeFormatterBuilder().appendInstant(3).toFormatter()
                    .format(OperationalBoundaryPolicy.nextBoundaryAt(startedAt)))
            assertEquals(row.getString("id"), row.getBoolean("expectedPending"),
                OperationalBoundaryPolicy.isPending(startedAt, java.time.Instant.parse(row.getString("now"))))
            assertEquals(row.getString("id"), row.getString("expectedOperationalDate"),
                DriverWorkflowStore.operationalDateAt(row.getString("now")))
        }
    }

    @Test fun syncConflictPolicyMatchesSharedFixture() {
        val rows = fixture.getJSONArray("syncConflictCases")
        for (index in 0 until rows.length()) {
            val row = rows.getJSONObject(index)
            val incoming = command()
            val known = mutableListOf<OperationalTruthPolicy.KnownCommand>()
            var currentRevision = 5
            if (row.getString("id") == "same-event-same-payload") {
                known += OperationalTruthPolicy.KnownCommand(incoming, "recorded")
            } else if (row.getString("id") == "same-event-different-payload") {
                known += OperationalTruthPolicy.KnownCommand(
                    command(transitionAt = "2026-11-08T10:01:00.000Z"), "recorded",
                )
            } else if (row.getString("id") == "reused-command-id") {
                known += OperationalTruthPolicy.KnownCommand(
                    command(eventId = "event-other"), "recorded",
                )
            } else if (row.getString("id") == "reused-idempotency-key") {
                known += OperationalTruthPolicy.KnownCommand(
                    command(eventId = "event-other", commandId = "command-other"), "recorded",
                )
            } else if (row.getString("id") == "stale-expected-revision" ||
                row.getString("id") == "future-expected-revision") {
                incoming.put("expectedRevision", row.getInt("expectedRevision"))
                currentRevision = row.getInt("currentRevision")
            } else if (row.getString("id") == "two-distinct-commands-same-base") {
                known += OperationalTruthPolicy.KnownCommand(
                    command(eventId = "event-other", commandId = "command-other", idempotencyKey = "idem-other"),
                    "pending_location",
                )
            }
            assertEquals(row.getString("id"), row.getString("expected"),
                OperationalTruthPolicy.classify(incoming, known, currentRevision, "shift_active"))
        }
    }

    @Test fun contractExplicitlyDisallowsLastWriteWins() {
        assertFalse(fixture.getJSONObject("policy").getBoolean("lastWriteWins"))
    }
}
