package `in`.samtravels.app

import android.content.Context
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class DriverWorkflowV2RetryParityTest {
    @Test fun coreV2CommandsPersistNeedsAttentionAcrossRoomReopenAndRetryWithPwaParity() {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val databaseName = "driver-workflow-v2-retry-parity.db"
        context.deleteDatabase(databaseName)
        val builder = Room.databaseBuilder(context, LocalDatabase::class.java, databaseName).allowMainThreadQueries()
        var durable = builder.build()
        val base = java.time.Instant.now().minusSeconds(10)
        val created = base.minusSeconds(60).toString()

        fun putRecord(id: String, data: JSONObject) {
            val envelope = JSONObject().put("id", id).put("schemaVersion", 1)
                .put("createdAt", created).put("updatedAt", created).put("source", "android")
                .put("revision", 1).put("data", data)
            durable.records().put(StoredRecord(id, envelope.toString(), 1, created))
        }
        fun command(id: String, event: String, state: String, revision: Int, at: String): JSONObject {
            val value = JSONObject().put("schemaVersion", 1).put("workflowVersion", 2)
                .put("commandId", id).put("eventId", id).put("eventType", event)
                .put("originSurface", "native_overlay").put("transitionAt", at)
                .put("expectedPriorState", state).put("expectedRevision", revision).put("idempotencyKey", id)
            when (event) {
                "shift_start" -> value.put("odometer", JSONObject().put("schemaVersion", 1).put("readingKm", 1000))
                "shift_end" -> value.put("odometer", JSONObject().put("schemaVersion", 1).put("readingKm", 1100).put("businessKm", 100))
            }
            return value
        }

        try {
            putRecord("work:selected-driver", JSONObject().put("schemaVersion", 1).put("driverId", "v2-retry-driver"))
            putRecord("identity:driver-person-link:v2-retry-driver",
                JSONObject().put("schemaVersion", 1).put("driverId", "v2-retry-driver").put("personId", "v2-retry-person"))
            putRecord("identity:person:v2-retry-person",
                JSONObject().put("schemaVersion", 1).put("personId", "v2-retry-person")
                    .put("displayName", "V2 Retry Driver").put("roles", JSONArray().put("driver")).put("status", "active"))
            DriverWorkflowIdentityTestFixtures.seed(durable, "v2-retry-driver", "v2-retry-person")
            putRecord("feature:driver-records:driver:v2-retry-driver",
                JSONObject().put("schemaVersion", 1).put("driverId", "v2-retry-driver")
                    .put("name", "V2 Retry Driver").put("lifecycleState", "active"))
            putRecord("feature:driver-records:assignment:v2-retry-driver",
                JSONObject().put("schemaVersion", 1).put("driverId", "v2-retry-driver")
                    .put("assignments", JSONArray().put(JSONObject().put("assignmentId", "v2-retry-assignment")
                        .put("vehicleId", "feature:vehicle:MH01ZZ1234").put("assignedAt", created))))
            putRecord("feature:vehicle:MH01ZZ1234",
                JSONObject().put("schemaVersion", 1).put("registrationNumber", "MH01ZZ1234")
                    .put("make", "Make").put("model", "Model").put("vehicleType", "Sedan")
                    .put("fuelType", "Petrol").put("yearOfManufacture", 2024)
                    .put("ownership", "Owned").put("lifecycleState", "active"))

            val cases = listOf(
                Triple("v2-retry-shift-start", "shift_start", "idle"),
                Triple("v2-retry-trip-create", "trip_create", "shift_active"),
                Triple("v2-retry-ride-start", "start_ride", "going_to_pickup"),
                Triple("v2-retry-ride-end", "end_ride", "trip_active"),
                Triple("v2-retry-shift-end", "shift_end", "shift_active"),
            )
            cases.forEachIndexed { index, (id, event, priorState) ->
                val at = base.plusSeconds(index.toLong()).toString()
                DriverWorkflowStore.queue(durable, command(id, event, priorState, index, at), java.time.Instant.parse(at))
                DriverWorkflowStore.markNeedsAttention(durable, id, "location_unavailable")
                val before = DriverWorkflowStore.snapshot(durable)
                assertEquals(priorState, before.getString("state"))
                assertEquals(index, before.getInt("revision"))
                assertTrue(DriverWorkflowStore.listEvents(durable).none { it.optString("eventId") == id })
                assertTrue(durable.records().list().none { it.id == "driver-outbox:${index + 1}" })

                durable.close()
                durable = builder.build()
                val persisted = DriverWorkflowStore.listIntents(durable).single {
                    it.getJSONObject("command").getString("eventId") == id
                }
                assertEquals("needs_attention", persisted.getString("status"))
                assertEquals("location_unavailable", persisted.getString("reason"))

                DriverWorkflowStore.reactivate(durable, id)
                val committed = DriverWorkflowStore.complete(
                    durable, id,
                    JSONObject().put("latitude", 19.076).put("longitude", 72.8777)
                        .put("horizontalAccuracyM", 8.0).put("fixAt", at).put("provider", "android-test"),
                    java.time.Instant.parse(at).plusSeconds(1),
                )
                assertEquals(priorStateFor(event), committed.getString("state"))
                assertEquals(index + 1, committed.getInt("revision"))
                val eventRow = DriverWorkflowStore.listEvents(durable).single { it.optString("eventId") == id }
                assertEquals(index + 1, eventRow.getInt("revision"))
                assertEquals(event, eventRow.getJSONObject("command").getString("eventType"))
                val outbox = durable.records().get("driver-outbox:${index + 1}")
                assertNotNull(outbox)
                val outboxData = JSONObject(outbox!!.json)
                assertEquals(id, outboxData.getString("eventId"))
                assertEquals(index + 1, outboxData.getInt("revision"))
                assertEquals("logbook.work-driver-events.v1", outboxData.getString("integrationId"))
                assertEquals("work.driver-event-committed", outboxData.getString("eventName"))
                assertTrue(!outboxData.getBoolean("delivered"))
                val recorded = DriverWorkflowStore.listIntents(durable).single {
                    it.getJSONObject("command").getString("eventId") == id
                }
                assertEquals("recorded", recorded.getString("status"))
            }

            assertEquals("idle", DriverWorkflowStore.snapshot(durable).getString("state"))
            assertEquals(5, DriverWorkflowStore.snapshot(durable).getInt("revision"))
            assertEquals(5, DriverWorkflowStore.listEvents(durable).size)
            assertEquals(5, durable.records().list().count { it.id.startsWith("driver-outbox:") })
        } finally {
            durable.close()
            context.deleteDatabase(databaseName)
        }
    }

    private fun priorStateFor(event: String): String = when (event) {
        "shift_start" -> "shift_active"
        "trip_create" -> "going_to_pickup"
        "start_ride" -> "trip_active"
        "end_ride" -> "shift_active"
        "shift_end" -> "idle"
        else -> error("unsupported_test_event:$event")
    }
}
