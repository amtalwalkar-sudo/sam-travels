package `in`.samtravels.app

import android.os.SystemClock
import android.view.View
import android.view.ViewGroup
import android.webkit.WebView
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONObject
import org.junit.Assert.assertTrue
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference

/** Shared Android WebView acceptance mechanics, kept outside the scenario test's architecture budget. */
internal open class RestoredRoomPerformanceWebViewAcceptanceSupport {
    protected fun envelope(
        id: String,
        data: JSONObject,
        createdAt: String,
        updatedAt: String = createdAt,
        revision: Int = 1,
        businessDate: String? = null,
    ): JSONObject = JSONObject()
        .put("id", id)
        .put("schemaVersion", 1)
        .put("createdAt", createdAt)
        .put("updatedAt", updatedAt)
        .put("source", "integration")
        .put("revision", revision)
        .apply { if (businessDate != null) put("businessDate", businessDate) }
        .put("data", data)
    protected fun snapshot(database: LocalDatabase) =
        NativeSnapshotBuilder.build(database, NativeBackupRecovery::isInternalRecord, "android-webview-acceptance")
    protected fun recordGraph(bundle: NativeSnapshotBundle): Map<String, String> {
        val records = bundle.snapshot.getJSONArray("records")
        return (0 until records.length()).associate { index ->
            val row = records.getJSONObject(index)
            row.getString("id") to row.getString("json")
        }
    }
    protected fun findWebView(view: View): WebView? {
        if (view is WebView) return view
        if (view is ViewGroup) {
            for (index in 0 until view.childCount) {
                findWebView(view.getChildAt(index))?.let { return it }
            }
        }
        return null
    }
    protected fun evaluate(webView: WebView, script: String): String {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val latch = CountDownLatch(1)
        val result = AtomicReference<String>()
        instrumentation.runOnMainSync {
            webView.evaluateJavascript(script) { value ->
                result.set(value)
                latch.countDown()
            }
        }
        assertTrue("WebView JavaScript evaluation timed out", latch.await(15, TimeUnit.SECONDS))
        return result.get() ?: error("WebView JavaScript returned no value")
    }
    protected fun waitFor(webView: WebView, timeoutSeconds: Long = 60, predicate: (JSONObject) -> Boolean): JSONObject {
        val deadline = SystemClock.elapsedRealtime() + TimeUnit.SECONDS.toMillis(timeoutSeconds)
        var last = JSONObject()
        while (SystemClock.elapsedRealtime() < deadline) {
            val raw = evaluate(webView, """
                (() => ({
                  ready: document.readyState,
                  body: (document.body?.innerText || "").slice(-4000),
                  performance: document.querySelector("#performance-title")?.innerText || "",
                  lifetime: document.querySelector(".performance-lifetime-grid")?.innerText || "",
                  error: document.querySelector(".performance-error")?.innerText || ""
                }))()
            """.trimIndent())
            last = JSONObject(raw)
            if (predicate(last)) return last
            SystemClock.sleep(300)
        }
        throw AssertionError("Timed out waiting for WebView acceptance condition. Last DOM: ${last}")
    }

    protected fun persistTripLifecycle(
        db: LocalDatabase,
        tripId: String,
        endEventId: String,
        tripContext: JSONObject,
        createdAt: String,
        firstRevision: Int,
    ) {
        val startAt = java.time.Instant.parse(createdAt).plusSeconds(120).toString()
        val endAt = java.time.Instant.parse(createdAt).plusSeconds(300).toString()
        fun store(eventId: String, eventType: String, revision: Int, priorState: String, at: String, context: JSONObject? = null) {
            val command = JSONObject().put("schemaVersion", 1).put("workflowVersion", 2)
                .put("commandId", eventId).put("eventId", eventId).put("eventType", eventType)
                .put("originSurface", "pwa").put("transitionAt", at)
                .put("expectedPriorState", priorState).put("expectedRevision", revision - 1)
                .put("idempotencyKey", eventId)
            context?.let { command.put("tripContext", JSONObject(it.toString())) }
            val event = JSONObject().put("eventId", eventId).put("command", command)
                .put("gps", JSONObject().put("latitude", 19.076).put("longitude", 72.8777)
                    .put("horizontalAccuracyM", 8).put("fixAt", at).put("provider", "performance-restore"))
                .put("committedAt", at).put("revision", revision)
                .put("createdBy", JSONObject().put("personId", tripContext.getString("driverId")).put("role", "driver"))
            db.logBookEvents().put(LogBookEventRecord(eventId, event.toString(), 1, at))
        }
        store(tripId, "trip_create", firstRevision, "shift_active", createdAt, tripContext)
        store("start-" + tripId, "start_ride", firstRevision + 1, "going_to_pickup", startAt)
        store(endEventId, "end_ride", firstRevision + 2, "trip_active", endAt)
    }

}
