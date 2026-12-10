/** Cross-feature read/validation port for the currently configured operating Vehicle/Driver context. */
export type OperatingConfigurationSnapshotV1 = Readonly<{
  schemaVersion: 1;
  driverId: string;
  vehicleId: string;
  assignmentId: string;
  selectionRevision: number;
  driverRevision: number;
  vehicleRevision: number;
  assignmentRevision: number;
}>;
export type OperatingVehicleSnapshotV1 = Readonly<{
  schemaVersion: 1;
  vehicleId: string;
  vehicleRevision: number;
}>;
export interface OperatingConfigurationServiceV1 {
  get(): Promise<OperatingConfigurationSnapshotV1>;
  getVehicleForReadOnly(): Promise<OperatingVehicleSnapshotV1>;
  getForReadOnly(): Promise<OperatingConfigurationSnapshotV1>;
  assertCurrentForReadOnly(expected: OperatingConfigurationSnapshotV1): Promise<OperatingConfigurationSnapshotV1>;
  assertVehicleCurrentForReadOnly(expected: OperatingVehicleSnapshotV1): Promise<OperatingVehicleSnapshotV1>;
  assertCurrent(expected: OperatingConfigurationSnapshotV1): Promise<OperatingConfigurationSnapshotV1>;
}
