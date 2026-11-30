package `in`.samtravels.app

import android.location.Location
import android.os.SystemClock
import android.accessibilityservice.AccessibilityServiceInfo
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue

/** End-to-end Android WebView → native GPS → Room → native overlay acceptance. */
internal class DriverSetupWebViewRoomAcceptance : DriverOverlayServicePresentationTestSupport() {
    fun verifyFreshSetupRoute(activity: MainActivity, support: AdminFormsCapacitorAcceptanceTest) {
        support.eval(activity, "document.querySelectorAll('.bottom-navigation-item').forEach(n=>{if(n.textContent.trim()==='Drive')n.click()})")
        assertTrue("Start shift explains the missing driver blocker", support.await(activity,
            "document.body.innerText.includes('Start shift unavailable:')&&document.body.innerText.includes('No driver is selected for Work.')", 15000))
        assertTrue("Fresh Drive state with no selected driver exposes the setup action", support.await(activity,
            "!!document.querySelector('.driver-setup-guidance')&&[...document.querySelectorAll('.driver-setup-guidance button')].some(b=>b.textContent.includes('Configure driver and vehicle'))", 15000))
        support.click(activity, "Configure driver and vehicle")
        assertTrue("Setup action opens Admin with Driver expanded", support.await(activity,
            "!!document.querySelector('.admin-replacement-shell')&&document.getElementById('admin-section-trigger-driver')?.getAttribute('aria-expanded')==='true'", 15000))
        assertTrue("Admin explains both missing operating records", support.await(activity,
            "document.body.innerText.includes('0 active Driver record(s), 0 active Vehicle record(s)')&&document.body.innerText.includes('Open the Vehicle section')", 15000))
    }

    fun assertVehicleReadinessRefresh(activity: MainActivity, support: AdminFormsCapacitorAcceptanceTest) {
        assertTrue("Admin Driver readiness refreshes after Vehicle creation", support.await(activity,
            "document.body.innerText.includes('0 active Driver record(s), 1 active Vehicle record(s)')", 15000))
    }

    fun activateDriverIdentity(activity: MainActivity, support: AdminFormsCapacitorAcceptanceTest, marker: String) {
        support.eval(activity, "document.querySelectorAll('.bottom-navigation-item').forEach(n=>{if(n.textContent.trim()==='Admin')n.click()})")
        assertTrue("Admin opens for driver identity activation", support.await(activity, "!!document.querySelector('.admin-replacement-shell')", 15000))
        support.eval(activity, "(()=>{const b=document.getElementById('admin-section-trigger-driver');if(b&&b.getAttribute('aria-expanded')!=='true')b.click()})()")
        support.set(activity, "Person name", marker + " Driver")
        support.click(activity, "Enroll person")
        assertTrue("Driver person identity enrolled", support.await(activity, "document.body.innerText.includes('Person enrolled.')", 15000))
        support.eval(activity, "(()=>{const l=[...document.querySelectorAll('label')].find(n=>n.textContent.includes('Link " + marker + " Driver to person'));const s=l?.querySelector('select');const o=[...(s?.options||[])].find(o=>o.textContent.trim()==='" + marker + " Driver');if(!s||!o)return false;Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(s,o.value);s.dispatchEvent(new Event('change',{bubbles:true}));return true})()")
        assertTrue("Driver profile linked to person identity", support.await(activity, "document.body.innerText.includes('Driver profile link saved.')", 15000))
        support.eval(activity, "(()=>{const l=[...document.querySelectorAll('label')].find(n=>n.textContent.includes('Select person'));const s=l?.querySelector('select');const o=[...(s?.options||[])].find(o=>o.textContent.trim()==='" + marker + " Driver');if(!s||!o)return false;Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(s,o.value);s.dispatchEvent(new Event('change',{bubbles:true}));return true})()")
        support.set(activity, "Active role", "driver")
        support.click(activity, "Activate role")
        assertTrue("Driver role activated", support.await(activity, "document.body.innerText.includes('Role activated.')", 15000))
    }

