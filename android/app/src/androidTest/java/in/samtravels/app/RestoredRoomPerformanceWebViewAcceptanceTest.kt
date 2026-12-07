package `in`.samtravels.app

import android.content.Context
import android.content.Intent
import android.os.SystemClock
import android.view.View
import android.view.ViewGroup
import android.webkit.WebView
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.util.UUID
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference
@RunWith(AndroidJUnit4::class)
internal class RestoredRoomPerformanceWebViewAcceptanceTest : RestoredRoomPerformanceWebViewAcceptanceSupport() {

    @Test fun restoredRoomPoolDrivesTheActualAndroidPerformanceScreen() {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val context = ApplicationProvider.getApplicationContext<Context>()
        val fixture = instrumentation.context.assets.open("performance-calculation-v1-parity.json")
            .bufferedReader().use { JSONObject(it.readText()) }
        val fixtureRecords = fixture.getJSONArray("records"); val expected = fixture.getJSONObject("expected")
        val fixtureActiveVehicleIds = (0 until fixtureRecords.length()).map { fixtureRecords.getJSONObject(it) }
            .filter { it.getString("id").startsWith("feature:vehicle:") &&
                it.getJSONObject("data").optString("lifecycleState") == "active" }
            .map { it.getString("id") }.sorted()
        assertEquals("Performance fixture supplies exactly one active operating vehicle", listOf("feature:vehicle:MH01AB1234"), fixtureActiveVehicleIds)
        fun expectedRupees(key: String): String { val paise = expected.getInt(key); return "₹" + String.format(java.util.Locale.US, "%,d.%02d", paise / 100, paise % 100) }
        val vehicleId = "feature:vehicle:MH01AB1234"; val businessStartDate = fixture.getJSONObject("input").getString("businessStartDate")
        val periodFrom = fixture.getJSONObject("input").getString("periodFrom")
        val targetDate = fixture.getJSONObject("input").getString("periodTo")
        val databaseName = "sam-travels.db"

        // Register the same production participants MainActivity uses before
        // building either the source export or the restored application DB.
        NativeBusinessSettingsBackup.ensureRegistered()
        NativeVehicleBackup.ensureRegistered()
        NativeComplianceBackup.ensureRegistered()
        NativeMaintenanceBackup.ensureRegistered()
        NativeFinanceBackup.ensureRegistered()
        NativeBusinessExpensesBackup.ensureRegistered()
        NativePerformanceBackup.ensureRegistered()
        context.deleteDatabase(databaseName)
        var expectedGraph: Map<String, String> = emptyMap()
        val sourceDb = Room.inMemoryDatabaseBuilder(context, LocalDatabase::class.java)
            .allowMainThreadQueries().build()
        try {
            for (index in 0 until fixtureRecords.length()) {
                val row = JSONObject(fixtureRecords.getJSONObject(index).toString())
                sourceDb.records().put(StoredRecord(
                    row.getString("id"), row.toString(),
                    row.getInt("schemaVersion"), row.getString("updatedAt"),
                ))
            }
            val settingsAt = "2026-01-01T00:00:00.000Z"
            val settings = envelope(
                "feature:business-settings:business",
                JSONObject().put("schemaVersion", 1).put("businessStartDate", businessStartDate),
                settingsAt,
            )
            sourceDb.records().put(StoredRecord(
                settings.getString("id"), settings.toString(), 1, settings.getString("updatedAt"),
            ))
            val secondTripId = "work:trip-financial-obligation:parity-trip-2"
            val secondTripAt = targetDate + "T05:00:00.000Z"
            val secondTrip = envelope(
                secondTripId,
                JSONObject().put("schemaVersion", 1)
                    .put("tripId", "parity-trip-2")
                    .put("kind", "completed_ride_financials")
                    .put("status", "submitted")
                    .put("endRideEventId", "end-parity-2")
                    .put("createdAt", secondTripAt)
                    .put("tripContext", JSONObject().put("schemaVersion", 1)
                        .put("shiftId", "shift-parity-2").put("driverId", "driver-1")
                        .put("assignmentId", "assignment-1").put("vehicleId", vehicleId)
                        .put("operationalDate", targetDate))
                    .put("farePaise", 20_000),
                secondTripAt, businessDate = targetDate,
            )
            sourceDb.records().put(StoredRecord(
                secondTripId, secondTrip.toString(), 1, secondTripAt,
            ))
            val firstFinancial = (0 until fixtureRecords.length()).map { fixtureRecords.getJSONObject(it) }
                .first { it.optJSONObject("data")?.optString("kind") == "completed_ride_financials" }
            val firstFinancialData = firstFinancial.getJSONObject("data")
            persistTripLifecycle(
                sourceDb, firstFinancialData.getString("tripId"), firstFinancialData.getString("endRideEventId"),
                firstFinancialData.getJSONObject("tripContext"), firstFinancialData.getString("createdAt"), 1,
            )
            persistTripLifecycle(
                sourceDb, "parity-trip-2", "end-parity-2",
                secondTrip.getJSONObject("data").getJSONObject("tripContext"), secondTripAt, 4,
            )
            val targetExpenseId = "feature:business-expenses:entry:123e4567-e89b-42d3-a456-426614174094"
            val targetExpenseAt = targetDate + "T06:00:00.000Z"
            val targetExpense = envelope(
                targetExpenseId,
                JSONObject().put("schemaVersion", 1).put("kind", "business_expense")
                    .put("id", targetExpenseId).put("revision", 1)
                    .put("sourceKind", "miscellaneous").put("businessDate", targetDate)
                    .put("amountPaise", 1_000).put("currencyCode", "INR")
                    .put("effect", "charge").put("category", "Miscellaneous")
                    .put("vehicleId", vehicleId),
                targetExpenseAt, businessDate = targetDate,
            )
            sourceDb.records().put(StoredRecord(
                targetExpenseId, targetExpense.toString(), 1, targetExpenseAt,
            ))
            val exported = snapshot(sourceDb)
            expectedGraph = recordGraph(exported)
            // Restore through the same production coordinator used by BackupPlugin
            // into the exact database name opened by RoomStorePlugin in MainActivity.
            val destination = Room.databaseBuilder(context, LocalDatabase::class.java, databaseName)
                .addMigrations(LocalDatabase.MIGRATION_1_2, LocalDatabase.MIGRATION_2_3)
                .allowMainThreadQueries().build()
            try {
                val restored = NativeBackupRestoreCoordinator.restore(
                    destination, exported.snapshot, exported.manifest, { snapshot(destination) },
                )
                assertEquals("Production Room restore preserves every exported record", expectedGraph, recordGraph(snapshot(destination)))
                NativeBackupRestoreCoordinator.markVerified(destination, restored.checkpointId)
                NativeBackupRestoreCoordinator.discardVerified(destination, restored.checkpointId)
            } finally {
                destination.close()
            }
        } finally {
            sourceDb.close()
        }
        // Reopen the real app DB and pass its production startup-recovery gate
        // before the Activity/WebView is allowed to read it.
        val reopened = Room.databaseBuilder(context, LocalDatabase::class.java, databaseName)
            .addMigrations(LocalDatabase.MIGRATION_1_2, LocalDatabase.MIGRATION_2_3)
            .allowMainThreadQueries().build()
        try {
            assertEquals("Verified restore leaves no pending startup recovery", emptyList<String>(), NativeStartupRecovery.ensure(reopened))
            val restoredActiveVehicleIds = reopened.records().list().filter { row ->
                row.id.startsWith("feature:vehicle:") &&
                    JSONObject(row.json).optJSONObject("data")?.optString("lifecycleState") == "active"
            }.map { it.id }.sorted()
            assertEquals("Restored Room must contain exactly the designated active vehicle", listOf(vehicleId), restoredActiveVehicleIds)
            val reexported = snapshot(reopened)
            val graph = recordGraph(reexported)
            assertTrue("Business Start Date settings survive Room reopen", graph.containsKey("feature:business-settings:business"))
            assertTrue("Manual pre-business source survives Room reopen", graph.containsKey("feature:performance:pre-business-cost:123e4567-e89b-42d3-a456-426614174091"))
            assertTrue("EMI loan source survives Room reopen", graph.containsKey("feature:finance:loan:123e4567-e89b-42d3-a456-426614174092"))
            assertTrue("Compliance source survives Room reopen", graph.containsKey("feature:compliance:123e4567-e89b-42d3-a456-426614174093"))
            assertTrue("Target-date operating expense survives Room reopen", graph.containsKey("feature:business-expenses:entry:123e4567-e89b-42d3-a456-426614174094"))
            assertEquals("Re-export after startup recovery matches original source graph", expectedGraph, graph)
        } finally {
            reopened.close()
        }
        var activity: MainActivity? = null
        var stage = "launch application"
        try {
            val intent = Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            activity = instrumentation.startActivitySync(intent) as MainActivity
            val liveRoom = Room.databaseBuilder(context, LocalDatabase::class.java, databaseName)
                .addMigrations(LocalDatabase.MIGRATION_1_2, LocalDatabase.MIGRATION_2_3)
                .allowMainThreadQueries().build()
            try {
                val liveActiveVehicleIds = liveRoom.records().list().filter { row ->
                    row.id.startsWith("feature:vehicle:") &&
                        JSONObject(row.json).optJSONObject("data")?.optString("lifecycleState") == "active"
                }.map { it.id }.sorted()
                assertEquals("MainActivity must read the same single-active-vehicle Room snapshot", listOf(vehicleId), liveActiveVehicleIds)
            } finally {
                liveRoom.close()
            }
            val webViewRef = AtomicReference<WebView>()
            instrumentation.runOnMainSync {
                webViewRef.set(findWebView(activity!!.window.decorView))
            }
            val webView = webViewRef.get() ?: throw AssertionError("MainActivity did not attach its Capacitor WebView")
            stage = "wait for local workspace"
            waitFor(webView, 90) { it.getString("body").contains("Local workspace ready") }
            // Device setup is advisory: the explicit Continue to app action must
            // leave restored business data navigable even before optional location
            // permissions have been granted on a clean emulator.
            stage = "dismiss advisory device setup"
            evaluate(webView, """
                (() => {
                  const button = [...document.querySelectorAll("button")]
                    .find(item => item.textContent.trim() === "Continue to app");
                  if (!button) throw new Error("device_setup_continue_action_missing");
                  button.click();
                  return true;
                })()
            """.trimIndent())
            waitFor(webView) {
                evaluate(webView, "Boolean(document.querySelector('.device-setup-overlay, .device-setup-modal'))") == "false"
            }
            // Bootstrap must not add a demo vehicle beside the restored Room vehicle.
            val afterBootstrap = Room.databaseBuilder(context, LocalDatabase::class.java, databaseName)
                .addMigrations(LocalDatabase.MIGRATION_1_2, LocalDatabase.MIGRATION_2_3)
                .allowMainThreadQueries().build()
            try {
                val activeAfterBootstrap = afterBootstrap.records().list().filter { row ->
                    row.id.startsWith("feature:vehicle:") &&
                        JSONObject(row.json).optJSONObject("data")?.optString("lifecycleState") == "active"
                }.map { it.id }.sorted()
                assertEquals("Web bootstrap must preserve the restored single active vehicle", listOf(vehicleId), activeAfterBootstrap)
            } finally { afterBootstrap.close() }
            // Restored business data is available without enrolling or activating an Admin person.
            stage = "open business workspace without Admin identity"
            evaluate(webView, """
                document.querySelectorAll(".bottom-navigation-item").forEach(item => {
                  if (item.textContent.trim() === "Business") item.click();
                });
                true
            """.trimIndent())
            waitFor(webView) {
                it.getString("body").contains("Business") &&
                    evaluate(webView, "Boolean(document.querySelector('.admin-replacement-shell'))") == "true"
            }
            val hasPersonSetup = evaluate(webView, """
                [...document.querySelectorAll("label")].some(node =>
                  node.textContent.includes("Person name") || node.textContent.includes("Select person") ||
                  node.textContent.includes("Active role"))
            """.trimIndent())
            assertEquals("Restored business workspace does not require an Admin person", "false", hasPersonSetup)
            stage = "open Performance screen"
            evaluate(webView, """
                (() => {
                  const nav = document.querySelector('nav[aria-label="Primary navigation"]');
                  const button = [...(nav?.querySelectorAll("button") || [])]
                    .find(item => item.textContent.trim() === "Performance");
                  if (!button) throw new Error("performance_navigation_missing");
                  button.click();
                  return true;
                })()
            """.trimIndent())
            waitFor(webView) { it.getString("performance") == "Performance overview" }
            stage = "set Performance reporting dates"
            val dateInputsSet = evaluate(webView, """
                (() => {
                  const fields = [...document.querySelectorAll(".performance-period-form input[type=date]")];
                  if (fields.length !== 2) throw new Error("performance_period_inputs_missing");
                  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
                  setter.call(fields[0], "$periodFrom");
                  fields[0].dispatchEvent(new Event("input", { bubbles: true }));
                  fields[0].dispatchEvent(new Event("change", { bubbles: true }));
                  setter.call(fields[1], "$targetDate");
                  fields[1].dispatchEvent(new Event("input", { bubbles: true }));
                  fields[1].dispatchEvent(new Event("change", { bubbles: true }));
                  return fields.map(field => field.value);
                })()
            """.trimIndent())
            assertEquals("Performance date inputs accept the restored reporting range", JSONArray().put(periodFrom).put(targetDate).toString(), dateInputsSet)
            stage = "run actual Performance calculation"
            evaluate(webView, """
                (() => {
                  const button = [...document.querySelectorAll(".performance-period-form button")]
                    .find(item => item.textContent.includes("Refresh performance"));
                  if (!button) throw new Error("performance_refresh_button_missing");
                  button.click();
                  return true;
                })()
            """.trimIndent())
            val calculated = waitFor(webView, 90) {
                (it.getString("lifetime").contains("Lifetime eligible costs") ||
                    it.getString("lifetime").contains("Verified lifetime cost subtotal")) ||
                    it.getString("error").isNotBlank()
            }
            assertTrue("Actual Android Performance calculation failed: ${calculated.optString("error")}",
                calculated.getString("lifetime").contains("${expectedRupees("lifetimeCostPaise")}"))

            stage = "verify Performance totals and source provenance"
            val output = JSONObject(evaluate(webView, """
                (() => ({
                  selected: document.querySelector(".performance-kpi-grid")?.innerText || "",
                  lifetime: document.querySelector(".performance-lifetime-grid")?.innerText || "",
                  lifetimePosition: document.querySelector(".performance-position")?.innerText || "",
                  provenance: document.querySelector(".performance-provenance")?.textContent || "",
                  recoveryWindow: document.querySelector(".performance-meta")?.innerText || ""
                }))()
            """.trimIndent()))
            assertTrue("Selected period revenue should be ₹200.00: " + output.getString("selected"), output.getString("selected").contains("${expectedRupees("periodRevenuePaise")}"))
            assertTrue("Selected period cost should be ₹10.00: " + output.getString("selected"), output.getString("selected").contains("${expectedRupees("periodCostPaise")}"))
            assertTrue("Selected period net must be withheld while required source readiness is incomplete: " + output.getString("selected"), output.getString("selected").contains("Unavailable"))
            assertTrue("Lifetime revenue should be ₹300.00: " + output.getString("lifetime"), output.getString("lifetime").contains("${expectedRupees("lifetimeRevenuePaise")}"))
            assertTrue("Lifetime eligible cost should be ₹274.00: " + output.getString("lifetime"), output.getString("lifetime").contains("${expectedRupees("lifetimeCostPaise")}"))
            assertTrue("Lifetime net must be withheld while required source readiness is incomplete: " + output.getString("lifetime"), output.getString("lifetime").contains("Unavailable"))
            assertTrue("Lifetime target accumulation remains visible: " + output.getString("lifetime"), output.getString("lifetime").contains("${expectedRupees("lifetimeTargetPaise")}"))
            assertTrue("Lifetime target achievement must be withheld until breakeven and working-day dependencies are available: " + output.getString("lifetimePosition"), output.getString("lifetimePosition").contains("Unavailable"))
            assertTrue("Performance output retains manual source provenance", output.getString("provenance").contains("feature:performance:pre-business-cost:123e4567-e89b-42d3-a456-426614174091"))
            assertTrue("Performance output retains EMI schedule provenance", output.getString("provenance").contains("feature:finance:loan:123e4567-e89b-42d3-a456-426614174092:emi:1:v1"))
            assertTrue("Performance output retains Compliance source provenance", output.getString("provenance").contains("feature:compliance:123e4567-e89b-42d3-a456-426614174093"))
            stage = "verify manual-only recovery presentation"
            evaluate(webView, """
                (() => {
                  const tab = [...document.querySelectorAll('[role="tab"]')]
                    .find(item => item.textContent.trim() === "Pre-business recovery");
                  if (!tab) throw new Error("pre_business_recovery_tab_missing");
                  tab.click();
                  return true;
                })()
            """.trimIndent())
            val recovery = JSONObject(evaluate(webView, """
                (() => ({
                  summary: document.querySelector(".performance-recovery-summary")?.innerText || "",
                  rows: document.querySelector(".performance-recovery tbody")?.innerText || ""
                }))()
            """.trimIndent()))
            assertTrue("Recovery presentation must not reintroduce canonical EMI/Compliance totals into the manual recovery summary: " + recovery.getString("summary"), !recovery.getString("summary").contains("${expectedRupees("recoveryTotalPaise")}"))
            assertTrue("Recovery presentation shows Business Start Date", recovery.getString("summary").contains(businessStartDate))
            assertTrue("Recovery presentation shows the 18-month end boundary", recovery.getString("summary").contains(targetDate))
            assertTrue("Recovery table has no allocation on its exclusive end date", recovery.getString("rows").isEmpty())
        } catch (error: Throwable) {
            throw AssertionError("Restored Room Performance WebView acceptance failed at $stage: ${error.message}", error)
        } finally {
            activity?.let { instance ->
                instrumentation.runOnMainSync { instance.finish() }
            }
            runCatching { SecureCredentialVault(context).remove("sam-travels-admin-pin-v1") }
            context.deleteDatabase(databaseName)
        }
    }
}