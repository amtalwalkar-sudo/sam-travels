package `in`.samtravels.app

import android.content.Context
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant
import org.junit.runner.RunWith
import androidx.test.ext.junit.runners.AndroidJUnit4

@RunWith(AndroidJUnit4::class)
class TimelineEnrichmentStoreTest {
    private val timestamp = "2026-11-08T03:00:00.000Z"

    private fun envelope(id: String, data: JSONObject, revision: Int = 1): StoredRecord {
        val value = JSONObject()
            .put("id", id).put("schemaVersion", 1)
            .put("createdAt", timestamp).put("updatedAt", timestamp)
            .put("source", "integration").put("revision", revision).put("data", data)
        return StoredRecord(id, value.toString(), 1, timestamp)
    }

    @Test fun pendingEnrichmentIsEligibleWithoutAnAppLevelNetworkPolicyRecord() {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val database = Room.inMemoryDatabaseBuilder(context, LocalDatabase::class.java)
            .allowMainThreadQueries().build()
        try {
            database.records().put(envelope("timeline-enrichment:event-1", JSONObject()
                .put("eventId", "event-1").put("latitude", 19.076).put("longitude", 72.8777)
                .put("status", "pending").put("provider", "geoapify").put("attempts", 0)))
            val store = TimelineEnrichmentStore(database)
            val (due, more) = store.dueEnrichmentRows(System.currentTimeMillis(), 5)
            assertEquals(1, due.size)
            assertFalse(more)
            assertTrue(store.getRecord("network-policy") == null)
        } finally {
            database.close()
        }
    }

    @Test fun committedRoomDriverGpsEventsAreReconciledIdempotently() {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val database = Room.inMemoryDatabaseBuilder(context, LocalDatabase::class.java)
            .allowMainThreadQueries().build()
        try {
            val event = JSONObject()
                .put("eventId", "room-event-1")
                .put("command", JSONObject().put("eventType", "trip_create"))
                .put("gps", JSONObject().put("latitude", 19.076).put("longitude", 72.8777)
                    .put("horizontalAccuracyM", 8.0).put("fixAt", timestamp).put("provider", "gps"))
                .put("committedAt", timestamp)
            database.logBookEvents().put(LogBookEventRecord("room-event-1", event.toString(), 1, timestamp))
            val store = TimelineEnrichmentStore(database)
            assertEquals(1, store.enqueueDriverEventLocations())
            assertEquals(0, store.enqueueDriverEventLocations())
            val queued = JSONObject(store.getRecord("timeline-enrichment:room-event-1")!!.json).getJSONObject("data")
            assertEquals("pending", queued.getString("status"))
            assertEquals("captured", queued.getString("captureStatus"))
            assertEquals(19.076, queued.getDouble("latitude"), 0.000001)
            assertEquals(timestamp, queued.getString("fixAt"))
        } finally {
            database.close()
        }
    }


    @Test fun everyCurrentWorkLocationEventTypeIsEnqueuedOnceWithItsOwnEvidence() {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val database = Room.inMemoryDatabaseBuilder(context, LocalDatabase::class.java)
            .allowMainThreadQueries().build()
        try {
            val eventTypes = listOf(
                "shift_start", "shift_end", "shift_rotate", "trip_create", "start_ride", "end_ride", "cancel_ride",
                "trip_start", "trip_end", "ride_cancel", "trip_completed",
            )
            for (type in eventTypes) {
                val id = "room-location-" + type
                val event = JSONObject()
                    .put("eventId", id)
                    .put("command", JSONObject().put("eventType", type))
                    .put("gps", JSONObject().put("latitude", 19.076).put("longitude", 72.8777)
                        .put("horizontalAccuracyM", 8.0).put("fixAt", timestamp).put("provider", "gps"))
                    .put("committedAt", timestamp)
                database.logBookEvents().put(LogBookEventRecord(id, event.toString(), 1, timestamp))
            }
            val store = TimelineEnrichmentStore(database)
            assertEquals(eventTypes.size, store.enqueueDriverEventLocations())
            assertEquals(0, store.enqueueDriverEventLocations())
            for (type in eventTypes) {
                val id = "room-location-" + type
                val data = JSONObject(store.getRecord("timeline-enrichment:" + id)!!.json).getJSONObject("data")
                assertEquals(id, data.getString("eventId"))
                assertEquals("pending", data.getString("status"))
                assertEquals("captured", data.getString("captureStatus"))
                assertEquals(timestamp, data.getString("fixAt"))
                assertEquals(timestamp, data.getString("createdAt"))
            }
        } finally {
            database.close()
        }
    }

