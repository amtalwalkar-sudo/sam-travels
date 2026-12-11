package `in`.samtravels.app

/** Contract-owned financial prerequisites shared by native command enqueue and commit. */
internal object DriverWorkflowFinancialGuards {
    fun validate(db: LocalDatabase, eventType: String) {
        if (eventType == "shift_end" || eventType == "shift_rotate") {
            DriverCancellationFeeStore.requireNoPendingObligation(db)
        }
        if (eventType == "trip_create" || eventType == "shift_rotate") {
            DriverTripFinancialStore.requireNoPendingObligation(db)
        }
    }
}
