package `in`.samtravels.app

import org.json.JSONObject

internal object WorkDailyBusinessKilometreBackupValidator {
    fun validate(rows: List<JSONObject>) {
        val sourceEvents = rows.filter { it.optString("participantId") == "logbook-events" }
            .associate { row ->
                val payload = JSONObject(row.getString("json"))
                payload.optString("eventId") to payload
            }
        val projectedShiftIds = mutableSetOf<String>()
        val projectedEndEventIds = mutableSetOf<String>()
        val dailyRows = rows.filter { it.optString("id").startsWith("work:daily-business-km:") }
        dailyRows.forEach { row ->
            val id = row.getString("id")
            val envelope = JSONObject(row.getString("json"))
            val data = envelope.optJSONObject("data") ?: error("backup_work_daily_distance_record_invalid")
            val vehicleId = data.optString("vehicleId")
            val operationalDate = data.optString("operationalDate")
            val entries = data.optJSONArray("entries") ?: error("backup_work_daily_distance_record_invalid")
            require(data.optInt("schemaVersion", -1) == 1 &&
                data.optString("kind") == "daily_business_kilometres" &&
                vehicleId.isNotBlank() && operationalDate.matches(Regex("\\d{4}-\\d{2}-\\d{2}")) &&
                entries.length() > 0 &&
                id == "work:daily-business-km:" + java.net.URLEncoder.encode(vehicleId, "UTF-8") + ":" + operationalDate) {
                "backup_work_daily_distance_record_invalid"
            }
            val linkedEntries = (0 until entries.length()).mapNotNull { entries.optJSONObject(it) }
            fun fullyLinked(entry: JSONObject) = entry.has("shiftStartEventId") && entry.has("shiftEndEventId") &&
                entry.has("startOdometerKm") && entry.has("endOdometerKm") &&
                entry.has("shiftStartedAt") && entry.has("shiftEndedAt")
            // Older projections predate the source-event contract; preserve them unchanged.
            // New projections opt in explicitly so missing source events fail closed.
            if (data.optInt("sourceEventContractVersion", 0) != 1) return@forEach
            require(linkedEntries.any(::fullyLinked)) { "backup_work_daily_distance_entry_invalid" }
            require(linkedEntries.size == entries.length() && linkedEntries.all(::fullyLinked)) {
                "backup_work_daily_distance_entry_invalid"
            }
            val totals = mutableListOf<Pair<Long, String>>()
            var firstCommittedAt: String? = null
            var lastCommittedAt: String? = null
            var previousEndRevision = 0
            for (index in 0 until entries.length()) {
                val entry = entries.optJSONObject(index) ?: error("backup_work_daily_distance_entry_invalid")
                val shiftId = entry.optString("shiftId")
                val startEventId = entry.optString("shiftStartEventId")
                val endEventId = entry.optString("shiftEndEventId")
                require(shiftId.isNotBlank() && shiftId == startEventId && endEventId.isNotBlank() &&
                    projectedShiftIds.add(shiftId) && projectedEndEventIds.add(endEventId)) {
                    "backup_work_daily_distance_identity_invalid"
                }
                val startEvent = sourceEvents[startEventId] ?: error("backup_work_daily_distance_source_event_missing")
                val endEvent = sourceEvents[endEventId] ?: error("backup_work_daily_distance_source_event_missing")
                val startCommand = startEvent.optJSONObject("command") ?: error("backup_work_daily_distance_source_event_missing")
                val endCommand = endEvent.optJSONObject("command") ?: error("backup_work_daily_distance_source_event_missing")
                val startType = startCommand.optString("eventType")
                val endType = endCommand.optString("eventType")
                require(startCommand.optInt("workflowVersion", 1) == 2 &&
                    endCommand.optInt("workflowVersion", 1) == 2 &&
                    startType in setOf("shift_start", "shift_rotate") &&
                    endType in setOf("shift_end", "shift_rotate")) {
                    "backup_work_daily_distance_source_event_invalid"
                }
                val endRevision = endEvent.optInt("revision", -1)
                require(endRevision > previousEndRevision && endEvent.optString("committedAt").isNotBlank()) {
                    "backup_work_daily_distance_event_order_invalid"
                }
                previousEndRevision = endRevision
                if (firstCommittedAt == null) firstCommittedAt = endEvent.getString("committedAt")
                lastCommittedAt = endEvent.getString("committedAt")
                val startOdometer = startCommand.optJSONObject("odometer") ?: error("backup_work_daily_distance_source_event_invalid")
                val endOdometer = endCommand.optJSONObject("odometer") ?: error("backup_work_daily_distance_source_event_invalid")
                val startKm = startOdometer.optLong("readingKm", -1L)
                val endKm = endOdometer.optLong("readingKm", -1L)
                val businessKm = endOdometer.optLong("businessKm", -1L)
                val startAt = if (startType == "shift_rotate") {
                    startCommand.optJSONObject("rotation")?.optString("boundaryAt").orEmpty()
                } else startCommand.optString("transitionAt")
                val endAt = if (endType == "shift_rotate") {
                    endCommand.optJSONObject("rotation")?.optString("boundaryAt").orEmpty()
                } else endCommand.optString("transitionAt")
                val personalKm = if (startType == "shift_start") startOdometer.optLong("personalKm", 0L) else 0L
                val expectedBusinessKm = WorkDistanceRules.calculateShiftBusinessKm(startKm, endKm, businessKm)
                val expectedAllocation = WorkDistanceRules.classifyAllocation(
                    operationalDate, DriverWorkflowStore.operationalDateAt(endCommand.optString("transitionAt")),
                    endType == "shift_rotate",
                )
                require(startAt == entry.optString("shiftStartedAt") &&
                    endAt == entry.optString("shiftEndedAt") &&
                    startKm == entry.optLong("startOdometerKm", -1L) &&
                    endKm == entry.optLong("endOdometerKm", -1L) &&
                    expectedBusinessKm != null && expectedBusinessKm == entry.optLong("businessKm", -1L) &&
                    personalKm == entry.optLong("personalKm", -1L) &&
                    expectedAllocation == entry.optString("allocationStatus")) {
                    "backup_work_daily_distance_source_mismatch"
                }
                if (startType == "shift_start") {
                    require(startCommand.optJSONObject("driverContext")?.optString("vehicleId") == vehicleId) {
                        "backup_work_daily_distance_vehicle_mismatch"
                    }
                }
                totals += businessKm to expectedAllocation
            }
            val reconciled = WorkDistanceRules.reconcileDailyDistance(totals)
            require(envelope.optInt("revision", -1) == entries.length() &&
                envelope.optString("createdAt") == firstCommittedAt &&
                envelope.optString("updatedAt") == lastCommittedAt) {
                "backup_work_daily_distance_projection_revision_mismatch"
            }
            require(data.optLong("totalBusinessKm", -1L) == reconciled.totalBusinessKm &&
                data.optLong("unallocatedBusinessKm", -1L) == reconciled.unallocatedBusinessKm) {
                "backup_work_daily_distance_total_mismatch"
            }
        }
        sourceEvents.forEach { (eventId, event) ->
            val command = event.optJSONObject("command") ?: return@forEach
            // Only events committed with the daily-distance projection marker opt into
            // this reconciliation contract. Older workflow-v2 backups remain readable.
            if (event.optString("workDailyBusinessKilometresProjectionId").isNotBlank()) {
                require(eventId in projectedEndEventIds) { "backup_work_daily_distance_projection_missing" }
            }
        }
    }
}