    @Test fun futureCommittedEventUsesPersistenceTimeForEnvelopeCreation() {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val database = Room.inMemoryDatabaseBuilder(context, LocalDatabase::class.java)
            .allowMainThreadQueries().build()
        try {
            val sourceAt = "2026-12-03T05:00:00+05:30"
            val event = JSONObject()
                .put("eventId", "future-room-event")
                .put("command", JSONObject().put("eventType", "shift_start"))
                .put("gps", JSONObject().put("latitude", 19.076).put("longitude", 72.8777)
                    .put("horizontalAccuracyM", 8.0).put("fixAt", sourceAt).put("provider", "gps"))
                .put("committedAt", sourceAt)
            database.logBookEvents().put(LogBookEventRecord("future-room-event", event.toString(), 1, sourceAt))

            val store = TimelineEnrichmentStore(database)
            assertEquals(1, store.enqueueDriverEventLocations())
            assertEquals(0, store.enqueueDriverEventLocations())
            val row = store.getRecord("timeline-enrichment:future-room-event")!!
            val envelope = JSONObject(row.json)
            val data = envelope.getJSONObject("data")
            assertEquals(sourceAt, data.getString("createdAt"))
            assertTrue(Instant.parse(envelope.getString("updatedAt")) >= Instant.parse(envelope.getString("createdAt")))
            assertTrue(envelope.getString("createdAt") != sourceAt)
        } finally {
            database.close()
        }
    }

    @Test fun incompleteRoomEvidenceIsReconciledWithoutRegressingEnvelopeTimestamps() {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val database = Room.inMemoryDatabaseBuilder(context, LocalDatabase::class.java)
            .allowMainThreadQueries().build()
        try {
            val sourceAt = "2026-12-03T05:00:00+05:30"
            val id = "timeline-enrichment:future-room-recovery"
            val incomplete = JSONObject().put("eventId", "future-room-recovery")
                .put("status", "pending").put("provider", "geoapify").put("createdAt", "").put("attempts", 0)
            val priorEnvelope = JSONObject().put("id", id).put("schemaVersion", 1)
                .put("createdAt", sourceAt).put("updatedAt", sourceAt).put("source", "integration")
                .put("revision", 1).put("data", incomplete)
            database.records().put(StoredRecord(id, priorEnvelope.toString(), 1, sourceAt))
            val event = JSONObject()
                .put("eventId", "future-room-recovery")
                .put("command", JSONObject().put("eventType", "shift_end"))
                .put("gps", JSONObject().put("latitude", 19.076).put("longitude", 72.8777)
                    .put("horizontalAccuracyM", 8.0).put("fixAt", sourceAt).put("provider", "gps"))
                .put("committedAt", sourceAt)
            database.logBookEvents().put(LogBookEventRecord("future-room-recovery", event.toString(), 1, sourceAt))

            val store = TimelineEnrichmentStore(database)
            assertEquals(1, store.enqueueDriverEventLocations())
            assertEquals(0, store.enqueueDriverEventLocations())
            val row = store.getRecord(id)!!
            val envelope = JSONObject(row.json)
            val data = envelope.getJSONObject("data")
            assertEquals(2, envelope.getInt("revision"))
            assertEquals(sourceAt, data.getString("createdAt"))
            assertEquals(19.076, data.getDouble("latitude"), 0.000001)
            assertEquals(8.0, data.getDouble("accuracyMeters"), 0.000001)
            assertEquals(sourceAt, data.getString("fixAt"))
            assertEquals("gps", data.getString("gpsProvider"))
            assertEquals("captured", data.getString("captureStatus"))
            assertTrue(Instant.parse(envelope.getString("updatedAt")) >= Instant.parse(envelope.getString("createdAt")))
            assertEquals(sourceAt, monotonicTimelineEnvelopeUpdatedAt(
                JSONObject().put("createdAt", sourceAt), timestamp,
            ))
        } finally {
            database.close()
        }
    }

