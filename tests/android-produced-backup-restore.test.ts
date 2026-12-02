import "fake-indexeddb/auto";
import { existsSync, readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { browserDatabase } from "../packages/storage-browser/src/database";
import { exportBrowserSnapshot, markBrowserRestoreVerified, discardVerifiedBrowserCheckpoint } from "../packages/storage-browser/src";
import { toCanonicalBackupSnapshotV1 } from "../packages/storage-browser/src/canonical-backup-snapshot";
import { restoreBackupForCurrentRuntime } from "../apps/web/src/backup-runtime";
import { registerBusinessSettingsBrowserBackupParticipant } from "../apps/web/src/business-settings-backup";
import { registerVehicleBrowserBackupParticipant } from "../apps/web/src/vehicle-backup";
import { registerDriverRecordsBrowserBackupParticipant } from "../apps/web/src/driver-records-backup";
import { registerFinanceBrowserBackupParticipant } from "../apps/web/src/finance-backup";
import { registerComplianceBrowserBackupParticipant } from "../apps/web/src/compliance-backup";
import { registerMaintenanceBrowserBackupParticipant } from "../apps/web/src/maintenance-backup";
import { registerBusinessExpensesBrowserBackupParticipant } from "../apps/web/src/business-expenses-backup";
import { registerPerformanceBrowserBackupParticipant } from "../apps/web/src/performance-backup";
import { parseBackupPackage, decryptBackupWithRecoveryKey } from "../packages/features/backup";
import { DexieRecordRepository } from "../packages/storage-browser/src";
import { TimelineEnrichmentQueue } from "../packages/features/timeline";

function canonicalSnapshotForComparison<
  TRecord extends { participantId: string; id: string; updatedAt?: string },
  TSnapshot extends { records: TRecord[] },
>(snapshot: TSnapshot) {
  return {
    ...snapshot,
    records: snapshot.records
      .map(record => {
        const normalized = { ...record };
        // Room and Dexie serialize equivalent instants with different precision.
        if (normalized.updatedAt && Number.isFinite(Date.parse(normalized.updatedAt))) {
          normalized.updatedAt = new Date(normalized.updatedAt).toISOString();
        }
        // The active driver-state row's updatedAt is destination-local restore
        // metadata, not portable business state; the state/revision/event remain
        // compared exactly in the record payload.
        if (normalized.participantId === "work-driver-state") {
          delete normalized.updatedAt;
        }
        return normalized;
      })
      .sort((left, right) =>
        left.participantId.localeCompare(right.participantId) || left.id.localeCompare(right.id),
      ),
  };
}
describe("Android-produced populated encrypted package through production Browser restore", () => {
  let unregister: Array<() => void> = [];

  beforeEach(async () => {
    await browserDatabase.delete();
    await browserDatabase.open();
    unregister = [
      registerBusinessSettingsBrowserBackupParticipant(),
      registerVehicleBrowserBackupParticipant(),
      registerDriverRecordsBrowserBackupParticipant(),
      registerFinanceBrowserBackupParticipant(),
      registerComplianceBrowserBackupParticipant(),
      registerMaintenanceBrowserBackupParticipant(),
      registerBusinessExpensesBrowserBackupParticipant(),
      registerPerformanceBrowserBackupParticipant(),
    ];
  });

  afterEach(async () => {
    unregister.reverse().forEach(dispose => dispose());
    unregister = [];
    browserDatabase.close();
    await browserDatabase.delete();
  });

  it.skipIf(!existsSync("fixtures/generated/android-populated-semantic-backup-v2.json"))("authenticates, restores, reopens and re-exports the Android writer's populated Stage 1 graph", async () => {
    const fixture = JSON.parse(readFileSync(
      "fixtures/generated/android-populated-semantic-backup-v2.json", "utf8",
    )) as { recoveryKey: string; backup: unknown; expectedSnapshot: unknown };
    const backup = parseBackupPackage(new TextEncoder().encode(JSON.stringify(fixture.backup)));
    const plaintext = await decryptBackupWithRecoveryKey(backup, fixture.recoveryKey);
    const importedCanonical = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(plaintext));
    // The Android artifact carries the exact canonical Room export that was
    // encrypted. Check the decrypted payload against that source oracle before
    // exercising Browser/Dexie production restore.
    expect(importedCanonical).toEqual(fixture.expectedSnapshot);

    const restored = await restoreBackupForCurrentRuntime({
      backup,
      secret: { recoveryKey: fixture.recoveryKey },
      confirmed: true,
    });
    expect(restored.restoredCount).toBe(importedCanonical.records.length);

    const importedExport = await exportBrowserSnapshot("0.1.0");
    const restoredCanonical = toCanonicalBackupSnapshotV1(
      importedExport.data, importedExport.manifest as never,
    );
    expect(canonicalSnapshotForComparison(restoredCanonical)).toEqual(canonicalSnapshotForComparison(importedCanonical));

    await markBrowserRestoreVerified(restored.checkpointId);
    await discardVerifiedBrowserCheckpoint(restored.checkpointId);
    browserDatabase.close();
    await browserDatabase.open();
    const reopened = await exportBrowserSnapshot("0.1.0");
    expect(canonicalSnapshotForComparison(toCanonicalBackupSnapshotV1(reopened.data, reopened.manifest as never)))
      .toEqual(canonicalSnapshotForComparison(importedCanonical));

    const eventId = "event-shift-start-001";
    const originalWorkEvent = await browserDatabase.driverEvents.get(eventId);
    expect(originalWorkEvent?.gps).toMatchObject({
      latitude: 19.076, longitude: 72.8777, fixAt: "2026-11-01T04:45:00.000Z",
    });
    const records = new DexieRecordRepository();
    const enrichmentId = "timeline-enrichment:" + eventId;
    expect(await records.get(enrichmentId)).toMatchObject({
      data: { eventId, status: "pending", captureStatus: "captured", fixAt: "2026-11-01T04:45:00.000Z" },
    });
    const reverse = vi.fn(async () => "Synthetic Mumbai locality");
    const queue = new TimelineEnrichmentQueue(
      records, { run: operation => operation() }, { provider: "geoapify", reverse },
    );
    await queue.drain();
    expect(await records.get(enrichmentId)).toMatchObject({
      data: {
        eventId, status: "resolved", label: "Synthetic Mumbai locality",
        latitude: 19.076, longitude: 72.8777, fixAt: "2026-11-01T04:45:00.000Z",
      },
    });
    expect(reverse).toHaveBeenCalledTimes(1);
    const completedEnrichment = await records.get(enrichmentId);
    await queue.drain();
    expect(reverse).toHaveBeenCalledTimes(1);
    expect(await records.get(enrichmentId)).toEqual(completedEnrichment);
    expect(await browserDatabase.driverEvents.get(eventId)).toEqual(originalWorkEvent);
  });
});
