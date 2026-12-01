package `in`.samtravels.app

import androidx.room.Room
import android.os.SystemClock
import android.util.Log
import androidx.room.withTransaction
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import org.json.JSONArray
import org.json.JSONObject
import org.json.JSONTokener
import kotlinx.coroutines.runBlocking
import java.util.concurrent.Executors
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.TimeUnit

/** Only transient form working copies may be hard-deleted through the generic Room repository. */
internal fun assertTransientRecordDeletionAllowed(id: String) {
    require(id.startsWith("__sam_travels_form_working_copy__:")) { "record_delete_forbidden" }
}

/** Shared transaction primitive used by the native repository and Room instrumentation tests. */
internal suspend fun compareAndSetStoredRecord(
    database: LocalDatabase,
    id: String,
    expectedRevision: Int,
    record: JSONObject,
): Boolean {
    require(id.isNotBlank() && record.optString("id") == id) { "atomic_record_identity_mismatch" }
    require(expectedRevision >= -1) { "atomic_record_expected_revision_invalid" }
    return database.withTransaction {
        val current = database.records().get(id)
        val currentRevision = current?.let { JSONObject(it.json).optInt("revision", -1) } ?: -1
        if (currentRevision != expectedRevision) {
            false
        } else {
            database.records().put(StoredRecord(
                id, record.toString(), record.optInt("schemaVersion", -1), record.optString("updatedAt"),
            ))
            true
        }
    }
}

/** Commit a staged feature migration batch with revision guards in one Room transaction. */
internal suspend fun commitFeatureUpgradeBatch(
    database: LocalDatabase,
    records: JSONArray,
    deletes: JSONArray,
    expectedRevisions: JSONObject,
    deleteNamespacePrefix: String? = null,
): Boolean {
    val writesById = linkedMapOf<String, JSONObject>()
    for (index in 0 until records.length()) {
        val record = records.getJSONObject(index)
        RecordEnvelopeContract.validate(record)
        val id = record.optString("id")
        require(id.isNotBlank() && writesById.put(id, record) == null) {
            "feature_upgrade_duplicate_write"
        }
    }
    val deleteIds = (0 until deletes.length()).map { deletes.getString(it) }
    require(deleteIds.all { it.isNotBlank() } && deleteIds.distinct().size == deleteIds.size) {
        "feature_upgrade_invalid_delete"
    }
    if (deleteIds.isNotEmpty()) {
        require(!deleteNamespacePrefix.isNullOrBlank() && deleteIds.all { it.startsWith(deleteNamespacePrefix) }) {
            "feature_upgrade_delete_namespace_mismatch"
        }
    }
    require(deleteIds.none { it in writesById }) { "feature_upgrade_write_delete_conflict" }
    val touchedIds = writesById.keys + deleteIds
    require(touchedIds.all { expectedRevisions.has(it) }) { "feature_upgrade_expected_revision_missing" }

    return database.withTransaction {
        for (id in touchedIds) {
            val expected = expectedRevisions.optInt(id, Int.MIN_VALUE)
            require(expected >= -1) { "feature_upgrade_expected_revision_invalid" }
            val currentRevision = database.records().get(id)?.let {
                JSONObject(it.json).optInt("revision", -1)
            } ?: -1
            if (currentRevision != expected) return@withTransaction false
        }
        writesById.forEach { (id, record) ->
            val expected = expectedRevisions.optInt(id, Int.MIN_VALUE)
            require(record.optInt("revision", -1) == if (expected == -1) 1 else expected + 1) {
                "atomic_record_batch_revision_invalid"
            }
        }
        writesById.values.forEach { record ->
            database.records().put(StoredRecord(
                record.getString("id"),
                record.toString(),
                record.getInt("schemaVersion"),
                record.getString("updatedAt"),
            ))
        }
        deleteIds.forEach(database.records()::remove)
        true
    }
}