    @Test fun completeRoomEvidenceWithInvalidEnvelopeOrderingIsReconciledIdempotently() {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val database = Room.inMemoryDatabaseBuilder(context, LocalDatabase::class.java)
            .allowMainThreadQueries().build()
        try {
            val sourceAt = "2026-12-03T05:00:00+05:30"
            val id = "timeline-enrichment:future-room-complete"
            val data = JSONObject().put("eventId", "future-room-complete")
                .put("latitude", 19.076).put("longitude", 72.8777).put("accuracyMeters", 8.0)
                .put("fixAt", sourceAt).put("gpsProvider", "gps").put("captureStatus", "captured")
                .put("status", "resolved").put("provider", "geoapify").put("label", "Mumbai")
                .put("lookedUpAt", timestamp).put("createdAt", sourceAt).put("attempts", 1)
            val invalidEnvelope = JSONObject().put("id", id).put("schemaVersion", 1)
                .put("createdAt", sourceAt).put("updatedAt", timestamp).put("source", "integration")
                .put("revision", 1).put("data", data)
            database.records().put(StoredRecord(id, invalidEnvelope.toString(), 1, timestamp))
            val event = JSONObject().put("eventId", "future-room-complete")
                .put("command", JSONObject().put("eventType", "shift_start"))
                .put("gps", JSONObject().put("latitude", 19.076).put("longitude", 72.8777)
                    .put("horizontalAccuracyM", 8.0).put("fixAt", sourceAt).put("provider", "gps"))
                .put("committedAt", sourceAt)
            database.logBookEvents().put(LogBookEventRecord("future-room-complete", event.toString(), 1, sourceAt))

            val store = TimelineEnrichmentStore(database)
            assertEquals(1, store.enqueueDriverEventLocations())
            assertEquals(0, store.enqueueDriverEventLocations())
            val repaired = JSONObject(store.getRecord(id)!!.json)
            assertTrue(Instant.parse(repaired.getString("updatedAt")) >= Instant.parse(repaired.getString("createdAt")))
            assertEquals("resolved", repaired.getJSONObject("data").getString("status"))
            assertEquals("Mumbai", repaired.getJSONObject("data").getString("label"))
        } finally {
            database.close()
        }
    }

    @Test fun retiredNetworkDisabledRowsAreReopenedAsOrdinaryPendingWork() {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val database = Room.inMemoryDatabaseBuilder(context, LocalDatabase::class.java)
            .allowMainThreadQueries().build()
        try {
            val id = "timeline-enrichment:legacy"
            database.records().put(envelope(id, JSONObject()
                .put("eventId", "legacy").put("latitude", 19.076).put("longitude", 72.8777)
                .put("status", "network_disabled").put("provider", "geoapify").put("attempts", 1)))
            val store = TimelineEnrichmentStore(database)
            assertEquals(1, store.normalizeLegacyNetworkDisabledRows())
            val data = JSONObject(store.getRecord(id)!!.json).getJSONObject("data")
            assertEquals("pending", data.getString("status"))
            val (due, more) = store.dueEnrichmentRows(System.currentTimeMillis(), 5)
            assertEquals(1, due.size)
            assertFalse(more)
            assertEquals(0, store.normalizeLegacyNetworkDisabledRows())
        } finally {
            database.close()
        }
    }

