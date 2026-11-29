package `in`.samtravels.app

import android.content.Intent
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import java.util.UUID

internal object TripFinancialCorrectionAcceptanceSupport {
    fun assertTripFinancialCorrection(
        startingActivity: MainActivity,
        support: AdminFormsCapacitorAcceptanceTest,
        db: LocalDatabase,
        driverId: String,
        vehicleId: String,
        assignmentRecordId: String,
        adminDisplayName: String,
        verifyBackupRestore: Boolean = false,
    ): MainActivity {
        var activity = startingActivity
        val assignmentRow = db.records().get(assignmentRecordId) ?: error("driver_assignment_history_missing")
        val assignments = JSONObject(assignmentRow.json).getJSONObject("data").getJSONArray("assignments")
        val activeAssignmentIds = (0 until assignments.length()).mapNotNull { index ->
            assignments.optJSONObject(index)?.takeIf { !it.has("unassignedAt") || it.isNull("unassignedAt") }
                ?.optString("assignmentId")?.takeIf { it.isNotBlank() }
        }
        require(activeAssignmentIds.size == 1) { "driver_assignment_identity_ambiguous" }
        val assignmentId = activeAssignmentIds.single()
        // Seed a submitted trip-financial source and its immutable end-ride evidence.
        // The rendered correction form must append a correction without rewriting either.
        val tripId = "trip-correction-" + UUID.randomUUID().toString()
        val tripFinancialId = "work:trip-financial-obligation:" + tripId
        val endRideEventId = "end-ride-" + UUID.randomUUID().toString()
        val recordedAt = "2026-11-15T08:30:00.000Z"
        val tripContext = JSONObject()
        .put("schemaVersion", 1).put("shiftId", "shift-" + tripId)
        .put("driverId", driverId)
        .put("assignmentId", assignmentId)
        .put("vehicleId", vehicleId).put("operationalDate", "2026-11-15")
        val financialData = JSONObject()
        .put("schemaVersion", 1).put("tripId", tripId)
        .put("kind", "completed_ride_financials").put("status", "submitted")
        .put("endRideEventId", endRideEventId).put("createdAt", recordedAt)
        .put("tripContext", tripContext).put("farePaise", 15000)
        .put("tollPaise", 2000).put("tollPayer", "driver")
        .put("parkingPaise", 1000).put("parkingPayer", "customer")
        .put("operationId", "operation-" + tripId).put("submittedAt", recordedAt)
        val financialEnvelope = JSONObject()
        .put("id", tripFinancialId).put("schemaVersion", 1)
        .put("createdAt", recordedAt).put("updatedAt", recordedAt)
        .put("source", "integration").put("revision", 1).put("data", financialData)
        db.records().put(StoredRecord(tripFinancialId, financialEnvelope.toString(), 1, recordedAt))
        val logbookId = "logbook:" + endRideEventId
        val logbookData = JSONObject()
        .put("eventId", endRideEventId).put("eventType", "end_ride")
        .put("tripId", tripId).put("shiftId", "shift-" + tripId)
        .put("driverId", driverId).put("vehicleId", vehicleId)
        .put("gps", JSONObject().put("latitude", 19.076).put("longitude", 72.8777)
        .put("accuracyMeters", 10).put("capturedAt", recordedAt))
        .put("odometerKm", 1050)
        val logbookEnvelope = JSONObject()
        .put("id", logbookId).put("schemaVersion", 1)
        .put("createdAt", recordedAt).put("updatedAt", recordedAt)
        .put("source", "integration").put("revision", 1).put("data", logbookData)
        db.records().put(StoredRecord(logbookId, logbookEnvelope.toString(), 1, recordedAt))
        fun sourceEvent(id: String, type: String, revision: Int, prior: String, context: JSONObject? = null) {
            val command = JSONObject().put("schemaVersion", 1).put("workflowVersion", 2)
                .put("commandId", id).put("eventId", id).put("eventType", type)
                .put("originSurface", "pwa").put("transitionAt", recordedAt)
                .put("expectedPriorState", prior).put("expectedRevision", revision - 1)
                .put("idempotencyKey", id)
            context?.let { command.put("tripContext", JSONObject(it.toString())) }
            val gps = JSONObject().put("latitude", 19.076).put("longitude", 72.8777)
                .put("horizontalAccuracyM", 8).put("provider", "trip-correction-test").put("fixAt", recordedAt)
            val event = JSONObject().put("eventId", id).put("revision", revision)
                .put("committedAt", recordedAt).put("command", command).put("gps", gps)
            db.logBookEvents().put(LogBookEventRecord(id, event.toString(), 1, recordedAt))
        }
        sourceEvent(tripId, "trip_create", 1, "shift_active", tripContext)
        sourceEvent("start-" + tripId, "start_ride", 2, "going_to_pickup")
        sourceEvent(endRideEventId, "end_ride", 3, "trip_active")
        val originalLogbookJson = db.records().get(logbookId)!!.json
        // Seeded Room records are written outside the WebView repository. Recreate the
        // activity so the Room-backed store reloads those records before rendering the
        // correction selector. Activity recreation also clears the in-memory actor session,
        // so explicitly re-authenticate the Admin before submitting the correction.
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        activity.finish()
        instrumentation.waitForIdleSync()
        activity = instrumentation.startActivitySync(
            Intent(activity.applicationContext, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
        ) as MainActivity
        assertTrue("Admin navigation is available after Room refresh",
            support.await(activity, "!!document.querySelector('.bottom-navigation-item')", 30000))
        support.eval(activity, "document.querySelectorAll('.bottom-navigation-item').forEach(n=>{if(n.textContent.trim()==='Admin')n.click()})")
        assertTrue("Admin workspace is available for trip correction",
            support.await(activity, "!!document.querySelector('.admin-replacement-shell')", 15000))
        var adminPerson = db.records().list().firstOrNull { row ->
            row.id.startsWith("identity:person:") &&
                JSONObject(row.json).getJSONObject("data").optString("displayName") == adminDisplayName
        }
        // Business-only backup intentionally excludes local identity/PIN material.
        // Re-enrol the acceptance Admin through the rendered form after restore.
        if (adminPerson == null) {
            val enrol = """(async()=>{const panel=document.querySelector('.admin-capability-panel');if(!panel)return 'identity panel missing';const labels=[...panel.querySelectorAll('label')];const role=labels.find(n=>n.textContent.includes('Admin role'))?.querySelector('input[type=checkbox]');const name=labels.find(n=>n.textContent.includes('Person name'))?.querySelector('input');const form=panel.querySelector('form.admin-capability-form');if(!role||!name||!form)return 'identity enrollment controls missing';if(!role.checked)role.click();const wait=async test=>{for(let i=0;i<100;i++){const value=test();if(value)return value;await new Promise(resolve=>setTimeout(resolve,50))}return null};const pin=await wait(()=>panel.querySelector('input[type=password]'));const set=(input,value)=>{const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;setter.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}))};set(name,'$adminDisplayName');if(pin)set(pin,'4831');await wait(()=>!form.querySelector('button:disabled'));form.requestSubmit();const status=await wait(()=>{const node=panel.querySelector('[role=status]');return node?.textContent.includes('Person enrolled')?node.textContent:null});return status||panel.querySelector('[role=status]')?.textContent||'enrollment status timeout'})()""" 
            val enrolResult = support.javascriptValue(activity, enrol)
            check(enrolResult?.contains("Person enrolled") == true) {
                "Admin identity enrollment failed after restore: " + (enrolResult ?: "no result")
            }
            assertTrue("Test Admin identity re-enrolled after business-only restore",
                support.await(activity, "document.querySelector('[role=status]')?.textContent.includes('Person enrolled')", 15000))
            adminPerson = db.records().list().firstOrNull { row ->
                row.id.startsWith("identity:person:") &&
                    JSONObject(row.json).getJSONObject("data").optString("displayName") == adminDisplayName
            }
        }
        val adminPersonId = JSONObject(adminPerson?.json ?: error("trip_correction_admin_identity_missing"))
            .getJSONObject("data").getString("personId")
        support.set(activity, "Select person", adminPersonId)
        support.set(activity, "Active role", "admin")
        support.set(activity, "Admin PIN", "4831")
        support.click(activity, "Activate role")
        assertTrue("Admin actor is reactivated after Room-backed WebView refresh",
            support.await(activity, "document.querySelector('[role=status]')?.textContent.includes('Role activated')", 15000))
        support.eval(activity, "(()=>{const b=document.getElementById('admin-section-trigger-driver');if(b&&b.getAttribute('aria-expanded')!=='true')b.click()})()")
        assertTrue("Driver correction section is expanded", support.await(activity,
            "(()=>{const p=document.getElementById('admin-section-panel-driver');return !!p&&!p.hidden})()", 10000))
        assertTrue("Submitted trip appears in correction form", support.await(activity,
        "document.querySelector('section[aria-label=\\\"Trip financial corrections\\\"]')?.innerText.includes('$tripId')===true", 15000))
        support.set(activity, "Correct value", "175")
        support.set(activity, "Reason for correction", "Verified against the original trip receipt")
        support.click(activity, "Record correction")
        assertTrue("Trip correction response returned", support.await(activity,
            "!!document.querySelector('section[aria-label=\\\"Trip financial corrections\\\"] [role=status]')?.textContent.trim()", 20000))
        val correctionResponse = support.javascriptValue(activity,
            "document.querySelector('section[aria-label=\\\"Trip financial corrections\\\"] [role=status]')?.textContent || ''").orEmpty()
        assertTrue("Trip correction committed and projected: " + correctionResponse,
            correctionResponse.contains("Trip financial correction recorded") &&
                support.await(activity,
                    "document.querySelector('section[aria-label=\\\"Trip financial corrections\\\"]')?.innerText.includes('Fare ₹175.00')===true", 10000))
        val immutableTripSource = db.records().get(tripFinancialId)
        assertNotNull("Original trip financial source remains", immutableTripSource)
        val immutableTripData = JSONObject(immutableTripSource!!.json).getJSONObject("data")
        assertEquals("Original fare is not overwritten", 15000, immutableTripData.getInt("farePaise"))
        assertEquals("Original source revision is not advanced", 1, JSONObject(immutableTripSource!!.json).getInt("revision"))
        val tripCorrections = db.records().list().filter { row ->
        row.id.startsWith("historical-correction:") &&
        JSONObject(row.json).getJSONObject("data").optString("targetRecordId") == tripFinancialId
        }
        assertEquals("One append-only trip correction", 1, tripCorrections.size)
        val tripCorrectionData = JSONObject(tripCorrections.single().json).getJSONObject("data")
        assertEquals("farePaise", tripCorrectionData.getString("fieldPath"))
        assertEquals(15000, tripCorrectionData.getInt("beforeValue"))
        assertEquals(17500, tripCorrectionData.getInt("afterValue"))
        assertEquals("admin", tripCorrectionData.getJSONObject("actor").getString("role"))
        assertEquals("Verified against the original trip receipt", tripCorrectionData.getString("reason"))

        if (verifyBackupRestore) {
            val backup = NativeBackupCoverage.exportBusinessRecords(db, NativeBackupRecovery::isInternalRecord)
            NativeBackupCoverage.validateBusinessRecords(backup)
            val chainHeadId = "historical-correction-chain:" +
                java.net.URLEncoder.encode(tripFinancialId, "UTF-8")
            val backupIds = (0 until backup.length()).map { backup.getJSONObject(it).optString("id") }
            assertTrue("Trip correction is included in Room backup", tripCorrections.single().id in backupIds)
            assertTrue("Trip correction chain head is included in Room backup", chainHeadId in backupIds)
    
            db.runInTransaction {
                NativeBackupCoverage.replaceBusinessRecords(db, org.json.JSONArray())
            }
            assertEquals("Trip correction is cleared before restore", null, db.records().get(tripCorrections.single().id))
            assertEquals("Trip correction chain head is cleared before restore", null, db.records().get(chainHeadId))
            db.runInTransaction {
                NativeBackupCoverage.replaceBusinessRecords(db, backup)
            }
            val restoredCorrection = db.records().get(tripCorrections.single().id)
            assertNotNull("Trip correction survives Room backup restore", restoredCorrection)
            val restoredCorrectionData = JSONObject(restoredCorrection!!.json).getJSONObject("data")
            assertEquals(15000, restoredCorrectionData.getInt("beforeValue"))
            assertEquals(17500, restoredCorrectionData.getInt("afterValue"))
            val restoredChainHead = db.records().get(chainHeadId)
            assertNotNull("Trip correction chain head survives Room backup restore", restoredChainHead)
            assertEquals(1, JSONObject(restoredChainHead!!.json).getJSONObject("data").getInt("chainRevision"))
            }
        assertEquals("Work/GPS event is immutable", originalLogbookJson, db.records().get(logbookId)!!.json)
        return activity
    }
}