@CapacitorPlugin(name = "RoomStore")
class RoomStorePlugin : Plugin() {
    // Keep read-only repository traffic independent from the serialized mutation queue.
    // Serialize read probes independently of writes. Room's shared startup-recovery gate
    // and SQLite connection pool are not a reason to run multiple bridge reads at once.
    private val readExecutor = Executors.newSingleThreadExecutor()
    private val executor = Executors.newSingleThreadExecutor()
    @Volatile private var failNextWorkingCopyCompletion = false

    /** Debug-only deterministic fault injection for WebView/Room recovery instrumentation. */
    @PluginMethod
    fun armWorkingCopyCompletionFailure(call: PluginCall) {
        if (!BuildConfig.DEBUG) {
            call.reject("Fault injection is available only in debug builds")
            return
        }
        failNextWorkingCopyCompletion = true
        call.resolve()
    }
    /** Reject late WebView bridge calls cleanly once Activity teardown has shut down Room work. */
    private fun enqueue(call: PluginCall, task: () -> Unit) {
        try {
            executor.execute(task)
        } catch (error: RejectedExecutionException) {
            call.reject("Room store is shutting down; retry after the Activity is ready", error)
        }
    }

    /** Read operations must not queue behind unrelated writes or multi-record commits. */
    private fun enqueueRead(call: PluginCall, task: () -> Unit) {
        try {
            readExecutor.execute(task)
        } catch (error: RejectedExecutionException) {
            call.reject("Room store read queue is shutting down; retry after the Activity is ready", error)
        }
    }

    private val database = lazy {
        Room.databaseBuilder(context, LocalDatabase::class.java, "sam-travels.db")
            .addMigrations(LocalDatabase.MIGRATION_1_2, LocalDatabase.MIGRATION_2_3)
            .enableMultiInstanceInvalidation()
            .build()
    }
    private val db by database

    /**
     * Drain repository operations and close Room before the Activity teardown returns.
     *
     * Tests and Android lifecycle transitions can immediately reopen or replace the
     * database file. Merely enqueueing close here leaves a window in which the next
     * Bridge can attach to a stale Room connection and observe a different database
     * generation from the one its direct Room repository has opened.
     */
    override fun handleOnDestroy() {
        // Stop accepting work on both queues, then drain both before closing their
        // shared Room instance. Closing from the writer queue alone races active reads.
        readExecutor.shutdown()
        executor.shutdown()
        try {
            val deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(10)
            val writesDrained = executor.awaitTermination(
                (deadline - System.nanoTime()).coerceAtLeast(0), TimeUnit.NANOSECONDS,
            )
            val readsDrained = readExecutor.awaitTermination(
                (deadline - System.nanoTime()).coerceAtLeast(0), TimeUnit.NANOSECONDS,
            )
            if (!writesDrained) executor.shutdownNow()
            if (!readsDrained) readExecutor.shutdownNow()
            if (!writesDrained) executor.awaitTermination(2, TimeUnit.SECONDS)
            if (!readsDrained) readExecutor.awaitTermination(2, TimeUnit.SECONDS)
            if (database.isInitialized()) runCatching { db.close() }
        } catch (interrupted: InterruptedException) {
            executor.shutdownNow()
            readExecutor.shutdownNow()
            if (database.isInitialized()) runCatching { db.close() }
            Thread.currentThread().interrupt()
        } finally {
            super.handleOnDestroy()
        }
    }

    // Reads preserve historical rows; application services validate typed records before use.
    private fun decodeStoredRow(row: StoredRecord): JSONObject {
        // Room's persisted contract is one JSON object envelope. Parse the
        // column explicitly as JSON text and reject strings/other JSON values;
        // JSONObject(Object) would invoke reflective bean conversion.
        val payload = JSONTokener(row.json).nextValue() as? JSONObject
            ?: error("room_record_payload_not_object:" + row.id)
        if (!payload.has("id")) payload.put("id", row.id)
        return payload
    }