    @Test fun nativeProxyFailureClassificationMatchesRetryContract() {
        val configuration = classifyTimelineGeocodingFailure("{\"error\":\"provider_configuration\"}")
        assertEquals("authentication_or_configuration", configuration.category)
        assertFalse(configuration.retryable)

        val unavailable = classifyTimelineGeocodingFailure("{\"error\":\"provider_unavailable\"}")
        assertEquals("provider_unavailable", unavailable.category)
        assertTrue(unavailable.retryable)

        val rejected = classifyTimelineGeocodingFailure("{\"error\":\"invalid_coordinates\"}")
        assertEquals("provider_rejected_request", rejected.category)
        assertFalse(rejected.retryable)
    }

    @Test fun permanentGeocodingFailureIsNotEligibleForAutomaticRetry() {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val database = Room.inMemoryDatabaseBuilder(context, LocalDatabase::class.java)
            .allowMainThreadQueries().build()
        try {
            val store = TimelineEnrichmentStore(database)
            store.putRecord(envelope("timeline-enrichment:config", JSONObject()
                .put("eventId", "config").put("latitude", 19.076).put("longitude", 72.8777)
                .put("status", "failed").put("lastFailure", "authentication_or_configuration")
                .put("provider", "geoapify").put("attempts", 1)))
            val (due, more) = store.dueEnrichmentRows(System.currentTimeMillis(), 5)
            assertTrue(due.isEmpty())
            assertFalse(more)
            assertTrue(store.nextWorkDelayMillis(System.currentTimeMillis()) == null)
        } finally {
            database.close()
        }
    }

    @Test fun dueWorkIsReturnedInBoundedBatches() {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val database = Room.inMemoryDatabaseBuilder(context, LocalDatabase::class.java)
            .allowMainThreadQueries().build()
        try {
            val store = TimelineEnrichmentStore(database)
            repeat(7) { index ->
                store.putRecord(envelope("timeline-enrichment:event-$index", JSONObject()
                    .put("eventId", "event-$index").put("latitude", 19.076).put("longitude", 72.8777)
                    .put("status", "pending").put("provider", "geoapify").put("attempts", 0)))
            }
            val (firstBatch, hasMore) = store.dueEnrichmentRows(System.currentTimeMillis(), 5)
            assertEquals(5, firstBatch.size)
            assertTrue(hasMore)
        } finally {
            database.close()
        }
    }
    @Test fun reusesOnlyFreshResolvedCoordinateCacheEntries() {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val database = Room.inMemoryDatabaseBuilder(context, LocalDatabase::class.java)
            .allowMainThreadQueries().build()
        try {
            val store = TimelineEnrichmentStore(database)
            val lookedUpAt = Instant.parse(timestamp).toEpochMilli()
            store.putRecord(envelope("timeline-enrichment:cached", JSONObject()
                .put("eventId", "cached").put("latitude", 19.07601).put("longitude", 72.87771)
                .put("status", "resolved").put("label", "Andheri, Mumbai")
                .put("provider", "geoapify").put("lookedUpAt", timestamp)))
            val cached = store.findCachedCoordinate(19.07602, 72.87772, lookedUpAt + 60_000)
            assertEquals("Andheri, Mumbai", cached?.getString("label"))
            assertTrue(store.findCachedCoordinate(19.08, 72.88, lookedUpAt + 60_000) == null)
            assertTrue(store.findCachedCoordinate(19.07602, 72.87772,
                lookedUpAt + 31L * 24 * 60 * 60 * 1000) == null)
        } finally {
            database.close()
        }
    }

