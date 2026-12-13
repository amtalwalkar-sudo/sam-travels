import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { FeatureExtensionUpgradeCoordinator, type FeatureExtensionUpgradeTransaction } from "../packages/application/src/feature-extension-upgrade-coordinator";
import type { FeatureDefinition } from "../packages/core/src/features";
import type { FeatureExtensionDefinition } from "../packages/core/src/feature-extension";
import type { FeatureExtensionCompatibilitySnapshot } from "../packages/core/src/feature-compatibility";
import { browserDatabase } from "../packages/storage-browser/src/database";
import { DexieFeatureExtensionUpgradeTransaction } from "../packages/storage-browser/src/feature-extension-upgrade-transaction";
import { upgradeInstalledBrowserFeatureExtension } from "../apps/web/src/feature-extension-upgrade";

const previousFeature: FeatureDefinition = {
  id: "persistent-addon",
  label: "Persistent Add-on",
  dataPolicy: "persistent",
  contractVersion: 1,
  dependencies: [{ id: "platform", contractVersion: 1 }],
  persistence: {
    schemaVersion: 1,
    migrations: [],
    backup: { participantId: "persistent-addon-records", snapshotVersion: 1, required: true },
    restore: { validatorId: "persistent-addon-records-v1", required: true },
    lifecycle: { disableRetainsData: true, removalRequiresMigration: true },
  },
};
const nextFeature: FeatureDefinition = {
  ...previousFeature,
  persistence: {
    ...previousFeature.persistence!,
    schemaVersion: 2,
    migrations: [{ fromVersion: 1, toVersion: 2, id: "persistent-addon-v1-v2" }],
  },
};
const previousExtension: FeatureExtensionDefinition = {
  id: "persistent-addon.core",
  version: 1,
  featureId: "persistent-addon",
  publicEntryPoint: "packages/features/persistent-addon/index.ts",
  feature: previousFeature,
};
const nextExtension: FeatureExtensionDefinition = {
  ...previousExtension,
  version: 2,
  feature: nextFeature,
};
const previous: FeatureExtensionCompatibilitySnapshot = { extension: previousExtension, feature: previousFeature };
const next: FeatureExtensionCompatibilitySnapshot = { extension: nextExtension, feature: nextFeature };
const runtimeDefinitions = { extensions: [nextExtension] };

class Transaction implements FeatureExtensionUpgradeTransaction<{ values: string[] }> {
  committed: { values: string[]; installedVersion: number } = { values: [], installedVersion: 1 };
  failPersist = false;
  calls = 0;

  async run<Result>(operation: (context: {
    migrationContext: { values: string[] };
    persistInstalledExtension(snapshot: FeatureExtensionCompatibilitySnapshot): Promise<void>;
  }) => Promise<Result>): Promise<Result> {
    this.calls += 1;
    const working = {
      values: [...this.committed.values],
      installedVersion: this.committed.installedVersion,
    };
    const result = await operation({
      migrationContext: working,
      persistInstalledExtension: async snapshot => {
        if (this.failPersist) throw new Error("injected_extension_publish_failure");
        working.installedVersion = snapshot.extension.version;
      },
    });
    this.committed = working;
    return result;
  }
}

