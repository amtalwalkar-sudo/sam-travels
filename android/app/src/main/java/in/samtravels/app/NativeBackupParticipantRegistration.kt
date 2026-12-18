package `in`.samtravels.app

/**
 * Registers existing feature-owned backup participants at every shared snapshot
 * and validation boundary, including headless WorkManager processes.
 */
internal fun ensureAllNativeFeatureBackupParticipantsRegistered() {
    NativeBusinessSettingsBackup.ensureRegistered()
    NativeVehicleBackup.ensureRegistered()
    NativeDriverRecordsBackup.ensureRegistered()
    NativeComplianceBackup.ensureRegistered()
    NativeMaintenanceBackup.ensureRegistered()
    NativeFinanceBackup.ensureRegistered()
    NativeBusinessExpensesBackup.ensureRegistered()
    NativePerformanceBackup.ensureRegistered()
}
