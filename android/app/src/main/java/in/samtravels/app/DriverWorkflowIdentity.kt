package `in`.samtravels.app

import org.json.JSONObject

/** Resolves the active Driver directly; a person profile or Driver-person link is not required. */
internal object DriverWorkflowIdentity {
    fun resolveLegacyDriverContext(db: LocalDatabase): JSONObject {
        val records = db.records().list()
        val selected = records.filter { it.id.startsWith("feature:driver-records:driver:") }.mapNotNull { row ->
            val data = JSONObject(row.json).optJSONObject("data") ?: error("driver_record_invalid")
            if (data.optBoolean("selectedForWork") && data.optString("lifecycleState") == "active") data else null
        }
        require(selected.size == 1) { if (selected.isEmpty()) "work_driver_selection_missing" else "work_driver_selection_ambiguous" }
        val driverId = selected.single().optString("driverId")
        require(driverId.matches(Regex("[A-Za-z0-9_-]{1,128}"))) { "driver_record_invalid" }
        val histories = records.filter { it.id == "feature:driver-records:assignment:$driverId" }
        require(histories.size == 1) { "work_driver_assignment_history_missing" }
        val history = JSONObject(histories.single().json).optJSONObject("data") ?: error("driver_assignment_history_invalid")
        require(history.optString("driverId") == driverId && history.optInt("schemaVersion",-1)==1) { "driver_assignment_identity_mismatch" }
        val assignments = history.optJSONArray("assignments") ?: error("driver_assignment_history_invalid")
        val active = (0 until assignments.length()).mapNotNull { assignments.optJSONObject(it) }.filter { !it.has("unassignedAt") || it.isNull("unassignedAt") }
        require(active.size == 1) { if (active.isEmpty()) "work_driver_assignment_missing" else "work_driver_assignment_ambiguous" }
        val assignment = active.single()
        val assignmentId = assignment.optString("assignmentId")
        val vehicleId = assignment.optString("vehicleId")
        require(assignmentId.matches(Regex("[A-Za-z0-9_-]{1,128}")) && vehicleId.matches(Regex("feature:vehicle:[A-Za-z0-9_-]{1,128}"))) { "driver_assignment_invalid" }
        val vehicles = records.filter { it.id == vehicleId }
        require(vehicles.size == 1) { "work_driver_vehicle_missing" }
        val vehicle = JSONObject(vehicles.single().json).optJSONObject("data")
        require(vehicle?.optString("lifecycleState") == "active") { "work_driver_vehicle_inactive" }
        return JSONObject().put("schemaVersion",1).put("driverId",driverId).put("assignmentId",assignmentId).put("vehicleId",vehicleId)
    }


    fun resolveDriverAuthor(db: LocalDatabase, command: JSONObject, current: JSONObject): JSONObject {
        // Preserve the original author snapshot for a shift already in progress,
        // including legacy person-based snapshots created by older app versions.
        current.optJSONObject("shiftAuthor")?.let { return JSONObject(it.toString()) }
        val context = command.optJSONObject("driverContext") ?: command.optJSONObject("tripContext")
            ?: current.optJSONObject("shiftContext") ?: current.optJSONObject("tripContext")
        val driverId = context?.optString("driverId")?.takeIf { it.isNotBlank() }
            ?: run {
                val selected = db.records().get("work:selected-driver") ?: error("work_driver_not_selected")
                JSONObject(selected.json).optJSONObject("data")?.optString("driverId")?.takeIf { it.isNotBlank() }
                    ?: error("work_selected_driver_invalid")
            }
        require(driverId.matches(Regex("[A-Za-z0-9_-]{1,128}"))) { "driver_person_profile_invalid" }
        val driverRow = db.records().get("feature:driver-records:driver:$driverId")
            ?: error("driver_person_profile_missing")
        val driverEnvelope = JSONObject(driverRow.json)
        require(driverEnvelope.isNull("deletedAt")) { "driver_person_profile_missing" }
        val driver = driverEnvelope.optJSONObject("data") ?: error("driver_person_profile_invalid")
        require(driver.optInt("schemaVersion", -1) == 1 && driver.optString("driverId") == driverId &&
            driver.optString("lifecycleState") == "active") { "driver_person_profile_invalid" }
        return JSONObject().put("driverId", driverId).put("role", "driver")
    }
}
