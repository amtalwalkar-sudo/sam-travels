import type { RecordEnvelope } from "../../core/src/types";
import type { RecordRepository } from "../../core/src/repositories";

export type AuthoritativeRecordSnapshotV1 = Readonly<{
  /** Exact canonical revision vector; compared directly, never by its digest. */
  identity: string;
  /** Compact provenance label; correctness checks use identity above. */
  fingerprint: string;
}>;

/**
 * Optimistic read fence over the one authoritative application record store.
 * Capture before any source adapter prepares its read model and
 * again after every source has been consumed. A changed record set invalidates
 * the calculation instead of publishing a mixed-revision result.
 *
 * Allocation provenance rows are excluded because getReport() appends its
 * own immutable audit row while preparing the read-only allocation projection;
 * those rows describe the calculation inputs but are not calculation inputs.
 */
export class AuthoritativeRecordSnapshotBoundaryV1 {
  constructor(private readonly records: Pick<RecordRepository, "list">) {}

  async capture(): Promise<AuthoritativeRecordSnapshotV1> {
    const rows = await this.records.list<unknown>();
    const canonicalRows = rows
      // Restore checkpoints and journals are transaction-control metadata, not
      // calculation inputs. A verified restore remains pending until the UI
      // confirms its readback, so these rows legitimately change between two
      // calculations over an otherwise identical business graph.
      .filter(row =>
        !row.id.startsWith("reporting:business-start-date-cost-allocation:provenance:") &&
        // Reverse-geocoding metadata is a non-financial sidecar. Its async GPS
        // capture/provider status must not invalidate a calculation over the
        // unchanged purchase, allocation and correction source records.
        !row.id.startsWith("timeline-enrichment:") &&
        // In-progress form drafts are user input buffers, not authoritative
        // financial sources. Opening/autosaving a form must not invalidate a
        // calculation over unchanged committed records.
        !row.id.startsWith("__sam_travels_form_working_copy__:") &&
        !row.id.startsWith("__sam_travels_recovery_checkpoint__:") &&
        !row.id.startsWith("__sam_travels_recovery_journal__:"))
      .map((row: RecordEnvelope<unknown>) => [
        row.id, row.revision, row.updatedAt, row.deletedAt ?? null,
      ])
      .sort((left, right) => String(left[0]).localeCompare(String(right[0])));
    const identity = JSON.stringify(canonicalRows);
    let hash = 0xcbf29ce484222325n;
    for (let index = 0; index < identity.length; index++) {
      hash ^= BigInt(identity.charCodeAt(index));
      hash = BigInt.asUintN(64, hash * 0x100000001b3n);
    }
    return Object.freeze({
      identity,
      fingerprint: hash.toString(16).padStart(16, "0") + ":" + canonicalRows.length,
    });
  }

  async assertUnchanged(before: AuthoritativeRecordSnapshotV1 | undefined, errorCode: string): Promise<void> {
    if (!before) return;
    const after = await this.capture();
    if (before.identity !== after.identity) {
      const beforeRows = new Map((JSON.parse(before.identity) as Array<[string, number, string, string | null]>)
        .map(row => [row[0], JSON.stringify(row)]));
      const afterRows = new Map((JSON.parse(after.identity) as Array<[string, number, string, string | null]>)
        .map(row => [row[0], JSON.stringify(row)]));
      const changedIds = [...new Set([...beforeRows.keys(), ...afterRows.keys()])]
        .filter(id => beforeRows.get(id) !== afterRows.get(id))
        .sort();
      throw new Error(errorCode + ":" + changedIds.slice(0, 12).join(","));
    }
  }
}

/** Backward-compatible name for the Performance composition root. */
export class PerformanceCalculationSnapshotBoundaryV1 extends AuthoritativeRecordSnapshotBoundaryV1 {}
