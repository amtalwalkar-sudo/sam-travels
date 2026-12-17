package `in`.samtravels.app
import android.content.Intent
import android.os.SystemClock
import android.webkit.WebView
import androidx.room.Room
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.util.UUID
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference
/**
 * Exercises the actual Capacitor plugin -> WebView listener -> React workspace
 * refresh path. The second Room client represents the native overlay writer;
 * the assertions inspect the rendered PWA form, not only the database rows.
 */
@RunWith(AndroidJUnit4::class)
class DriverWorkflowCapacitorBridgeTest {
    @Test
    fun roomFinancialDraftChangeCrossesCapacitorBridgeAndRefreshesRenderedWorkspace() {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val app = instrumentation.targetContext.applicationContext
        val database = Room.databaseBuilder(app, LocalDatabase::class.java, "sam-travels.db")
            .addMigrations(LocalDatabase.MIGRATION_1_2, LocalDatabase.MIGRATION_2_3)
            .enableMultiInstanceInvalidation()
            .allowMainThreadQueries()
            .build()
        val tripId = "bridge-financial-" + UUID.randomUUID()
        val obligationId = "work:trip-financial-obligation:$tripId"
        val draftId = "__sam_travels_form_working_copy__:work.trip-completed-financials:$tripId"
        val invalidationLatch = AtomicReference(CountDownLatch(1))
        val overlayObserver = object : androidx.room.InvalidationTracker.Observer("records") {
            override fun onInvalidated(tables: Set<String>) {
                invalidationLatch.get().countDown()
            }
        }
        database.invalidationTracker.addObserver(overlayObserver)
        val activity = instrumentation.startActivitySync(
            Intent(app, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
        ) as MainActivity
        try {
            assertTrue(
                "Capacitor WebView should render the Drive workspace; page=" + javascriptValue(activity, "document.body.innerText"),
                awaitJavascript(activity, "document.querySelector('.driver-card') !== null", 30_000),
            )
            val restoreCompleted = awaitJavascript(
                activity,
                "(() => { const message = document.querySelector('.driver-message')?.textContent?.trim() ?? ''; return message === 'Driver state is up to date' || /^\\d+ action\\(s\\) awaiting location\\/recovery$/.test(message) || message === 'Action saved · GPS verification continuing in the background' || message === 'Recorded securely on this device' || message.startsWith('GPS evidence window expired') || message.startsWith('Action retained ·'); })()",
                30_000,
            )
            val actualDriverMessage = javascriptValue(
                activity,
                "document.querySelector('.driver-message')?.textContent?.trim() ?? '<missing driver message>'",
            )
            assertTrue(
                "Native workflow should finish its initial restore before the cross-client write; " +
                    "actual driver message='$actualDriverMessage'",
                restoreCompleted,
            )

            val pluginHandle = activity.getBridge().getPlugin("DriverWorkflow")
            assertNotNull("MainActivity must register DriverWorkflowPlugin", pluginHandle)
            val plugin = pluginHandle!!.getInstance() as DriverWorkflowPlugin
            val observerField = DriverWorkflowPlugin::class.java.getDeclaredField("recordObserver").apply {
                isAccessible = true
            }
            val observerReady = SystemClock.uptimeMillis() + 10_000
            while (observerField.get(plugin) == null && SystemClock.uptimeMillis() < observerReady) {
                SystemClock.sleep(50)
            }
            assertNotNull("Capacitor plugin must attach its Room records observer", observerField.get(plugin))

            val now = java.time.Instant.now().toString()
            DriverCancellationFeeStore.createPendingCompletedRideObligation(
                database, tripId, "bridge-end-$tripId", now, null,
            )
            DriverCancellationFeeStore.ensureCompletedTripFinancialDraft(database, tripId)
            DriverCancellationFeeStore.updateCompletedTripFinancialDraft(
                database, tripId, JSONObject().put("farePaise", 12_345L),
            )

            assertTrue(
                "Room invalidation must cross the native Capacitor listener and render the saved Fare",
                awaitJavascript(
                    activity,
                    "Array.from(document.querySelectorAll('.pending-row input')).some(input => input.getAttribute('aria-label') === 'Fare in rupees' && input.value === '123.45')",
                    20_000,
                ),
            )

            // Now edit the rendered React input. Its record-backed working-copy
            // write must reach the independent overlay Room client through RoomStorePlugin.
            invalidationLatch.set(CountDownLatch(1))
            assertTrue(
                "Rendered Fare input should accept a real input event",
                awaitJavascript(
                    activity,
                    "(() => { const input = Array.from(document.querySelectorAll('.pending-row input')).find(node => node.getAttribute('aria-label') === 'Fare in rupees'); if (!input) return false; const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; setter.call(input, '234.56'); input.dispatchEvent(new Event('input', { bubbles: true })); return true; })()",
                    5_000,
                ),
            )
            assertTrue(
                "WebView RoomStore write must invalidate the independent overlay Room client",
                invalidationLatch.get().await(10, TimeUnit.SECONDS),
            )
            assertEquals(
                "Native overlay Room client must observe the WebView's saved working copy",
                23_456L,
                DriverCancellationFeeStore.ensureCompletedTripFinancialDraft(database, tripId)
                    .getJSONObject("values").getLong("farePaise"),
            )
        } finally {
            runCatching { database.records().remove(obligationId) }
            runCatching { database.records().remove(draftId) }
            database.invalidationTracker.removeObserver(overlayObserver)
            instrumentation.runOnMainSync { activity.finish() }
            database.close()
        }
    }


    @Test
    fun roomOutboxReplayRunsSharedWorkCoordinatorMaintenanceAndLogBookIntegrationAfterWebViewRestart() {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val app = instrumentation.targetContext.applicationContext
        val database = Room.databaseBuilder(app, LocalDatabase::class.java, "sam-travels.db")
            .addMigrations(LocalDatabase.MIGRATION_1_2, LocalDatabase.MIGRATION_2_3)
            .enableMultiInstanceInvalidation()
            .allowMainThreadQueries()
            .build()
        // This instrumentation test shares the app database with earlier test classes.
        // Start from an isolated Room state so stale receipts/outbox/backup transactions
        // cannot make startup replay appear to have succeeded or failed spuriously.
        database.clearAllTables()
        // WebView IndexedDB survives activity restarts and can repopulate Room after
        // clearAllTables(). Give every integration run fresh identities so a previous
        // failed/retried run cannot restore stale working copies or daily aggregates.
        val runId = UUID.randomUUID().toString().replace("-", "")
        val vehicleRegistration = "MH" + runId.take(10).uppercase()
        val vehicleId = "feature:vehicle:$vehicleRegistration"
        val driverId = "coordinator-driver-$runId"
        val personId = "coordinator-person-$runId"
        val assignmentId = "coordinator-assignment-$runId"
        val tripId = "coordinator-trip-$runId"
        val tripCreateEventId = "coordinator-trip-create-$runId"
        val rideStartEventId = "coordinator-ride-start-$runId"
        val blockedRotationEventId = "coordinator-rotation-blocked-$runId"
        val rideEndEventId = "coordinator-ride-end-$runId"
        val shiftId = "coordinator-shift-$runId"
        val shiftStartKm = 45_000L
        val shiftStartOdometerKm = shiftStartKm
        val localNow = java.time.ZonedDateTime.now(java.time.ZoneId.of("Asia/Kolkata"))
        var boundary = localNow.withHour(4).withMinute(0).withSecond(0).withNano(0)
        if (boundary.isAfter(localNow)) boundary = boundary.minusDays(1)
        val boundaryAt = boundary.toInstant().toString()
        val startedAt = boundary.minusHours(1).toInstant().toString()
        val sourceCreatedAt = boundary.minusHours(2).toInstant().toString()
        val rotationEventId = "coordinator-shift-rotate-$runId"
        var activity: MainActivity? = null

        try {
            DriverWorkflowIdentityTestFixtures.seedOperatingPair(
                database, driverId, personId, vehicleRegistration,
                assignmentId, sourceCreatedAt,
            )
            val selectedRow = database.records().get("work:selected-driver")!!
            val selectedEnvelope = JSONObject(selectedRow.json)
            selectedEnvelope.getJSONObject("data").put("lockedShiftId", shiftId)
            database.records().put(StoredRecord(
                "work:selected-driver", selectedEnvelope.toString(), selectedRow.schemaVersion, sourceCreatedAt,
            ))
            val shiftContext = JSONObject()
                .put("schemaVersion", 1)
                .put("driverId", driverId)
                .put("assignmentId", assignmentId)
                .put("vehicleId", vehicleId)
            val state = JSONObject()
                .put("schemaVersion", 1)
                .put("revision", 0)
                .put("state", "shift_active")
                .put("shiftId", shiftId)
                .put("shiftStartedAt", startedAt)
                .put("shiftStartOdometerKm", shiftStartOdometerKm)
                .put("lastConfirmedOdometerKm", shiftStartOdometerKm)
                .put("shiftStartPersonalKm", 0)
                .put("shiftContext", shiftContext)
                .put("shiftAuthor", JSONObject().put("personId", personId).put("role", "driver"))
            database.records().put(StoredRecord(
                "driver-state", JSONObject().put("value", state).toString(), 1, startedAt,
            ))

            val launchedActivity = instrumentation.startActivitySync(
                Intent(app, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            ) as MainActivity
            activity = launchedActivity
            assertTrue(
                "Room-backed Work workspace should initialize before the integration events",
                awaitJavascript(launchedActivity, "document.querySelector('.driver-card') !== null", 30_000),
            )
            assertTrue(
                "The Room replay integration must run on the Android Capacitor platform",
                awaitJavascript(launchedActivity, "window.Capacitor?.isNativePlatform?.() === true", 5_000),
            )

            fun command(eventId: String, eventType: String, priorState: String, revision: Int,
                odometer: JSONObject? = null, rotation: JSONObject? = null): JSONObject {
                val transitionAt = java.time.Instant.now().toString()
                return JSONObject()
                    .put("schemaVersion", 1)
                    .put("workflowVersion", 2)
                    .put("commandId", eventId)
                    .put("eventId", eventId)
                    .put("eventType", eventType)
                    .put("originSurface", "pwa")
                    .put("transitionAt", transitionAt)
                    .put("expectedPriorState", priorState)
                    .put("expectedRevision", revision)
                    .put("idempotencyKey", eventId)
                    .apply {
                        if (odometer != null) put("odometer", odometer)
                        if (rotation != null) put("rotation", rotation)
                    }
            }

            fun commit(eventId: String, eventType: String, priorState: String, revision: Int,
                odometer: JSONObject? = null, rotation: JSONObject? = null) {
                val value = command(eventId, eventType, priorState, revision, odometer, rotation)
                val transitionAt = value.getString("transitionAt")
                val gps = if (DriverTransitionPolicy.requiresGpsEvidence(eventType)) JSONObject()
                    .put("latitude", 19.076)
                    .put("longitude", 72.8777)
                    .put("horizontalAccuracyM", 8.0)
                    .put("fixAt", transitionAt)
                    .put("provider", "room-coordinator-integration") else null
                val expression = """
                    (() => {
                      const plugin = window.Capacitor?.Plugins?.DriverWorkflow;
                      if (!plugin) { window.__coordinatorCommit = 'plugin_missing'; return; }
                      const command = __COMMAND__;
                      const gps = __GPS__;
                      window.__coordinatorCommit = 'pending';
                      plugin.queueIntent({ command })
                        .then(() => plugin.completeIntent({ eventId: '__EVENT_ID__', gps }))
                        .then(() => { window.__coordinatorCommit = 'committed'; })
                        .catch(error => { window.__coordinatorCommit = 'error:' + String(error); });
                    })()
                """.trimIndent()
                    .replace("__COMMAND__", value.toString())
                    .replace("__GPS__", gps?.toString() ?: "null")
                    .replace("__EVENT_ID__", eventId)
                instrumentation.runOnMainSync {
                    activity!!.getBridge().getWebView().evaluateJavascript(expression, null)
                }
                assertTrue(
                    "$eventType should commit through the production Capacitor Room adapter; " +
                        javascriptValue(activity!!, "window.__coordinatorCommit || 'pending'"),
                    awaitJavascript(activity!!, "window.__coordinatorCommit === 'committed'", 20_000),
                )
            }
            commit(tripCreateEventId, "trip_create", "shift_active", 0)
            commit(rideStartEventId, "start_ride", "going_to_pickup", 1)
            val blockedRotation = command(
                blockedRotationEventId, "shift_rotate", "trip_active", 2,
                JSONObject().put("schemaVersion", 1).put("readingKm", 45_100).put("businessKm", 100),
                JSONObject().put("schemaVersion", 1).put("outgoingShiftId", shiftId)
                    .put("outgoingShiftStartedAt", startedAt)
                    .put("outgoingStartOdometerKm", shiftStartOdometerKm)
                    .put("boundaryAt", boundaryAt),
            )
            val blockedExpression = """
                (() => {
                  const plugin = window.Capacitor?.Plugins?.DriverWorkflow;
                  if (!plugin) { window.__blockedRotation = 'plugin_missing'; return; }
                  plugin.queueIntent({ command: __COMMAND__ })
                    .then(() => { window.__blockedRotation = 'unexpectedly_accepted'; })
                    .catch(() => { window.__blockedRotation = 'rejected'; });
                })()
            """.trimIndent().replace("__COMMAND__", blockedRotation.toString())
            instrumentation.runOnMainSync {
                activity!!.getBridge().getWebView().evaluateJavascript(blockedExpression, null)
            }
            assertTrue(
                "The 04:00 rotation must remain blocked while the trip is active",
                awaitJavascript(activity!!, "window.__blockedRotation === 'rejected'", 10_000),
            )
            assertTrue(
                "A blocked rotation must not persist an intent",
                database.records().get("driver-intent:$blockedRotationEventId") == null,
            )
            commit(rideEndEventId, "end_ride", "trip_active", 2)
            val completedFare = JSONObject().put("farePaise", 0L).put("tollPaise", 0L)
                .put("tollPayer", "driver").put("parkingPaise", 0L).put("parkingPayer", "driver")
            DriverCancellationFeeStore.ensureCompletedTripFinancialDraft(database, tripId)
            DriverCancellationFeeStore.updateCompletedTripFinancialDraft(database, tripId, completedFare)
            DriverCancellationFeeStore.submitCompletedTripFinancials(database, tripId, completedFare)
            commit(
                rotationEventId, "shift_rotate", "shift_active", 3,
                JSONObject().put("schemaVersion", 1).put("readingKm", 45_100).put("businessKm", 100),
                JSONObject().put("schemaVersion", 1).put("outgoingShiftId", shiftId)
                    .put("outgoingShiftStartedAt", startedAt)
                    .put("outgoingStartOdometerKm", shiftStartOdometerKm)
                    .put("boundaryAt", boundaryAt),
            )
            val operationalDate = DriverWorkflowStore.operationalDateAt(startedAt)
            val encodedVehicle = java.net.URLEncoder.encode(vehicleId, "UTF-8")
            val dailyId = "work:daily-business-km:$encodedVehicle:$operationalDate"
            assertNull("04:00 shift rotation must not create GPS evidence", LocationEvidenceStore.getDriverEvent(database, rotationEventId))
            assertFalse("04:00 rotation must not carry GPS status", DriverWorkflowStore.listEvents(database).first { it.optString("eventId") == rotationEventId }.has("evidenceStatus"))
            val dailyRow = database.records().get(dailyId)
            assertNotNull("Room must atomically commit the allocated daily distance before replay", dailyRow)
            val daily = JSONObject(dailyRow!!.json).getJSONObject("data")
            assertEquals(100L, daily.getLong("totalBusinessKm"))
            assertEquals(0L, daily.getLong("unallocatedBusinessKm"))
            val dailyEntry = daily.getJSONArray("entries").getJSONObject(0)
            assertEquals(shiftId, dailyEntry.getString("shiftId"))
            assertEquals(100L, dailyEntry.getLong("businessKm"))
            assertEquals(0L, dailyEntry.optLong("personalKm", 0L))
            assertEquals("allocated", dailyEntry.getString("allocationStatus"))
            assertEquals(rotationEventId, dailyEntry.getString("shiftEndEventId"))
            val pendingOutbox = database.records().get("driver-outbox:4")
            assertNotNull("Room must persist the shift-rotation outbox before WebView replay", pendingOutbox)
            assertFalse("Shift-rotation outbox must remain pending until application consumers finish",
                JSONObject(pendingOutbox!!.json).optBoolean("delivered"))
            // The plugin writes the event/outbox to Room. Reloading the real WebView
            // reconstructs WorkApplicationRuntimeV1 and exercises its startup replay
            // through NativeDriverWorkflowRepository and WorkApplicationCoordinatorV1.
            instrumentation.runOnMainSync { activity!!.getBridge().getWebView().reload() }
            val workspaceReady = awaitJavascript(
                activity!!,
                "document.querySelector('.work-local-status.is-ready') !== null",
                60_000,
            )
            val workspaceStatus = javascriptValue(activity!!, "document.querySelector('.work-local-status')?.textContent || 'missing'")
            assertTrue("The restarted WebView should complete its Work startup recovery; status=$workspaceStatus", workspaceReady)
            val accrualId = "feature:maintenance:daily-accrual:$encodedVehicle:$operationalDate"
            val receiptId = "integration-receipt:logbook.work-driver-events.v1:$rotationEventId"
            val deadline = SystemClock.uptimeMillis() + 60_000
            var accrualRow: StoredRecord? = null
            var receiptRow: StoredRecord? = null
            var outboxRow: StoredRecord? = null
            var outboxDelivered = false
            while (SystemClock.uptimeMillis() < deadline) {
                accrualRow = database.records().get(accrualId)
                receiptRow = database.records().get(receiptId)
                outboxRow = database.records().get("driver-outbox:4")
                outboxDelivered = outboxRow != null && JSONObject(outboxRow!!.json).optBoolean("delivered")
                if (accrualRow != null && receiptRow != null && outboxDelivered) break
                SystemClock.sleep(100)
            }
            assertTrue("Work runtime should report ready after WebView restart: $workspaceStatus", !workspaceStatus.isNullOrBlank())
            assertTrue(
                "The replayed rotation outbox must be acknowledged after both consumers succeed; " +
                    "workspaceStatus=$workspaceStatus, outbox=${outboxRow?.json}, " +
                    "receipt=${receiptRow?.json}, accrual=${accrualRow?.json}",
                outboxDelivered,
            )
            assertNotNull("Shared Work coordinator must commit the Log Book consumer receipt; status=$workspaceStatus", receiptRow)
            assertNotNull("Shared Work coordinator must create the real Maintenance daily accrual; status=$workspaceStatus, receipt=${receiptRow?.json}, daily=${dailyRow.json}", accrualRow)
            val accrualEnvelope = JSONObject(accrualRow!!.json)
            assertFalse("Business-wide Maintenance accruals must remain unassigned even when triggered by a driver event", accrualEnvelope.has("createdBy"))
            val accrual = accrualEnvelope.getJSONObject("data")
            assertEquals("daily_accrual", accrual.getString("kind"))
            assertEquals(100L, accrual.getLong("businessKm"))
            assertEquals(0L, accrual.getLong("personalKm"))
            assertEquals(250L, accrual.getLong("ratePaisePerKm"))
            assertEquals(25_000L, accrual.getLong("amountPaise"))
            assertEquals(dailyId, accrual.getString("dailyBusinessKmRecordId"))
            assertEquals(2L, JSONObject(receiptRow!!.json).getJSONObject("data").getLong("schemaVersion"))
        } finally {
            if (activity != null) instrumentation.runOnMainSync { activity!!.finish() }
            runCatching { database.clearAllTables() }
            database.close()
        }
    }
    private fun javascriptValue(activity: MainActivity, expression: String): String? {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val webView: WebView = activity.getBridge().getWebView()
        val result = AtomicReference<String?>()
        val latch = CountDownLatch(1)
        instrumentation.runOnMainSync {
            webView.evaluateJavascript(expression) {
                result.set(it)
                latch.countDown()
            }
        }
        return if (latch.await(2, TimeUnit.SECONDS)) result.get() else null
    }
    private fun awaitJavascript(activity: MainActivity, expression: String, timeoutMs: Long): Boolean {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val webView: WebView = activity.getBridge().getWebView()
        val deadline = SystemClock.uptimeMillis() + timeoutMs
        while (SystemClock.uptimeMillis() < deadline) {
            val result = AtomicReference<String?>()
            val latch = CountDownLatch(1)
            instrumentation.runOnMainSync {
                webView.evaluateJavascript("Boolean($expression)") {
                    result.set(it)
                    latch.countDown()
                }
            }
            if (latch.await(2, TimeUnit.SECONDS) && result.get() == "true") return true
            SystemClock.sleep(100)
        }
        return false
    }
}