package `in`.samtravels.app

import org.json.JSONObject
import java.time.Instant
import java.time.ZoneId
import java.time.LocalTime

/** Appends an immutable shift contribution to the vehicle's daily Work distance projection. */
internal object WorkDailyBusinessKilometreStore {
    fun isBoundaryPending(current: JSONObject, at: Instant = Instant.now()): Boolean {
        if (current.optString("state") != "shift_active") return false
        val startedAtValue = current.optString("shiftStartedAt").takeIf { it.isNotBlank() } ?: return false
        val startedAt = Instant.parse(startedAtValue)
        val zone = ZoneId.of("Asia/Kolkata")
        val localDate = startedAt.atZone(zone).toLocalDate()
        var boundary = localDate.atTime(LocalTime.of(4, 0)).atZone(zone).toInstant()
        if (!boundary.isAfter(startedAt)) boundary = localDate.plusDays(1).atTime(LocalTime.of(4, 0)).atZone(zone).toInstant()
        return !at.isBefore(boundary)
    }

    fun validateTransition(current: JSONObject, command: JSONObject) {
        val eventType = command.optString("eventType")
        if (eventType == "trip_create" || eventType == "shift_end") {
            require(!isBoundaryPending(current, Instant.parse(command.getString("transitionAt")))) {
                "operational_boundary_confirmation_required"
            }
        }
        val odometer = command.optJSONObject("odometer")
        if (command.optInt("workflowVersion", 1) == 2 && eventType == "shift_start") {
            val reading = odometer?.getLong("readingKm") ?: error("shift_odometer_required")
            val previous = if (current.has("lastConfirmedOdometerKm")) current.getLong("lastConfirmedOdometerKm") else null
            val suppliedPrevious = if (odometer?.has("previousConfirmedKm") == true) odometer.getLong("previousConfirmedKm") else null
            val suppliedPersonal = if (odometer?.has("personalKm") == true) odometer.getLong("personalKm") else null
            require(WorkDistanceRules.isValidShiftStart(previous, reading, suppliedPrevious, suppliedPersonal)) {
                "shift_start_odometer_invalid"
            }
        }
        if (command.optInt("workflowVersion", 1) == 2 && (eventType == "shift_end" || eventType == "shift_rotate")) {
            val start = if (current.has("shiftStartOdometerKm")) current.getLong("shiftStartOdometerKm") else null
            val end = odometer?.optLong("readingKm", -1L) ?: -1L
            val providedBusiness = if (odometer?.has("businessKm") == true) odometer.getLong("businessKm") else null
            require(WorkDistanceRules.calculateShiftBusinessKm(start, end, providedBusiness) != null) {
                "shift_end_odometer_invalid"
            }
        }
    }

