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
            eval(activity, "document.querySelectorAll('.bottom-navigation-item').forEach(n=>{if(n.textContent.trim()==='Admin')n.click()})")
            assertTrue("Admin loads", await(activity, "!!document.querySelector('.admin-replacement-shell')", 15000))
            check(javascriptValue(activity, """(()=>{const set=(labelText,value)=>{const l=[...document.querySelectorAll('label')].find(n=>n.textContent.includes(labelText));const i=l?.querySelector('input');if(!i)return false;Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,value);i.dispatchEvent(new Event('input',{bubbles:true}));return true};const l=[...document.querySelectorAll('label')].find(n=>n.textContent.includes('Admin role'));const i=l?.querySelector('input[type=checkbox]');if(!i)return false;i.click();return set('Person name','$marker Admin')&&set('Set initial Admin PIN','4831')})()""")=="true") { "Admin enrollment fields unavailable" }
            eval(activity, "document.querySelector('form button')?.click()")
            assertTrue("Admin enrollment", await(activity, "document.querySelector('[role=status]')?.textContent.includes('Person enrolled')", 15000))
            assertTrue("Admin activation controls", await(activity, "(()=>{const l=[...document.querySelectorAll('label')].find(n=>n.textContent.includes('Select person'));return !!l?.querySelector('select')&&[...l.querySelectorAll('option')].some(o=>o.textContent.trim()==='$marker Admin')})()", 15000))
            check(javascriptValue(activity, """(()=>{const find=t=>[...document.querySelectorAll('label')].find(n=>n.textContent.includes(t));const p=find('Select person')?.querySelector('select');const r=find('Active role')?.querySelector('select');if(!p||!r)return false;const set=(s,v)=>{Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(s,v);s.dispatchEvent(new Event('input',{bubbles:true}));s.dispatchEvent(new Event('change',{bubbles:true}))};const o=[...p.options].find(o=>o.textContent.trim()==='$marker Admin');if(!o)return false;set(p,o.value);set(r,'admin');return true})()""")=="true") { "Admin activation selectors unavailable" }
            assertTrue("Admin PIN appears", await(activity, "[...document.querySelectorAll('label')].some(n=>n.textContent.trim()==='Admin PIN')", 5000))
            check(javascriptValue(activity, """(()=>{const l=[...document.querySelectorAll('label')].find(n=>n.textContent.trim()==='Admin PIN');const i=l?.querySelector('input');if(!i)return false;Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,'4831');i.dispatchEvent(new Event('input',{bubbles:true}));l.closest('form')?.querySelector('button')?.click();return true})()""")=="true") { "Admin PIN input unavailable" }
            assertTrue("Admin activation", await(activity, "document.querySelector('[role=status]')?.textContent.includes('Role activated')", 15000))
            val sections = listOf("business-setup" to "Business start date", "vehicle" to "Add vehicle",
                "driver" to "Add driver", "compliance" to "Configure exactly one active Vehicle before recording compliance.",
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
            click(activity, "Add vehicle")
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
            assertTrue("Vehicle Room identity", db.records().get(vehicleRecordId) != null)
            assertRoomOperationReceiptExists(db, vehicleRecordId)
            eval(activity, "document.getElementById('admin-section-trigger-driver')?.click()")
            click(activity, "Add driver")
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
            click(activity, "Configure for Work")
            assertTrue("Admin configures Work Driver",
                await(activity, "document.body.innerText.includes('$marker Driver is configured with $registration for Work.')", 15000))
            val configuredDriverData = org.json.JSONObject(configuredDriverRows.single().json).getJSONObject("data")
            val selectedWorkDriver = db.records().get("work:selected-driver")
            assertNotNull("Admin writes the authoritative Work selection record", selectedWorkDriver)
            val selectedWorkDriverData = org.json.JSONObject(selectedWorkDriver!!.json).getJSONObject("data")
            assertEquals("Work selection references the sole active Driver",
                configuredDriverData.getString("driverId"), selectedWorkDriverData.getString("driverId"))
            val assignmentHistory = db.records().get("feature:driver-records:assignment:" + configuredDriverData.getString("driverId"))
            assertNotNull("Admin creates the current Driver–Vehicle assignment", assignmentHistory)
            val assignment = org.json.JSONObject(assignmentHistory!!.json).getJSONObject("data").getJSONArray("assignments").getJSONObject(0)
            assertEquals("Active Vehicle assigned", vehicleRecordId, assignment.getString("vehicleId"))
            assertFalse("Current assignment remains open", assignment.has("unassignedAt"))
            val fuelRecovery = AdminEntryPathAuditTestSupport.assertFuelDraftAndPostCommitRecovery(
                activity, this, db, vehicleRecordId, marker + " Admin",
            )
            activity = fuelRecovery.first
            val fuelRecordId = fuelRecovery.second
            val closingFuelRecordId = AdminEntryPathAuditTestSupport.submitClosingFuelCheckpoint(
                activity, this, db, vehicleRecordId,
            )
            eval(activity, "document.getElementById('admin-section-trigger-compliance')?.click()")
            assertTrue("Compliance uses configured Vehicle", await(activity,
                "document.querySelector('#admin-section-panel-compliance .admin-operating-vehicle-context')?.textContent.includes('$registration')", 10000))
            assertTrue("No routine Compliance Vehicle selector", await(activity,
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
            assertNotNull("Compliance record persisted after form submit", savedCompliance)
            val savedComplianceData = org.json.JSONObject(savedCompliance!!.json).getJSONObject("data")
            assertEquals("Compliance persists the configured operating Vehicle", vehicleRecordId,
                savedComplianceData.getString("vehicleId"))
            assertRoomOperationReceiptExists(db, savedCompliance!!.id)
            assertTrue("Traffic challan form fields render", await(activity,
                "document.body.innerText.includes('Challan amount (₹)')&&document.body.innerText.includes('Save expense')", 15000))
            eval(activity, "document.getElementById('admin-section-trigger-finance')?.click()")
            assertTrue("Finance uses configured operating vehicle", await(activity,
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
            assertNotNull("Loan details record persists in Room", loanRecord)
            assertRoomOperationReceiptExists(db, loanRecord!!.id)
            assertTrue("Loan actions render", await(activity,
                "document.body.innerText.includes('Record payment')&&document.body.innerText.includes('Prepay principal')&&document.body.innerText.includes('Settle & close')", 15000))
            set(activity, "Fee date", "2026-11-15")
            set(activity, "Vehicle", vehicleRecordId)
            set(activity, "Fee amount (₹)", "120")
            set(activity, "Trip / settlement reference", "FEE-" + marker)
            set(activity, "Note", marker + " platform fee")
            assertTrue("Platform fee inputs valid: " + javascriptValue(activity, "(()=>{const s=[...document.querySelectorAll('.admin-capability-panel')].find(n=>n.querySelector('h3')?.textContent==='Platform Fees');const f=s?.querySelector('form');return [...(f?.querySelectorAll(':invalid')??[])].map(e=>e.closest('label')?.textContent||e.name||e.type).join(',')})()"), await(activity, "[...document.querySelectorAll('.admin-capability-panel')].find(n=>n.querySelector('h3')?.textContent==='Platform Fees')?.querySelector('form')?.checkValidity()", 10000))
            assertTrue("Platform Fee submit enabled", await(activity, "[...document.querySelectorAll('.admin-capability-panel')].find(n=>n.querySelector('h3')?.textContent==='Platform Fees')?.querySelector('button[type=submit]')?.disabled===false", 15000))
            val adminFeeRecovery = AdminEntryPathAuditTestSupport.assertPlatformFeePostCommitRecovery(
                activity, this, db, marker, marker + " Admin",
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
            assertTrue("Maintenance visit saved", await(activity, "document.body.innerText.includes('Service visit saved')", 15000))
            eval(activity, """(()=>{const s=document.querySelectorAll('#admin-section-panel-maintenance .admin-vehicle-context select')[0];if(!s)return false;Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(s,'expense');s.dispatchEvent(new Event('change',{bubbles:true}));return true})()""")
            click(activity, "Start general expense")
            set(activity, "Expense name", marker + " tyre repair")
            set(activity, "Date", "2026-11-15")
            set(activity, "Provider / garage (optional)", "Acceptance Garage")
            set(activity, "Odometer km (optional)", "55100")
            set(activity, "Amount (₹)", "4000")
            set(activity, "Description", marker + " tyre receipt")
            click(activity, "Save maintenance record")
            assertTrue("Maintenance expense saved", await(activity, "document.body.innerText.includes('Maintenance expense saved')", 15000))
            click(activity, "Change per-kilometre rate")
            set(activity, "New rate (₹ per km)", "2.50")
            click(activity, "Save rate")
            assertTrue("Maintenance rate saved", await(activity, "document.body.innerText.includes('Per-kilometre rate saved with effective-date history')", 15000))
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
            db = Room.databaseBuilder(app, LocalDatabase::class.java, "sam-travels.db")
                .addMigrations(LocalDatabase.MIGRATION_1_2, LocalDatabase.MIGRATION_2_3)
                .enableMultiInstanceInvalidation().allowMainThreadQueries().build()
            val businessSettings = db.records().get("feature:business-settings:business")
            assertNotNull("Business date survives Room reopen", businessSettings)
            assertEquals("Business date value survives reopen", "2024-01-01",
                org.json.JSONObject(businessSettings!!.json).getJSONObject("data").getString("businessStartDate"))
            val records = db.records().list().joinToString("\n") { it.json }
            listOf(registration, marker + " Driver", marker + " Insurance",
                marker + " Loan", "FEE-" + marker, "PARK-" + marker, marker + " service visit")
                .forEach { assertTrue("Room persists " + it, records.contains(it)) }
            TripFinancialCorrectionAcceptanceSupport.assertTripFinancialCorrection(
                activity, this, db, configuredDriverData.getString("driverId"), vehicleRecordId, assignmentHistory.id,
            )
            val tripCorrectionRow = db.records().list().single { row ->
                row.id.startsWith("historical-correction:") &&
                    org.json.JSONObject(row.json).optJSONObject("data")?.optString("featureId") == "work-trip-finance"
            }
            val tripCorrectionId = tripCorrectionRow.id
            val tripCorrectionData = org.json.JSONObject(tripCorrectionRow.json).getJSONObject("data")
            val tripFinancialTargetId = tripCorrectionData.getString("targetRecordId")
            val tripCorrectionChainHeadId = "historical-correction-chain:" +
                java.net.URLEncoder.encode(tripFinancialTargetId, "UTF-8")

            val backup = NativeBackupCoverage.exportBusinessRecords(db) { false }
            NativeBackupCoverage.validateBusinessRecords(backup)
            val backupCorrectionIds = (0 until backup.length()).map { backup.getJSONObject(it).optString("id") }
            assertTrue("Trip financial correction is included in Room backup", tripCorrectionId in backupCorrectionIds)
            assertTrue("Trip financial correction chain head is included in Room backup", tripCorrectionChainHeadId in backupCorrectionIds)
            val submittedIds = db.records().list().filter { it.json.contains(marker) || it.json.contains(registration) }.map { it.id }
            NativeBackupCoverage.replaceBusinessRecords(db, JSONArray())
            submittedIds.forEach { id -> assertTrue("Backup replacement clears " + id, db.records().get(id) == null) }
            assertTrue("Backup replacement clears trip financial correction", db.records().get(tripCorrectionId) == null)
            assertTrue("Backup replacement clears trip financial correction chain head", db.records().get(tripCorrectionChainHeadId) == null)
            NativeBackupCoverage.replaceBusinessRecords(db, backup)
            val restoredJson = db.records().list().joinToString("\\n") { it.json }
            listOf(marker + " Driver", marker + " Insurance", marker + " Loan",
                "FEE-" + marker, "PARK-" + marker, marker + " service visit")
                .forEach { assertTrue("Room backup restores " + it, restoredJson.contains(it)) }
            val restoredTripCorrection = db.records().get(tripCorrectionId)
            assertNotNull("Room backup restores trip financial correction", restoredTripCorrection)
            assertEquals(15000, org.json.JSONObject(restoredTripCorrection!!.json).getJSONObject("data").getInt("beforeValue"))
            assertEquals(17500, org.json.JSONObject(restoredTripCorrection!!.json).getJSONObject("data").getInt("afterValue"))
            val restoredTripCorrectionHead = db.records().get(tripCorrectionChainHeadId)
            assertNotNull("Room backup restores trip financial correction chain head", restoredTripCorrectionHead)
            assertEquals(1, org.json.JSONObject(restoredTripCorrectionHead!!.json).getJSONObject("data").getInt("chainRevision"))
        } finally {
            db.records().list().filter { it.json.contains(marker) }.forEach { db.records().remove(it.id) }
            runCatching { SecureCredentialVault(app).remove("sam-travels-admin-pin-v1") }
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
        assertTrue("Admin action loads: " + label, await(activity,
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
        val clicked = javascriptValue(activity, js) == "true"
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