    @Test fun nextWorkDelayHonoursPersistedBackoffAndIdleQueueSleeps() {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val database = Room.inMemoryDatabaseBuilder(context, LocalDatabase::class.java)
            .allowMainThreadQueries().build()
        try {
            val store = TimelineEnrichmentStore(database)
            val now = Instant.parse(timestamp).toEpochMilli()
            store.putRecord(envelope("timeline-enrichment:retry", JSONObject()
                .put("eventId", "retry").put("latitude", 19.076).put("longitude", 72.8777)
                .put("status", "retry_wait").put("provider", "geoapify").put("attempts", 1)
                .put("nextAttemptAt", Instant.ofEpochMilli(now + 45_000).toString())))
            assertEquals(45_000L, store.nextWorkDelayMillis(now))

            store.putRecord(envelope("timeline-enrichment:pending", JSONObject()
                .put("eventId", "pending").put("latitude", 19.076).put("longitude", 72.8777)
                .put("status", "pending").put("provider", "geoapify").put("attempts", 0)))
            assertEquals(0L, store.nextWorkDelayMillis(now))

            store.putRecord(envelope("timeline-enrichment:pending", JSONObject()
                .put("eventId", "pending").put("latitude", 19.076).put("longitude", 72.8777)
                .put("status", "resolved").put("provider", "geoapify").put("attempts", 1)
                .put("lookedUpAt", timestamp)))
            assertEquals(45_000L, store.nextWorkDelayMillis(now))
        } finally {
            database.close()
        }
    }



    @Test fun eventLocationQueueRecoversPartialBatchAfterRoomReopenAndRetry() {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val databaseName = "timeline-enrichment-partial-queue-recovery.db"
        context.deleteDatabase(databaseName)
        val builder = Room.databaseBuilder(context, LocalDatabase::class.java, databaseName)
            .addMigrations(LocalDatabase.MIGRATION_1_2, LocalDatabase.MIGRATION_2_3)
            .allowMainThreadQueries()
        var database = builder.build()
        try {
            for (id in listOf("event-a", "event-b")) {
                val event = JSONObject()
                    .put("eventId", id)
                    .put("command", JSONObject().put("eventType", "trip_create"))
                    .put("gps", JSONObject().put("latitude", 19.076).put("longitude", 72.8777)
                        .put("horizontalAccuracyM", 8.0).put("fixAt", timestamp).put("provider", "gps"))
                    .put("committedAt", timestamp)
                database.logBookEvents().put(LogBookEventRecord(id, event.toString(), 1, timestamp))
            }
            database.openHelper.writableDatabase.execSQL(
                "CREATE TRIGGER fail_second_timeline_enqueue BEFORE INSERT ON records " +
                    "WHEN NEW.id = 'timeline-enrichment:event-b' " +
                    "BEGIN SELECT RAISE(ABORT, 'injected_second_timeline_enqueue_failure'); END",
            )
            val store = TimelineEnrichmentStore(database)
            val failure = runCatching { store.enqueueDriverEventLocations() }.exceptionOrNull()
            assertTrue("the second independent queue insert must fail", failure != null)
            database.openHelper.writableDatabase.execSQL("DROP TRIGGER fail_second_timeline_enqueue")

            fun assertPartialQueue() {
                assertTrue(store.getRecord("timeline-enrichment:event-a") != null)
                assertTrue(store.getRecord("timeline-enrichment:event-b") == null)
                val first = JSONObject(store.getRecord("timeline-enrichment:event-a")!!.json)
                assertEquals(1, first.getInt("revision"))
                assertEquals("pending", first.getJSONObject("data").getString("status"))
            }
            assertPartialQueue()
            database.close()
            database = builder.build()
            val reopenedStore = TimelineEnrichmentStore(database)
            assertTrue(reopenedStore.getRecord("timeline-enrichment:event-a") != null)
            assertTrue(reopenedStore.getRecord("timeline-enrichment:event-b") == null)

            assertEquals(1, reopenedStore.enqueueDriverEventLocations())
            assertEquals(2, database.records().list().count { it.id.startsWith("timeline-enrichment:event-") })
            assertEquals(1, JSONObject(reopenedStore.getRecord("timeline-enrichment:event-a")!!.json).getInt("revision"))
            assertEquals(1, JSONObject(reopenedStore.getRecord("timeline-enrichment:event-b")!!.json).getInt("revision"))
            assertEquals(0, reopenedStore.enqueueDriverEventLocations())
        } finally {
            database.close()
            context.deleteDatabase(databaseName)
        }
    }