    fun append(db: LocalDatabase, current: JSONObject, command: JSONObject, eventId: String, now: String) {
        val shiftId = current.optString("shiftId")
        val context = current.optJSONObject("shiftContext") ?: error("work_shift_context_missing")
        val startedAt = current.optString("shiftStartedAt")
        val startKm = current.optLong("shiftStartOdometerKm", -1L)
        val odometer = command.getJSONObject("odometer")
        val endKm = odometer.getLong("readingKm")
        require(shiftId.isNotBlank() && startedAt.isNotBlank() && startKm >= 0L) { "shift_odometer_snapshot_missing" }
        val operationalDate = DriverWorkflowStore.operationalDateAt(startedAt)
        val vehicleId = context.getString("vehicleId")
        val dailyId = "work:daily-business-km:" + java.net.URLEncoder.encode(vehicleId, "UTF-8") + ":" + operationalDate
        val existingRow = db.records().get(dailyId)
        val existingEnvelope = existingRow?.let { JSONObject(it.json) }
        val existingData = existingEnvelope?.optJSONObject("data")
        if (existingData != null) require(
            existingData.optInt("schemaVersion", -1) == 1 &&
                existingData.optString("kind") == "daily_business_kilometres" &&
                existingData.optString("vehicleId") == vehicleId &&
                existingData.optString("operationalDate") == operationalDate,
        ) { "daily_business_km_record_invalid" }
        val entries = existingData?.optJSONArray("entries") ?: org.json.JSONArray()
        require((0 until entries.length()).none { entries.optJSONObject(it)?.optString("shiftId") == shiftId }) {
            "daily_business_km_duplicate_shift"
        }
        val businessKm = odometer.getLong("businessKm")
        val allocationStatus = WorkDistanceRules.classifyAllocation(
            operationalDate, DriverWorkflowStore.operationalDateAt(command.getString("transitionAt")),
            command.optString("eventType") == "shift_rotate",
        )
        val shiftEndedAt = if(command.optString("eventType")=="shift_rotate") command.getJSONObject("rotation").getString("boundaryAt") else command.getString("transitionAt")
        entries.put(
            JSONObject().put("shiftId", shiftId).put("shiftStartEventId", shiftId).put("shiftEndEventId", eventId)
                .put("shiftStartedAt", startedAt).put("shiftEndedAt", shiftEndedAt)
                 .put("startOdometerKm", startKm).put("endOdometerKm", endKm).put("businessKm", businessKm)
                .put("personalKm", current.optLong("shiftStartPersonalKm", 0L)).put("allocationStatus", allocationStatus),
        )
        val totals = WorkDistanceRules.reconcileDailyDistance((0 until entries.length()).map { index ->
            val entry = entries.getJSONObject(index)
            entry.getLong("businessKm") to entry.optString("allocationStatus")
        })
        val data = JSONObject().put("schemaVersion", 1).put("kind", "daily_business_kilometres")
            .put("sourceEventContractVersion", 1).put("vehicleId", vehicleId).put("operationalDate", operationalDate)
            .put("entries", entries).put("totalBusinessKm", totals.totalBusinessKm).put("unallocatedBusinessKm", totals.unallocatedBusinessKm)
        val envelope = JSONObject().put("id", dailyId).put("schemaVersion", 1)
            .put("createdAt", existingEnvelope?.optString("createdAt") ?: now).put("updatedAt", now)
            .put("source", "integration").put("revision", (existingEnvelope?.optInt("revision") ?: 0) + 1)
            .put("data", data)
        db.records().put(StoredRecord(dailyId, envelope.toString(), 1, now))
    }
    /** Atomically closes the outgoing operational day and begins its successor shift. */
    fun rotate(db: LocalDatabase, current: JSONObject, command: JSONObject, eventId: String, now: String, next: JSONObject) {
        require(!current.has("activeTripId") || current.isNull("activeTripId")) { "shift_rotation_during_active_trip" }
        val rotation = command.getJSONObject("rotation")
        val odometer = command.getJSONObject("odometer")
        require(current.optString("state") == "shift_active" && current.optString("shiftId") == rotation.optString("outgoingShiftId") && current.optString("shiftStartedAt") == rotation.optString("outgoingShiftStartedAt") && current.optLong("shiftStartOdometerKm", -1L) == rotation.optLong("outgoingStartOdometerKm", -2L) && Instant.parse(command.getString("transitionAt")) >= Instant.parse(rotation.getString("boundaryAt"))) { "shift_rotation_snapshot_mismatch" }
        append(db, current, command, eventId, now)
        next.put("shiftStartedAt", rotation.getString("boundaryAt")).put("shiftId", eventId).put("shiftContext", current.getJSONObject("shiftContext"))
        next.put("shiftStartOdometerKm", odometer.getLong("readingKm")).put("shiftStartPersonalKm", 0L).put("lastConfirmedOdometerKm", odometer.getLong("readingKm"))
        val selectedRow = db.records().get("work:selected-driver") ?: error("work_driver_not_selected")
        val envelope = JSONObject(selectedRow.json)
        val selected = envelope.optJSONObject("data") ?: error("work_selected_driver_invalid")
        require(selected.optString("lockedShiftId") == current.optString("shiftId")) { "work_driver_shift_lock_mismatch" }
        selected.put("lockedShiftId", eventId)
        envelope.put("revision", envelope.optInt("revision", 0) + 1).put("updatedAt", now).put("data", selected)
        db.records().put(StoredRecord("work:selected-driver", envelope.toString(), selectedRow.schemaVersion, now))
    }

}
