package `in`.samtravels.app

/** Keeps the Stage 3 UI journey readable while reusing the shared Room recovery assertions. */
internal data class Stage3AdminFuelRecoveryResult(
    val activity: MainActivity,
    val adminFeeRecordId: String,
    val fuelRecordId: String,
)

internal object Stage3AdminFuelRecoveryAcceptance {
    fun recoverAdminAndFuel(
        startingActivity: MainActivity,
        support: AdminFormsCapacitorAcceptanceTest,
        db: LocalDatabase,
        marker: String,
        vehicleRecordId: String,
        registration: String,
    ): Stage3AdminFuelRecoveryResult {
        support.eval(startingActivity, "document.getElementById('admin-section-trigger-costs')?.click()")
        check(support.await(startingActivity,
            """document.querySelector('.admin-finance-section .admin-vehicle-context')?.textContent.includes('$registration')===true""",
            15000,
        )) { "Configured Finance Vehicle context must load before Admin expense entry" }
        AdminEntryPathAuditTestSupport.setInPanel(startingActivity, support, "section.admin-capability-panel", "Platform Fees", "Fee date", "2026-11-15")
        AdminEntryPathAuditTestSupport.setInPanel(startingActivity, support, "section.admin-capability-panel", "Platform Fees", "Vehicle", vehicleRecordId)
        AdminEntryPathAuditTestSupport.setInPanel(startingActivity, support, "section.admin-capability-panel", "Platform Fees", "Fee amount (₹)", "150")
        AdminEntryPathAuditTestSupport.setInPanel(startingActivity, support, "section.admin-capability-panel", "Platform Fees", "Trip / settlement reference", "FEE-" + marker)
        AdminEntryPathAuditTestSupport.setInPanel(startingActivity, support, "section.admin-capability-panel", "Platform Fees", "Note", marker + " platform fee")
        check(support.await(startingActivity,
            """(()=>{const p=[...document.querySelectorAll('.admin-capability-panel')].find(n=>n.querySelector('h3')?.textContent==='Platform Fees');const b=p?.querySelector('form button[type=submit]');return !!b&&!b.disabled})()""",
            15000,
        )) { "Platform Fee form must be ready before the injected completion failure" }
        val platformFee = AdminEntryPathAuditTestSupport.assertPlatformFeePostCommitRecovery(
            startingActivity, support, db, marker,
        )
        val fuel = AdminEntryPathAuditTestSupport.assertFuelDraftAndPostCommitRecovery(
            platformFee.first, support, db, vehicleRecordId,
        )
        support.eval(fuel.first, "document.querySelectorAll('.bottom-navigation-item').forEach(n=>{if(n.textContent.trim()==='Business')n.click()})")
        check(support.await(fuel.first, "!!document.querySelector('.admin-replacement-shell')", 15000)) {
            "Business workspace must return after Fuel recovery"
        }
        support.eval(fuel.first, "document.getElementById('admin-section-trigger-costs')?.click()")
        check(support.await(fuel.first,
            """document.querySelector('.admin-finance-section .admin-vehicle-context')?.textContent.includes('$registration')===true""",
            15000,
        )) { "Configured Finance Vehicle context must survive both form recovery journeys" }
        return Stage3AdminFuelRecoveryResult(fuel.first, platformFee.second, fuel.second)
    }

    fun assertPerformanceAndRestore(
        activity: MainActivity,
        support: AdminFormsCapacitorAcceptanceTest,
        db: LocalDatabase,
        vehicleRecordId: String,
        fuelRecordId: String,
        fuelRecordIds: List<String>,
        adminFeeRecordId: String?,
    ) {
        Stage3AndroidUiBackupAcceptance.assertPerformanceAndRestore(
            db,
            vehicleRecordId,
            fuelRecordId = fuelRecordId,
            fuelRecordIds = fuelRecordIds,
            adminFeeRecordId = adminFeeRecordId,
            evaluate = { script -> support.eval(activity, script) },
            waitFor = { script, timeout -> support.await(activity, script, timeout) },
            click = { label -> support.clickMatching(activity, label) },
            readCalculation = {
                support.javascriptValue(activity,
                    "JSON.stringify({dashboard:document.querySelector('.performance-dashboard')?.innerText??'',provenance:document.querySelector('#performance-provenance')?.textContent??''})").orEmpty()
            },
        )
    }
}
