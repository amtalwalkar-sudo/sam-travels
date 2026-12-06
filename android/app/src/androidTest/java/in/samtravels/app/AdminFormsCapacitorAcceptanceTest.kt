package `in`.samtravels.app
import android.content.Intent
import android.os.SystemClock
import android.webkit.WebView
import androidx.room.Room
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONArray
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.util.UUID
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference
@RunWith(AndroidJUnit4::class)
class AdminFormsCapacitorAcceptanceTest {
    @Test fun replacementAdminFormsUseRoomBackedWebView() {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val app = instrumentation.targetContext.applicationContext
        app.deleteDatabase("sam-travels.db")
        var db = Room.databaseBuilder(app, LocalDatabase::class.java, "sam-travels.db")
            .addMigrations(LocalDatabase.MIGRATION_1_2, LocalDatabase.MIGRATION_2_3)
            .enableMultiInstanceInvalidation().allowMainThreadQueries().build()
        AdminTestUiControlSupport.resetDriverStateToIdle(db, java.time.Instant.now().toString())
        val marker = "Admin Android " + UUID.randomUUID().toString().take(8)
        var activity = instrumentation.startActivitySync(
            Intent(app, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
        ) as MainActivity
        try {
            assertTrue("Drive loads", await(activity, "!!document.querySelector('.driver-card')", 30000))
            eval(activity, "document.querySelectorAll('.bottom-navigation-item').forEach(n=>{if(n.textContent.trim()==='Business')n.click()})")
            assertTrue("Admin loads", await(activity, "!!document.querySelector('.admin-replacement-shell')", 15000))
            assertTrue("Business workspace has no person enrollment or role activation controls",
                await(activity, "!Array.from(document.querySelectorAll('label')).some(n=>n.textContent.includes('Person name') || n.textContent.includes('Select person') || n.textContent.includes('Active role'))", 10000))
            val sections = listOf("business-setup" to "Business start date", "vehicle" to "Set up vehicle",
                "driver" to "Set up driver", "compliance" to "Configure exactly one active Vehicle before recording compliance.",
                "finance" to "Platform Fees", "maintenance" to "Add a vehicle before recording maintenance.")
            sections.forEach { (id, expected) ->
                eval(activity, "document.getElementById('admin-section-trigger-$id')?.click()")
                assertTrue("Section $id", await(activity,
                    "(()=>{const p=document.getElementById('admin-section-panel-$id');return !!p&&!p.hidden&&p.textContent.includes('$expected')})()", 10000))
            }
            eval(activity, "document.getElementById('admin-section-trigger-business-setup')?.click()")
            assertTrue("Settings form", await(activity, "document.body.innerText.includes('Business start date')", 15000))
            set(activity, "Business start date", "2024-01-01")
            clickMatching(activity, "Set business start date|Save changes")
            assertTrue("Setting saved", await(activity, "document.body.innerText.includes('Business start date saved')", 15000))
            assertRoomOperationReceiptExists(db, "feature:business-settings:business", setOf("create", "update"))
            eval(activity, "document.getElementById('admin-section-trigger-vehicle')?.click()")
            AdminTestUiControlSupport.retireProfileVehicle(
                { label, value -> set(activity, label, value) },
                { label -> click(activity, label) },
                { script -> eval(activity, script) },
                { script, timeout -> await(activity, script, timeout) },
            )
            click(activity, "Set up vehicle")
            val registration = "MH" + UUID.randomUUID().toString().replace("-", "").take(8).uppercase()
            set(activity, "Registration number", registration)
            set(activity, "Make", "Acceptance")
            set(activity, "Model", "Car")
            set(activity, "Vehicle type", "Car")
            set(activity, "Fuel type", "CNG")
            set(activity, "Year of manufacture", "2024")
            set(activity, "Ownership", "Owned")
            click(activity, "Create vehicle")
            assertTrue("Vehicle saved", await(activity, "document.body.innerText.includes('$registration')", 15000))
            val vehicleRecordId = "feature:vehicle:" + registration
            assertTrue("Vehicle persisted", db.records().get(vehicleRecordId) != null)
            assertRoomOperationReceiptExists(db, vehicleRecordId)
            eval(activity, "document.getElementById('admin-section-trigger-driver')?.click()")
            click(activity, "Set up driver")
            set(activity, "Driver name", marker + " Driver")
            set(activity, "Driving licence number", "LIC-" + marker)
            set(activity, "Mobile number", "9990001111")
            click(activity, "Save driver")
            assertTrue("Driver saved", await(activity, "document.body.innerText.includes('Driver created')", 15000))
            val configuredVehicleRows = db.records().list().filter { row ->
                if (row.id != vehicleRecordId) return@filter false
                val data = org.json.JSONObject(row.json).optJSONObject("data") ?: return@filter false
                data.optString("lifecycleState") == "active"
            }
            assertEquals("One active vehicle", 1, configuredVehicleRows.size)
            val configuredDriverRows = db.records().list().filter { row ->
                val data = org.json.JSONObject(row.json).optJSONObject("data") ?: return@filter false
                data.optString("name") == marker + " Driver" &&
                    data.optString("lifecycleState") == "active"
            }
            assertEquals("One active driver", 1, configuredDriverRows.size)
            val driverRecordId = configuredDriverRows.single().id
            assertRoomOperationReceiptExists(db, driverRecordId)
            assertTrue("Driver and vehicle are paired automatically",
                await(activity, "document.body.innerText.includes('Single Driver used for Work')", 15000))
            val configuredDriverData = org.json.JSONObject(configuredDriverRows.single().json).getJSONObject("data")
            val selectedWorkDriver = db.records().get("work:selected-driver")
            assertNotNull("Selection exists", selectedWorkDriver)
            val selectedWorkDriverData = org.json.JSONObject(selectedWorkDriver!!.json).getJSONObject("data")
            assertEquals("Selection matches",
                configuredDriverData.getString("driverId"), selectedWorkDriverData.getString("driverId"))
            val assignmentHistory = db.records().get("feature:driver-records:assignment:" + configuredDriverData.getString("driverId"))
            assertNotNull("Assignment exists", assignmentHistory)
            val assignment = org.json.JSONObject(assignmentHistory!!.json).getJSONObject("data").getJSONArray("assignments").getJSONObject(0)
            assertEquals("Vehicle assigned", vehicleRecordId, assignment.getString("vehicleId"))
            assertFalse("Assignment open", assignment.has("unassignedAt"))
            val fuelRecovery = AdminEntryPathAuditTestSupport.assertFuelDraftAndPostCommitRecovery(
                activity, this, db, vehicleRecordId,
            )
            activity = fuelRecovery.first
            val fuelRecordId = fuelRecovery.second
            val closingFuelRecordId = AdminEntryPathAuditTestSupport.submitClosingFuelCheckpoint(
                activity, this, db, vehicleRecordId,
            )
            eval(activity, "document.getElementById('admin-section-trigger-compliance')?.click()")
            assertTrue("Compliance vehicle", await(activity,
                "document.querySelector('#admin-section-panel-compliance .admin-operating-vehicle-context')?.textContent.includes('$registration')", 10000))
            assertTrue("No selector", await(activity,
                "!document.querySelector('#admin-section-panel-compliance .admin-operating-vehicle-context select')", 10000))
            click(activity, "Add compliance / renewal")
            set(activity, "Compliance type / name", marker + " Insurance")
            set(activity, "Valid from", "2026-11-15")
            set(activity, "Valid until", "2027-11-15")
            set(activity, "Total cost (₹)", "12000")
            set(activity, "Document reference (optional)", "INS-" + marker)
            click(activity, "Save record")
            assertTrue("Compliance saved", await(activity, "document.body.innerText.includes('Compliance record saved')", 15000))
            val savedCompliance = db.records().list().singleOrNull { row ->
                val data = org.json.JSONObject(row.json).optJSONObject("data") ?: return@singleOrNull false
                row.id.startsWith("feature:compliance:") && data.optString("complianceName") == marker + " Insurance"
            }
            assertNotNull("Compliance saved", savedCompliance)
            val savedComplianceData = org.json.JSONObject(savedCompliance!!.json).getJSONObject("data")
            assertEquals("Compliance vehicle link", vehicleRecordId,
                savedComplianceData.getString("vehicleId"))
            assertRoomOperationReceiptExists(db, savedCompliance!!.id)
            assertTrue("Challan form", await(activity,
                "document.body.innerText.includes('Challan amount (₹)')&&document.body.innerText.includes('Save expense')", 15000))
            eval(activity, "document.getElementById('admin-section-trigger-finance')?.click()")
            assertTrue("Finance vehicle", await(activity,
                "document.querySelector('#admin-section-panel-finance .admin-vehicle-context')?.textContent.includes('$registration') && !document.querySelector('#admin-section-panel-finance #admin-vehicle')", 10000))
            click(activity, "Add loan")
            set(activity, "Loan name", marker + " Loan")
            set(activity, "Lender name", "Acceptance Bank")
            set(activity, "Original principal (₹)", "100000")
            set(activity, "Annual interest rate (%)", "12")
            set(activity, "Tenure (months)", "12")
            set(activity, "Loan start date", "2026-01-01")
            set(activity, "First EMI date (first day of month)", "2026-02-01")
            click(activity, "Save loan details")
            assertTrue("Loan saved", await(activity, "document.body.innerText.includes('$marker Loan')", 15000))
            val loanRecord = db.records().list().singleOrNull { row ->
                val data = org.json.JSONObject(row.json).optJSONObject("data") ?: return@singleOrNull false
                row.id.startsWith("feature:finance:loan:") &&
                    data.optJSONObject("details")?.optString("loanName") == marker + " Loan"
            }
            assertNotNull("Loan persisted", loanRecord)
            assertRoomOperationReceiptExists(db, loanRecord!!.id)
            assertTrue("Loan actions", await(activity,
                "document.body.innerText.includes('Record payment')&&document.body.innerText.includes('Prepay principal')&&document.body.innerText.includes('Settle & close')", 15000))

            // Exercise the remaining payment and prepayment form lifecycles through
            // the native-hosted WebView, then prove their feature records are durable in Room.
            click(activity, "Record payment")
            set(activity, "Payment date", "2026-02-01")
            set(activity, "Amount paid (₹)", "10000")
            // A payment amount is not automatically an EMI allocation. Explicitly allocate
            // the due installment so the following prepayment preview satisfies its contract.
            click(activity, "Suggest oldest-due-first allocation")
            assertTrue("Due EMI allocation suggested", await(activity,
                "document.body.innerText.includes('Suggested oldest-due-first allocation')&&document.body.innerText.includes('EMI #1')", 20000))
            click(activity, "Save payment")
            assertTrue("Loan payment saved", await(activity,
                "document.body.innerText.includes('Payment recorded atomically')", 20000))
            val paymentRecord = db.records().list().singleOrNull { row ->
                row.id.startsWith("feature:finance:payments:")
            }
            assertNotNull("Payment form persisted a finance payment record", paymentRecord)
            val paymentLedger = org.json.JSONObject(paymentRecord!!.json).optJSONObject("data")
            val paymentEntries = paymentLedger?.optJSONArray("entries")
            val firstPayment = paymentEntries?.optJSONObject(0)
            assertTrue("Payment persists an explicit due-EMI allocation",
                (firstPayment?.optJSONArray("allocations")?.length() ?: 0) > 0)
            assertTrue("Payment record remains readable from the authoritative Room repository",
                db.records().get(paymentRecord.id) != null)

            click(activity, "Prepay principal")
            set(activity, "Prepayment date", "2026-02-01")
            set(activity, "Principal amount (₹)", "1000")
            click(activity, "Preview prepayment")
            assertTrue("Prepayment preview rendered", await(activity,
                "document.body.innerText.includes('Review before confirmation')", 20000))
            click(activity, "Confirm prepayment")
            assertTrue("Prepayment committed", await(activity,
                "document.body.innerText.includes('Principal prepayment and revised schedule committed atomically')", 20000))
            val prepaymentRecord = db.records().list().singleOrNull { row ->
                row.id.startsWith("feature:finance:prepayments:")
            }
            assertNotNull("Prepayment form persisted a finance prepayment record", prepaymentRecord)
            assertTrue("Prepayment state remains readable from the authoritative Room repository",
                db.records().get(prepaymentRecord!!.id) != null)
            set(activity, "Fee date", "2026-11-15")
            set(activity, "Vehicle", vehicleRecordId)
            set(activity, "Fee amount (₹)", "120")
            set(activity, "Trip / settlement reference", "FEE-" + marker)
            set(activity, "Note", marker + " platform fee")
            assertTrue("Fee inputs: " + javascriptValue(activity, "(()=>{const s=[...document.querySelectorAll('.admin-capability-panel')].find(n=>n.querySelector('h3')?.textContent==='Platform Fees');const f=s?.querySelector('form');return [...(f?.querySelectorAll(':invalid')??[])].map(e=>e.closest('label')?.textContent||e.name||e.type).join(',')})()"), await(activity, "[...document.querySelectorAll('.admin-capability-panel')].find(n=>n.querySelector('h3')?.textContent==='Platform Fees')?.querySelector('form')?.checkValidity()", 10000))
            assertTrue("Fee enabled", await(activity, "[...document.querySelectorAll('.admin-capability-panel')].find(n=>n.querySelector('h3')?.textContent==='Platform Fees')?.querySelector('button[type=submit]')?.disabled===false", 15000))
            val adminFeeRecovery = AdminEntryPathAuditTestSupport.assertPlatformFeePostCommitRecovery(
                activity, this, db, marker,
            )
            activity = adminFeeRecovery.first
            val adminFeeRecordId = adminFeeRecovery.second
            set(activity, "Expense date", "2026-11-15")
            set(activity, "Category", "Parking " + marker)
            set(activity, "Amount (₹)", "50")
            set(activity, "Vehicle", vehicleRecordId, 1)
            set(activity, "Description", marker + " parking")
            set(activity, "Receipt / source reference", "PARK-" + marker)
            click(activity, "Save expense")
            assertTrue("Misc expense saved", await(activity, "document.body.innerText.includes('Saved.')", 15000))
            eval(activity, "document.getElementById('admin-section-trigger-maintenance')?.click()")
            click(activity, "Start service visit")
            set(activity, "Maintenance type", marker + " service")
            set(activity, "Date", "2026-11-15")
            set(activity, "Provider / garage (optional)", "Acceptance Garage")
            set(activity, "Odometer km (optional)", "55000")
            set(activity, "Description", marker + " service visit")
            set(activity, "Item 1", "Oil and filter")
            set(activity, "Amount (₹)", "1200")
            click(activity, "Save maintenance record")
            assertTrue("Visit saved", await(activity, "document.body.innerText.includes('Service visit saved')", 15000))
            eval(activity, """(()=>{const s=document.querySelectorAll('#admin-section-panel-maintenance .admin-vehicle-context select')[0];if(!s)return false;Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(s,'expense');s.dispatchEvent(new Event('change',{bubbles:true}));return true})()""")
            click(activity, "Start general expense")
            set(activity, "Expense name", marker + " tyre repair")
            set(activity, "Date", "2026-11-15")
            set(activity, "Provider / garage (optional)", "Acceptance Garage")
            set(activity, "Odometer km (optional)", "55100")
            set(activity, "Amount (₹)", "4000")
            set(activity, "Description", marker + " tyre receipt")
            click(activity, "Save maintenance record")
            assertTrue("Expense saved", await(activity, "document.body.innerText.includes('Maintenance expense saved')", 15000))
            click(activity, "Change per-kilometre rate")
            set(activity, "New rate (₹ per km)", "2.50")
            click(activity, "Save rate")
            assertTrue("Rate saved", await(activity, "document.body.innerText.includes('Per-kilometre rate saved with effective-date history')", 15000))
            try {
                Stage3AndroidUiBackupAcceptance.assertPerformanceAndRestore(
                    db, vehicleRecordId, fuelRecordId, listOf(fuelRecordId, closingFuelRecordId), adminFeeRecordId,
                    evaluate = { script -> eval(activity, script) },
                    waitFor = { script, timeout -> await(activity, script, timeout) },
                    click = { label -> clickMatching(activity, label) },
                    readCalculation = {
                        javascriptValue(activity,
                            "JSON.stringify({dashboard:document.querySelector('.performance-dashboard')?.innerText??'',provenance:document.querySelector('#performance-provenance')?.textContent??''})").orEmpty()
                    },
                )
            } catch (e: Throwable) { android.util.Log.e("Stage3", e.toString(), e); throw e }
            db = Room.databaseBuilder(app, LocalDatabase::class.java, "sam-travels.db")
                .addMigrations(LocalDatabase.MIGRATION_1_2, LocalDatabase.MIGRATION_2_3)
                .enableMultiInstanceInvalidation().allowMainThreadQueries().build()
            val businessSettings = db.records().get("feature:business-settings:business")
            assertNotNull("Business date restored", businessSettings)
            assertEquals("Business date matches", "2024-01-01",
                org.json.JSONObject(businessSettings!!.json).getJSONObject("data").getString("businessStartDate"))
            val records = db.records().list().joinToString("\n") { it.json }
            listOf(registration, marker + " Driver", marker + " Insurance",
                marker + " Loan", "FEE-" + marker, "PARK-" + marker, marker + " service visit")
                .forEach { assertTrue("Room persists " + it, records.contains(it)) }
            activity = TripFinancialCorrectionAcceptanceSupport.assertTripFinancialCorrection(
                activity, this, db, configuredDriverData.getString("driverId"), vehicleRecordId, assignmentHistory.id,
                verifyBackupRestore = true,
            )
            val backup = NativeBackupCoverage.exportBusinessRecords(db) { false }
            NativeBackupCoverage.validateBusinessRecords(backup)
            val submittedIds = db.records().list().filter { it.json.contains(marker) || it.json.contains(registration) }.map { it.id }
            NativeBackupCoverage.replaceBusinessRecords(db, JSONArray())
            submittedIds.forEach { id -> assertTrue("Clears " + id, db.records().get(id) == null) }
            NativeBackupCoverage.replaceBusinessRecords(db, backup)
            val restoredJson = db.records().list().joinToString("\\n") { it.json }
            listOf(marker + " Driver", marker + " Insurance", marker + " Loan",
                "FEE-" + marker, "PARK-" + marker, marker + " service visit")
                .forEach { assertTrue("Restores " + it, restoredJson.contains(it)) }
        } finally {
            db.records().list().filter { it.json.contains(marker) }.forEach { db.records().remove(it.id) }
            NativeStartupRecovery.invalidate(db)
            instrumentation.runOnMainSync { activity.finish() }
            db.close()
        }
    }
    internal fun set(activity: MainActivity, label: String, value: String, index: Int = 0) =
        AdminTestUiControlSupport.set(
            activity, label, value, index,
            await = { script, timeout -> await(activity, script, timeout) },
            javascriptValue = { script -> javascriptValue(activity, script) },
        )
    internal fun click(activity: MainActivity, label: String, index: Int = 0) {
        val name = label.replace("'", "\\'")
        assertTrue("Loads: " + label, await(activity,
            "[...document.querySelectorAll('button')].some(n=>n.textContent.trim()==='$name'&&!n.disabled)", 15000))
        val js = """(()=>{const a=[...document.querySelectorAll('button')].filter(n=>n.textContent.trim()==='$name');if(!a[$index])return false;a[$index].click();return true})()"""
        check(javascriptValue(activity, js) == "true") { "Missing Admin action: " + label }
    }
    internal fun clickMatching(activity: MainActivity, pattern: String) {
        val alternatives = pattern.split('|').map(String::trim).filter(String::isNotEmpty)
        require(alternatives.isNotEmpty()) { "At least one Admin action label is required" }
        val jsLabels = alternatives.joinToString(",") { label ->
            "'" + label.replace("\\", "\\\\").replace("'", "\\'") + "'"
        }
        val js = """(()=>{const labels=[$jsLabels];const norm=s=>(s||'').replace(/\\s+/g,' ').trim().toLocaleLowerCase();const b=[...document.querySelectorAll('button')].find(n=>!n.disabled&&labels.some(label=>norm(n.innerText||n.textContent).includes(norm(label))));if(!b)return false;b.click();return true})()"""
        val readyJs = js.replace("if(!b)return false;b.click();return true", "return !!b")
        val ready = await(activity, readyJs, 45000)
        val clicked = ready && javascriptValue(activity, js) == "true"
        if (!clicked) {
            val diagnostic = javascriptValue(activity,
                """JSON.stringify([...document.querySelectorAll('button')].map(n=>({text:(n.innerText||n.textContent||'').trim(),disabled:n.disabled,aria:n.getAttribute('aria-label')})))""")
            error("Missing enabled Admin action: " + alternatives.joinToString(", ") + "; buttons=" + diagnostic)
        }
    }
    internal fun eval(activity: MainActivity, script: String) {
        val webView = activity.getBridge().getWebView()
        val latch = CountDownLatch(1)
        InstrumentationRegistry.getInstrumentation().runOnMainSync {
            webView.evaluateJavascript(script) { latch.countDown() }
        }
        check(latch.await(15, TimeUnit.SECONDS))
    }
    internal fun javascriptValue(activity: MainActivity, expression: String): String? {
        val webView = activity.getBridge().getWebView()
        val result = AtomicReference<String?>()
        val latch = CountDownLatch(1)
        InstrumentationRegistry.getInstrumentation().runOnMainSync {
            webView.evaluateJavascript(expression) { result.set(it); latch.countDown() }
        }
        return if (latch.await(15, TimeUnit.SECONDS)) result.get() else null
    }
    internal fun await(activity: MainActivity, expression: String, timeoutMs: Long): Boolean {
        val deadline = SystemClock.uptimeMillis() + timeoutMs
        while (SystemClock.uptimeMillis() < deadline) {
            if (javascriptValue(activity, "Boolean($expression)") == "true") return true
            SystemClock.sleep(100)
        }
        return false
    }
}