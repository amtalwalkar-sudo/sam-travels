package `in`.samtravels.app

import org.json.JSONObject

/** Resolves the active Driver directly; a person profile or Driver-person link is not required. */
internal object DriverWorkflowIdentity {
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
