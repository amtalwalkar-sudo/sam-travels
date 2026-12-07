import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { browserDatabase } from "../packages/storage-browser/src/database";
import { assertBrowserBackupTableCoverage } from "../packages/storage-browser/src/backup-snapshot";
import { registerBrowserBackupParticipants } from "../apps/web/src/register-browser-backup-participants";

describe("Phase 4B exhaustive browser persistence inventory", () => {
  let unregister: (() => void) | undefined;

  beforeEach(async () => {
    unregister = registerBrowserBackupParticipants();
    await browserDatabase.close();
    await browserDatabase.delete();
    await browserDatabase.open();
  });

  afterEach(async () => {
    unregister?.();
    unregister = undefined;
    await browserDatabase.close();
    await browserDatabase.delete();
  });

  it("classifies every live Dexie table as a required participant or an explicit local exclusion", () => {
    const liveTables = browserDatabase.tables.map(table => table.name);
    expect(liveTables).toEqual(expect.arrayContaining([
      "records", "driverState", "driverIntents", "driverEvents", "driverOutbox",
      "backupCheckpoints", "credentialVault", "credentialVaultMeta", "diagnostics",
    ]));
    expect(() => assertBrowserBackupTableCoverage(liveTables)).not.toThrow();
    expect(() => assertBrowserBackupTableCoverage([...liveTables, "unregistered-business-table"]))
      .toThrow("backup_table_registration_mismatch");
    expect(() => assertBrowserBackupTableCoverage(liveTables.filter(name => name !== "records")))
      .toThrow("backup_table_registration_mismatch");
  });

  it("fails closed when the browser backup inventory omits a registered table", () => {
    const liveTables = browserDatabase.tables.map(table => table.name);
    for (const name of liveTables) {
      expect(() => assertBrowserBackupTableCoverage(liveTables.filter(candidate => candidate !== name)),
        "removing " + name + " must be detected").toThrow("backup_table_registration_mismatch");
    }
  });
});