    fun configureStartAndVerifyOverlay(
        activity: MainActivity,
        support: AdminFormsCapacitorAcceptanceTest,
        db: LocalDatabase,
        setupGps: OverlayFakeLocationSource,
        marker: String,
        driverData: JSONObject,
        vehicleRecordId: String,
    ) {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val overlayUi = instrumentation.uiAutomation
        overlayUi.setServiceInfo(overlayUi.serviceInfo.apply {
            flags = flags or AccessibilityServiceInfo.FLAG_RETRIEVE_INTERACTIVE_WINDOWS
        })

        support.eval(activity, "document.querySelectorAll('.bottom-navigation-item').forEach(n=>{if(n.textContent.trim()==='Drive')n.click()})")
        assertTrue("Drive shows the configured Work selection", support.await(activity,
            "!!document.querySelector('.driver-card')&&!document.querySelector('.driver-setup-guidance')", 15000))
        support.set(activity, "Shift-start odometer (km)", "50000")
        support.click(activity, "Start shift")
        assertTrue("Rendered Work action requests native GPS", waitUntil(15000) { setupGps.listener != null })
        val queuedShiftStart = DriverWorkflowStore.listIntents(db).last {
            it.optJSONObject("command")?.optString("eventType") == "shift_start"
        }
        val shiftTransitionAt = java.time.Instant.parse(queuedShiftStart.getJSONObject("command").getString("transitionAt"))
        val shiftFix = Location("gps").apply {
            latitude = 19.0761
            longitude = 72.8778
            accuracy = 8f
            time = shiftTransitionAt.toEpochMilli()
            elapsedRealtimeNanos = SystemClock.elapsedRealtimeNanos()
        }
        instrumentation.runOnMainSync { setupGps.deliver(shiftFix) }
        assertTrue("Shift start commits to Room after GPS verification", waitUntil(15000) {
            DriverWorkflowStore.snapshot(db).optString("state") == "shift_active"
        })
        val committedShiftStart = DriverWorkflowStore.listEvents(db).last {
            it.getJSONObject("command").optString("eventType") == "shift_start"
        }
        assertEquals("Shift uses the selected Driver", driverData.getString("driverId"),
            committedShiftStart.getJSONObject("command").getJSONObject("driverContext").getString("driverId"))
        assertEquals("Shift uses the assigned Vehicle", vehicleRecordId,
            committedShiftStart.getJSONObject("command").getJSONObject("driverContext").getString("vehicleId"))

        // shift_start completion must auto-start the native overlay via the real Capacitor bridge.
        val roomRevision = DriverWorkflowStore.snapshot(db).optInt("revision")
        assertTrue("Native overlay synchronizes the exact Room shift revision", waitUntil(15000) {
            findOverlayNode(overlayUi) {
                it.text?.toString() == "Sam Travels · shift active · r$roomRevision"
            } != null
        })
        // Return to the Admin actor for the rest of the Admin-entry acceptance suite.
        support.eval(activity, "document.querySelectorAll('.bottom-navigation-item').forEach(n=>{if(n.textContent.trim()==='Admin')n.click()})")
        assertTrue("Admin returns after native overlay synchronization", support.await(activity,
            "!!document.querySelector('.admin-replacement-shell')", 15000))
        assertTrue("Admin identity options reload after returning from Work", support.await(activity,
            "[...document.querySelectorAll('form.admin-capability-form select')].some(s=>[...s.options].some(o=>o.textContent.trim()==='" + marker + " Admin'))", 15000))
        val adminPersonOptionValue = support.javascriptValue(activity,
            "(()=>{const f=[...document.querySelectorAll('form.admin-capability-form')].find(n=>[...n.querySelectorAll('select')].some(s=>s.closest('label')?.textContent.includes('Select person')));const s=[...(f?.querySelectorAll('select')||[])].find(n=>n.closest('label')?.textContent.includes('Select person'));return [...(s?.options||[])].find(o=>o.textContent.trim()==='" + marker + " Admin')?.value||''})()")
        assertTrue("Admin identity option has a persisted person ID", !adminPersonOptionValue.isNullOrBlank() && adminPersonOptionValue != "\\\"\\\"")
        support.set(activity, "Select person", adminPersonOptionValue!!.removeSurrounding("\\\""))
        support.set(activity, "Active role", "admin")
        assertTrue("Admin identity is reflected in the controlled form state",
            support.await(activity, "(()=>{const f=[...document.querySelectorAll('form.admin-capability-form')].find(n=>[...n.querySelectorAll('select')].some(s=>s.closest('label')?.textContent.includes('Select person')));const s=f?.querySelectorAll('select');return s?.[0]?.value==='" + adminPersonOptionValue!!.removeSurrounding("\\\"") + "'&&s?.[1]?.value==='admin'})()", 15000))
        assertTrue("Admin actor selection enables role activation after Work returns to Admin",
            support.await(activity, "(()=>{const f=[...document.querySelectorAll('form.admin-capability-form')].find(n=>[...n.querySelectorAll('select')].some(s=>s.closest('label')?.textContent.includes('Active role')));const s=f?.querySelectorAll('select'),b=f?.querySelector('button[type=submit]');return s?.[0]?.selectedOptions[0]?.textContent.trim()==='" + marker + " Admin'&&s?.[1]?.value==='admin'&&!!b&&!b.disabled})()", 15000))
        support.click(activity, "Activate role")
        assertTrue("Admin role restored", support.await(activity, "document.body.innerText.includes('Role activated.')", 15000))
    }
}