    @PluginMethod
    fun get(call: PluginCall) {
        val id = call.getString("id")
        if (id.isNullOrBlank()) {
            call.reject("Record id required")
            return
        }
        val queuedAt = SystemClock.elapsedRealtime()
        if (BuildConfig.DEBUG) Log.d("RoomStorePlugin", "get queued id=$id")
        enqueueRead(call) {
            val startedAt = SystemClock.elapsedRealtime()
            if (BuildConfig.DEBUG) Log.d("RoomStorePlugin", "get started id=$id after=\${startedAt - queuedAt}ms")
            try {
                NativeStartupRecovery.ensure(db)
                if (BuildConfig.DEBUG) Log.d("RoomStorePlugin", "get recovery ready id=$id")
                val row = db.records().get(id)
                val out = JSObject()
                if (row != null) out.put("record", decodeStoredRow(row))
                call.resolve(out)
                if (BuildConfig.DEBUG) Log.d("RoomStorePlugin", "get resolved id=$id found=\${row != null} duration=\${SystemClock.elapsedRealtime() - startedAt}ms")
            } catch (error: Exception) {
                if (BuildConfig.DEBUG) Log.e("RoomStorePlugin", "get failed id=$id duration=\${SystemClock.elapsedRealtime() - startedAt}ms", error)
                call.reject("Room read failed", error)
            }
        }
    }

    @PluginMethod
    fun put(call: PluginCall) {
        val record = call.getObject("record")
        if (record == null) {
            call.reject("Record envelope required")
            return
        }
        try {
            RecordEnvelopeContract.validate(record)
        } catch (error: Exception) {
            call.reject("Invalid record envelope", error)
            return
        }
        val id = record.optString("id")
        val version = record.optInt("schemaVersion", -1)
        val updated = record.optString("updatedAt")
        enqueue(call) {
            try {
                NativeStartupRecovery.ensure(db)
                db.records().put(StoredRecord(id, record.toString(), version, updated))
                call.resolve()
            } catch (error: Exception) {
                call.reject("Room write failed", error)
            }
        }
    }

    /** Revision comparison and replacement execute under one Room transaction. */
    @PluginMethod
    fun compareAndSet(call: PluginCall) {
        val record = call.getObject("record")
        if (record == null) {
            call.reject("Record envelope required")
            return
        }
        val id = record.optString("id")
        val expected = call.getInt("expectedRevision")
        if (id.isBlank() || expected == null || expected < -1) {
            call.reject("Valid id and expected revision required")
            return
        }
        try {
            RecordEnvelopeContract.validate(record)
        } catch (error: Exception) {
            call.reject("Invalid record envelope", error)
            return
        }
        if (BuildConfig.DEBUG) Log.d("RoomStorePlugin", "compareAndSet queued id=$id expected=$expected")
        enqueue(call) {
            val startedAt = SystemClock.elapsedRealtime()
            if (BuildConfig.DEBUG) Log.d("RoomStorePlugin", "compareAndSet started id=$id")
            try {
                val workingCopyStatus = record.optJSONObject("data")?.optString("status")
                val simulateFailure = BuildConfig.DEBUG && failNextWorkingCopyCompletion &&
                    id.startsWith("__sam_travels_form_working_copy__:") &&
                    (workingCopyStatus == "saved" || workingCopyStatus == "submitted")
                if (simulateFailure) {
                    failNextWorkingCopyCompletion = false
                    call.reject("simulated_process_death_after_domain_commit")
                } else {
                    if (BuildConfig.DEBUG) Log.d("RoomStorePlugin", "compareAndSet recovery begin id=$id")
                    NativeStartupRecovery.ensure(db)
                    if (BuildConfig.DEBUG) Log.d("RoomStorePlugin", "compareAndSet transaction begin id=$id")
                    val committed = runBlocking { compareAndSetStoredRecord(db, id, expected, record) }
                    if (BuildConfig.DEBUG) Log.d("RoomStorePlugin", "compareAndSet transaction end id=$id committed=$committed duration=${SystemClock.elapsedRealtime() - startedAt}ms")
                    val out = JSObject()
                    out.put("committed", committed)
                    call.resolve(out)
                }
            } catch (error: Exception) {
                if (BuildConfig.DEBUG) Log.e("RoomStorePlugin", "compareAndSet failed id=$id duration=${SystemClock.elapsedRealtime() - startedAt}ms", error)
                call.reject("Room compare-and-set failed", error)
            }
        }
    }

