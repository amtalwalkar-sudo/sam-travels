/** Shared application read port for the selected operating Driver. */
export type WorkDriverSelectionSnapshotV1 = Readonly<{ schemaVersion: 1; driverId: string; lockedShiftId?: string }>;
export interface WorkDriverSelectionPortV1 {
  getSelectedDriver(): Promise<WorkDriverSelectionSnapshotV1 | undefined>;
}
