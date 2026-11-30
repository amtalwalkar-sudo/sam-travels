import { AuthoritativeRecordSnapshotBoundaryV1 } from "./authoritative-record-snapshot-boundary";
export { type AuthoritativeRecordSnapshotV1 } from "./authoritative-record-snapshot-boundary";
export type { AuthoritativeRecordSnapshotV1 as PerformanceRepositorySnapshotV1 } from "./authoritative-record-snapshot-boundary";

/** Backward-compatible Performance name for the shared repository fence. */
export class PerformanceCalculationSnapshotBoundaryV1 extends AuthoritativeRecordSnapshotBoundaryV1 {}