    /** Apply precomputed migration writes atomically after revision checks against Room. */
    @PluginMethod
    fun commitFeatureUpgradeBatch(call: PluginCall) {
        val records = call.getArray("records") ?: JSONArray()
        val deletes = call.getArray("deletes") ?: JSONArray()
        val expected = call.getObject("expectedRevisions") ?: JSONObject()
        val deleteNamespacePrefix = call.getString("deleteNamespacePrefix")
        enqueue(call) {
            val startedAt = SystemClock.elapsedRealtime()
            if (BuildConfig.DEBUG) Log.d("RoomStorePlugin", "commitFeatureUpgradeBatch started records=${records.length()} deletes=${deletes.length()}")
            try {
                NativeStartupRecovery.ensure(db)
                if (BuildConfig.DEBUG) Log.d("RoomStorePlugin", "commitFeatureUpgradeBatch recovery ready")
                val committed = runBlocking { commitFeatureUpgradeBatch(db, records, deletes, expected, deleteNamespacePrefix) }
                if (BuildConfig.DEBUG) Log.d("RoomStorePlugin", "commitFeatureUpgradeBatch resolved committed=$committed duration=${SystemClock.elapsedRealtime() - startedAt}ms")
                val out = JSObject()
                out.put("committed", committed)
                call.resolve(out)
            } catch (error: Exception) {
                if (BuildConfig.DEBUG) Log.e("RoomStorePlugin", "commitFeatureUpgradeBatch failed duration=${SystemClock.elapsedRealtime() - startedAt}ms", error)
                call.reject("Feature extension upgrade transaction failed", error)
            }
        }
    }

    @PluginMethod
    fun list(call: PluginCall) {
        val queuedAt = SystemClock.elapsedRealtime()
        if (BuildConfig.DEBUG) Log.d("RoomStorePlugin", "list queued")
        enqueueRead(call) {
            val startedAt = SystemClock.elapsedRealtime()
            if (BuildConfig.DEBUG) Log.d("RoomStorePlugin", "list started after ${startedAt - queuedAt}ms on ${Thread.currentThread().name}")
            try {
                NativeStartupRecovery.ensure(db)
                val rows = db.records().list()
                val arr = JSONArray()
                rows.forEach { arr.put(decodeStoredRow(it)) }
                val out = JSObject()
                out.put("records", arr)
                call.resolve(out)
                if (BuildConfig.DEBUG) Log.d("RoomStorePlugin", "list resolved rows=${rows.size} duration=${SystemClock.elapsedRealtime() - startedAt}ms")
            } catch (error: Exception) {
                if (BuildConfig.DEBUG) Log.e("RoomStorePlugin", "list failed after ${SystemClock.elapsedRealtime() - startedAt}ms", error)
                // Preserve the stable production error while exposing the native
                // cause in debug acceptance builds so WebView startup failures
                // identify the failing Room/recovery operation.
                val detail = if (BuildConfig.DEBUG) {
                    " (" + error.javaClass.simpleName + ": " + (error.message ?: "no detail") + ")"
                } else ""
                call.reject("Room list failed" + detail, error)
            }
        }
    }

    @PluginMethod
    fun remove(call: PluginCall) {
        val id = call.getString("id")
        if (id.isNullOrBlank()) {
            call.reject("Record id required")
            return
        }
        try { assertTransientRecordDeletionAllowed(id) } catch (error: Exception) {
            call.reject("Room delete failed", error)
            return
        }
        enqueue(call) {
            try {
                NativeStartupRecovery.ensure(db)
                db.records().remove(id)
                call.resolve()
            } catch (error: Exception) {
                call.reject("Room delete failed", error)
            }
        }
    }
}
