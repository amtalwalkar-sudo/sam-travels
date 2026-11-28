package `in`.samtravels.app

/** Pure counterpart of contracts/work-distance-rules-v1.json. No database or Android dependencies. */
internal object WorkDistanceRules {
    data class DailyTotals(
        val totalBusinessKm: Long,
        val unallocatedBusinessKm: Long,
        val fullyAllocated: Boolean,
    )

    fun isValidShiftStart(
        previousConfirmedKm: Long?,
        readingKm: Long,
        providedPreviousConfirmedKm: Long?,
        providedPersonalKm: Long?,
    ): Boolean {
        if (readingKm < 0L) return false
        if (previousConfirmedKm == null) {
            return providedPreviousConfirmedKm == null && providedPersonalKm == null
        }
        if (previousConfirmedKm < 0L || readingKm < previousConfirmedKm) return false
        return providedPreviousConfirmedKm == previousConfirmedKm &&
            providedPersonalKm == readingKm - previousConfirmedKm
    }

    fun calculateShiftBusinessKm(
        startOdometerKm: Long?,
        endOdometerKm: Long,
        providedBusinessKm: Long?,
    ): Long? {
        if (startOdometerKm == null || startOdometerKm < 0L || endOdometerKm < startOdometerKm) return null
        val businessKm = endOdometerKm - startOdometerKm
        return businessKm.takeIf { providedBusinessKm == it }
    }

    fun classifyAllocation(
        startOperationalDate: String,
        endOperationalDate: String,
        confirmedRotation: Boolean,
    ): String = if (confirmedRotation || startOperationalDate == endOperationalDate) {
        "allocated"
    } else {
        "awaiting_operational_boundary"
    }

    fun reconcileDailyDistance(entries: List<Pair<Long, String>>): DailyTotals {
        var allocated = 0L
        var unallocated = 0L
        var hasUnallocatedEntries = false
        entries.forEach { (businessKm, allocationStatus) ->
            require(businessKm >= 0L) { "daily_business_km_entry_invalid" }
            when (allocationStatus) {
                "allocated" -> allocated = Math.addExact(allocated, businessKm)
                "awaiting_operational_boundary" -> {
                    hasUnallocatedEntries = true
                    unallocated = Math.addExact(unallocated, businessKm)
                }
                else -> error("daily_business_km_allocation_status_invalid")
            }
        }
        return DailyTotals(allocated, unallocated, !hasUnallocatedEntries && unallocated == 0L)
    }
}