describe("application feature extension upgrade coordinator", () => {
  it("runs migrations and publishes the installed extension in one transaction", async () => {
    const transaction = new Transaction();
    const version = await new FeatureExtensionUpgradeCoordinator().apply({
      previous, next, nextRuntimeDefinitions: runtimeDefinitions, currentSchemaVersion: 1,
      handlers: { "persistent-addon-v1-v2": context => { context.values.push("migrated"); } },
      transaction,
    });
    expect(version).toBe(2);
    expect(transaction.committed).toEqual({ values: ["migrated"], installedVersion: 2 });
    expect(transaction.calls).toBe(1);
  });

  it("rejects incompatible preflight before opening a transaction", async () => {
    const transaction = new Transaction();
    await expect(new FeatureExtensionUpgradeCoordinator().apply({
      previous,
      next: { ...next, extension: { ...nextExtension, version: 1 } },
      nextRuntimeDefinitions: runtimeDefinitions,
      currentSchemaVersion: 1,
      handlers: { "persistent-addon-v1-v2": () => undefined },
      transaction,
    })).rejects.toThrow("must increase its version");
    expect(transaction.calls).toBe(0);
  });

  it("rolls migration writes back when a migration fails", async () => {
    const transaction = new Transaction();
    await expect(new FeatureExtensionUpgradeCoordinator().apply({
      previous, next, nextRuntimeDefinitions: runtimeDefinitions, currentSchemaVersion: 1,
      handlers: { "persistent-addon-v1-v2": context => { context.values.push("partial"); throw new Error("injected_migration_failure"); } },
      transaction,
    })).rejects.toThrow("injected_migration_failure");
    expect(transaction.committed).toEqual({ values: [], installedVersion: 1 });
  });

  it("rolls migration writes back when installed-version publication fails", async () => {
    const transaction = new Transaction();
    transaction.failPersist = true;
    await expect(new FeatureExtensionUpgradeCoordinator().apply({
      previous, next, nextRuntimeDefinitions: runtimeDefinitions, currentSchemaVersion: 1,
      handlers: { "persistent-addon-v1-v2": context => { context.values.push("migrated"); } },
      transaction,
    })).rejects.toThrow("injected_extension_publish_failure");
    expect(transaction.committed).toEqual({ values: [], installedVersion: 1 });
  });
  describe("real IndexedDB transaction adapter", () => {

    it("routes the installed-extension entry point through the concrete browser adapter", async () => {
      const version = await upgradeInstalledBrowserFeatureExtension({
        previous, next, nextRuntimeDefinitions: runtimeDefinitions, currentSchemaVersion: 1,
        handlers: {
          "persistent-addon-v1-v2": async context => {
            await context.records.put({
              id: "feature:persistent-addon:entrypoint",
              schemaVersion: 1,
              createdAt: "2026-11-06T00:00:00.000Z",
              updatedAt: "2026-11-06T00:00:00.000Z",
              source: "web",
              revision: 1,
              data: { entrypoint: true },
            });
          },
        },
      });
      expect(version).toBe(2);
      expect((await browserDatabase.records.get("installed-extension:persistent-addon.core"))?.data)
        .toMatchObject({ extension: { version: 2 } });
      expect((await browserDatabase.records.get("feature:persistent-addon:entrypoint"))?.data)
        .toEqual({ entrypoint: true });
    });

    beforeEach(async () => {
      await browserDatabase.delete();
      await browserDatabase.open();
    });

    it("commits feature migrations and installed extension metadata together", async () => {
      const version = await new FeatureExtensionUpgradeCoordinator().apply({
        previous, next, nextRuntimeDefinitions: runtimeDefinitions, currentSchemaVersion: 1,
        handlers: {
          "persistent-addon-v1-v2": async context => {
            await context.records.put({
              id: "feature:persistent-addon:migrated",
              schemaVersion: 1,
              createdAt: "2026-11-06T00:00:00.000Z",
              updatedAt: "2026-11-06T00:00:00.000Z",
              source: "web",
              revision: 1,
              data: { migratedTo: 2 },
            });
          },
        },
        transaction: new DexieFeatureExtensionUpgradeTransaction("persistent-addon"),
      });
      expect(version).toBe(2);
      expect((await browserDatabase.records.get("feature:persistent-addon:migrated"))?.data).toEqual({ migratedTo: 2 });
      expect((await browserDatabase.records.get("installed-extension:persistent-addon.core"))?.data).toMatchObject({
        extension: { id: "persistent-addon.core", version: 2, featureId: "persistent-addon" },
        feature: { id: "persistent-addon", persistence: { schemaVersion: 2 } },
      });
    });

    it("rejects migration deletion outside the owning feature namespace", async () => {
      const protectedId = "feature:finance:loan:immutable";
      await browserDatabase.records.put({
        id: protectedId, schemaVersion: 1,
        createdAt: "2026-11-06T00:00:00.000Z", updatedAt: "2026-11-06T00:00:00.000Z",
        source: "web", revision: 1, data: { retained: true },
      });
      await expect(new FeatureExtensionUpgradeCoordinator().apply({
        previous, next, nextRuntimeDefinitions: runtimeDefinitions, currentSchemaVersion: 1,
        handlers: { "persistent-addon-v1-v2": context => context.records.remove(protectedId) },
        transaction: new DexieFeatureExtensionUpgradeTransaction("persistent-addon"),
      })).rejects.toThrow("feature_upgrade_delete_namespace_mismatch");
      expect(await browserDatabase.records.get(protectedId)).toMatchObject({ revision: 1, data: { retained: true } });
    });

    it("rolls back real IndexedDB migration writes when installed-version publication fails, then reopens and retries", async () => {
      const installedId = "installed-extension:persistent-addon.core";
      const migrationId = "feature:persistent-addon:publish-failure";
      const records = browserDatabase.records as unknown as { put: (...args: any[]) => Promise<unknown> };
      const originalPut = records.put;
      let publicationFailureInjected = false;
      records.put = async (...args: any[]) => {
        if ((args[0] as { id?: string } | undefined)?.id === installedId) {
          publicationFailureInjected = true;
          throw new Error("injected_indexeddb_extension_publish_failure");
        }
        return originalPut.apply(browserDatabase.records, args);
      };
      try {
        await expect(new FeatureExtensionUpgradeCoordinator().apply({
          previous, next, nextRuntimeDefinitions: runtimeDefinitions, currentSchemaVersion: 1,
          handlers: {
            "persistent-addon-v1-v2": async context => {
              await context.records.put({
                id: migrationId,
                schemaVersion: 1,
                createdAt: "2026-11-06T00:00:00.000Z",
                updatedAt: "2026-11-06T00:00:00.000Z",
                source: "web",
                revision: 1,
                data: { migratedTo: 2 },
              });
            },
          },
          transaction: new DexieFeatureExtensionUpgradeTransaction("persistent-addon"),
        })).rejects.toThrow("injected_indexeddb_extension_publish_failure");
      } finally {
        records.put = originalPut;
      }

      expect(publicationFailureInjected).toBe(true);
      await browserDatabase.close();
      await browserDatabase.open();
      expect(await browserDatabase.records.get(migrationId)).toBeUndefined();
      expect(await browserDatabase.records.get(installedId)).toBeUndefined();

      const version = await new FeatureExtensionUpgradeCoordinator().apply({
        previous, next, nextRuntimeDefinitions: runtimeDefinitions, currentSchemaVersion: 1,
        handlers: {
          "persistent-addon-v1-v2": async context => {
            await context.records.put({
              id: migrationId,
              schemaVersion: 1,
              createdAt: "2026-11-06T00:00:00.000Z",
              updatedAt: "2026-11-06T00:00:00.000Z",
              source: "web",
              revision: 1,
              data: { migratedTo: 2 },
            });
          },
        },
        transaction: new DexieFeatureExtensionUpgradeTransaction("persistent-addon"),
      });
      expect(version).toBe(2);
      expect((await browserDatabase.records.get(migrationId))?.data).toEqual({ migratedTo: 2 });
      expect((await browserDatabase.records.get(installedId))?.data).toMatchObject({
        extension: { id: "persistent-addon.core", version: 2, featureId: "persistent-addon" },
        feature: { id: "persistent-addon", persistence: { schemaVersion: 2 } },
      });
    });

    it("rolls back actual IndexedDB migration writes when a handler fails", async () => {
      await expect(new FeatureExtensionUpgradeCoordinator().apply({
        previous, next, nextRuntimeDefinitions: runtimeDefinitions, currentSchemaVersion: 1,
        handlers: {
          "persistent-addon-v1-v2": async context => {
            await context.records.put({
              id: "feature:persistent-addon:partial",
              schemaVersion: 1,
              createdAt: "2026-11-06T00:00:00.000Z",
              updatedAt: "2026-11-06T00:00:00.000Z",
              source: "web",
              revision: 1,
              data: { partial: true },
            });
            throw new Error("injected_indexeddb_migration_failure");
          },
        },
        transaction: new DexieFeatureExtensionUpgradeTransaction("persistent-addon"),
      })).rejects.toThrow("injected_indexeddb_migration_failure");
      expect(await browserDatabase.records.get("feature:persistent-addon:partial")).toBeUndefined();
      expect(await browserDatabase.records.get("installed-extension:persistent-addon.core")).toBeUndefined();
    });
  });

});
