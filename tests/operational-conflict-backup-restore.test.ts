import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { browserDatabase } from "../packages/storage-browser/src/database";
import { DexieDriverWorkflowRepository } from "../packages/storage-browser/src/driver-workflow";
import { createDriverCommand } from "../packages/features/work-shift";
import type { GpsFix } from "../packages/core/src/types";
import { exportBrowserSnapshot, restoreBrowserSnapshot } from "../packages/storage-browser/src";
import { registerBrowserBackupParticipants } from "../apps/web/src/register-browser-backup-participants";

const at = "2026-11-06T10:00:00.000Z";
const gps: GpsFix = {
  latitude: 19.076,
  longitude: 72.8777,
  horizontalAccuracyM: 8,
  fixAt: at,
  provider: "operational-conflict-backup-test",
};

describe("operational conflict evidence backup/restore", () => {
  let unregister: (() => void) | undefined;

  beforeEach(async () => {
    unregister = registerBrowserBackupParticipants();
    await browserDatabase.delete();
    await browserDatabase.open();
  });

  afterEach(() => {
    unregister?.();
    unregister = undefined;
    browserDatabase.close();
  });

  it("restores rejected-command evidence without changing the accepted event or state projection", async () => {
    const repository = new DexieDriverWorkflowRepository();
    const first = createDriverCommand(await repository.getSnapshot(), "shift_start", "pwa", "conflict-owner", at);
    await repository.queueIntent({ command: first, status: "pending_location", createdAt: at, updatedAt: at });

    const competing = createDriverCommand(
      await repository.getSnapshot(), "shift_start", "native_overlay", "conflict-loser", at,
    );
    await expect(repository.queueIntent({
      command: competing, status: "pending_location", createdAt: at, updatedAt: at,
    })).rejects.toThrow("competing_transition_pending");

    await repository.completeIntent(first.eventId, gps, at);
    const before = await repository.getSnapshot();
    const sourceEventsBefore = await repository.listEvents();
    const evidenceBefore = (await browserDatabase.records.toArray()).filter(row =>
      (row.data as { kind?: string }).kind === "operational_command_conflict"
    );
    expect(evidenceBefore).toHaveLength(1);
    expect(sourceEventsBefore.map(event => event.eventId)).toEqual(["conflict-owner"]);

    const snapshot = await exportBrowserSnapshot("0.1.0");
    await browserDatabase.records.clear();
    await browserDatabase.driverState.clear();
    await browserDatabase.driverIntents.clear();
    await browserDatabase.driverEvents.clear();
    await browserDatabase.driverOutbox.clear();

    await restoreBrowserSnapshot({
      data: snapshot.data,
      manifest: snapshot.manifest as never,
      confirmed: true,
    });

    const after = await new DexieDriverWorkflowRepository().getSnapshot();
    const sourceEventsAfter = await new DexieDriverWorkflowRepository().listEvents();
    const evidenceAfter = (await browserDatabase.records.toArray()).filter(row =>
      (row.data as { kind?: string }).kind === "operational_command_conflict"
    );

    expect(after).toEqual(before);
    expect(sourceEventsAfter.map(event => event.eventId)).toEqual(["conflict-owner"]);
    expect(evidenceAfter).toHaveLength(1);
    expect(evidenceAfter[0].data).toMatchObject({
      kind: "operational_command_conflict",
      decision: "competing_revision_conflict",
      relatedEventIds: ["conflict-owner"],
    });
    expect(await browserDatabase.driverOutbox.count()).toBe(1);
  });
});