    @Test fun legacyTimelineRowNormalizationRecoversAfterPartialBatchFailureAndReopen() {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val databaseName = "timeline-enrichment-partial-normalization-recovery.db"
        context.deleteDatabase(databaseName)
        val builder = Room.databaseBuilder(context, LocalDatabase::class.java, databaseName)
            .addMigrations(LocalDatabase.MIGRATION_1_2, LocalDatabase.MIGRATION_2_3)
            .allowMainThreadQueries()
        var database = builder.build()
        try {
            val older = "2026-11-08T02:00:00.000Z"
            val newer = "2026-11-08T03:00:00.000Z"
            database.records().put(envelope("timeline-enrichment:legacy-a", JSONObject()
                .put("eventId", "legacy-a").put("latitude", 19.076).put("longitude", 72.8777)
                .put("status", "network_disabled").put("provider", "geoapify").put("attempts", 1), 1)
                .let { StoredRecord(it.id, it.json.replace(timestamp, older), 1, older) })
            database.records().put(envelope("timeline-enrichment:legacy-b", JSONObject()
                .put("eventId", "legacy-b").put("latitude", 19.076).put("longitude", 72.8777)
                .put("status", "network_disabled").put("provider", "geoapify").put("attempts", 1), 1)
                .let { StoredRecord(it.id, it.json.replace(timestamp, newer), 1, newer) })
            database.openHelper.writableDatabase.execSQL(
                "CREATE TRIGGER fail_second_timeline_normalization BEFORE INSERT ON records " +
                    "WHEN NEW.id = 'timeline-enrichment:legacy-a' " +
                    "BEGIN SELECT RAISE(ABORT, 'injected_second_timeline_normalization_failure'); END",
            )
            val store = TimelineEnrichmentStore(database)
            val failure = runCatching { store.normalizeLegacyNetworkDisabledRows() }.exceptionOrNull()
            assertTrue("the second independent legacy-row update must fail", failure != null)
            database.openHelper.writableDatabase.execSQL("DROP TRIGGER fail_second_timeline_normalization")

            val newerAfterFailure = JSONObject(store.getRecord("timeline-enrichment:legacy-b")!!.json)
            assertEquals("pending", newerAfterFailure.getJSONObject("data").getString("status"))
            val olderAfterFailure = JSONObject(store.getRecord("timeline-enrichment:legacy-a")!!.json)
            assertEquals("network_disabled", olderAfterFailure.getJSONObject("data").getString("status"))
            database.close()
            database = builder.build()

            val reopenedStore = TimelineEnrichmentStore(database)
            assertEquals("pending", JSONObject(reopenedStore.getRecord("timeline-enrichment:legacy-b")!!.json)
                .getJSONObject("data").getString("status"))
            assertEquals("network_disabled", JSONObject(reopenedStore.getRecord("timeline-enrichment:legacy-a")!!.json)
                .getJSONObject("data").getString("status"))
            assertEquals(1, reopenedStore.normalizeLegacyNetworkDisabledRows())
            assertEquals("pending", JSONObject(reopenedStore.getRecord("timeline-enrichment:legacy-a")!!.json)
                .getJSONObject("data").getString("status"))
            assertEquals(0, reopenedStore.normalizeLegacyNetworkDisabledRows())
        } finally {
            database.close()
            context.deleteDatabase(databaseName)
        }
    }

}
