import type { AtomicRecordRepository } from "../../core/src/repositories";
import type { RecordEnvelope } from "../../core/src/types";
import { assertRecordEnvelope } from "../../core/src/persistence-contract";
import type { PreBusinessRecoverySourceV1 } from "../../domain/src/performance-calculation-v1";
import type { BusinessSettingsService } from "./business-settings-service";
import { FeatureRecordService, type FeatureRecordOperationIdentityV1, type FeatureRecordSource } from "./feature-record-service";
import type {
  PerformanceBusinessSettingsReadModel,
  PerformanceDriverTargetReadModel,
} from "./performance-calculation-service";

export const PERFORMANCE_ADMIN_SETTINGS_RECORD_ID = "feature:performance:settings";
const PERFORMANCE_RECORD_PREFIX = "feature:performance:";
const PRE_BUSINESS_COST_PREFIX = PERFORMANCE_RECORD_PREFIX + "pre-business-cost:";
const PRE_BUSINESS_DATE_ASSIGNMENT_PREFIX = PERFORMANCE_RECORD_PREFIX + "pre-business-cost-date-assignment:";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type PerformanceAdminSettingsRecordV1 = Readonly<{
  schemaVersion: 1;
  kind: "settings";
  monthlyDriverTargetPaise: number;
}>;
export type PerformancePreBusinessCostRecordV1 = Readonly<{
  schemaVersion: 1;
  kind: "pre_business_cost";
  amountPaise: number;
  note: string;
  commandId: string;
}>;
export type PerformancePreBusinessCostDateAssignmentRecordV1 = Readonly<{
  schemaVersion: 1;
  kind: "pre_business_cost_date_assignment";
  sourceId: string;
  sourceRevision: number;
  beforeBusinessDate: string | null;
  afterBusinessDate: string;
  reason: string;
  commandId: string;
  chainRevision: number;
  supersedesAssignmentId: string | null;
}>;
type PerformanceAdminRecordV1 = PerformanceAdminSettingsRecordV1 | PerformancePreBusinessCostRecordV1 | PerformancePreBusinessCostDateAssignmentRecordV1;

function isValidBusinessDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value + "T00:00:00.000Z")) &&
    new Date(value + "T00:00:00.000Z").toISOString().slice(0, 10) === value;
}
function validatePerformanceAdminRecord(value: unknown): asserts value is PerformanceAdminRecordV1 {
  if (!value || typeof value !== "object" || (value as { schemaVersion?: unknown }).schemaVersion !== 1) {
    throw new Error("performance_admin_record_invalid");
  }
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  if (record.kind === "settings") {
    if (keys.join("|") !== "kind|monthlyDriverTargetPaise|schemaVersion" ||
        !Number.isSafeInteger(record.monthlyDriverTargetPaise) ||
        (record.monthlyDriverTargetPaise as number) < 0) {
      throw new Error("performance_driver_target_invalid");
    }
    return;
  }
  if (record.kind === "pre_business_cost") {
    if (keys.join("|") !== "amountPaise|commandId|kind|note|schemaVersion" ||
        !Number.isSafeInteger(record.amountPaise) || (record.amountPaise as number) <= 0 ||
        typeof record.note !== "string" || !record.note.trim() ||
        typeof record.commandId !== "string" || !UUID.test(record.commandId)) {
      throw new Error("performance_pre_business_cost_invalid");
    }
    return;
  }
  if (record.kind === "pre_business_cost_date_assignment") {
    const date = (value: unknown): boolean => typeof value === "string" &&
      /^\d{4}-\d{2}-\d{2}$/.test(value) &&
      Number.isFinite(Date.parse(value + "T00:00:00.000Z")) &&
      new Date(value + "T00:00:00.000Z").toISOString().slice(0, 10) === value;
    if (keys.join("|") !== "afterBusinessDate|beforeBusinessDate|chainRevision|commandId|kind|reason|schemaVersion|sourceId|sourceRevision|supersedesAssignmentId" ||
        typeof record.sourceId !== "string" || !record.sourceId.startsWith(PRE_BUSINESS_COST_PREFIX) ||
        !Number.isSafeInteger(record.sourceRevision) || (record.sourceRevision as number) < 1 ||
        !(record.beforeBusinessDate === null || (typeof record.beforeBusinessDate === "string" && record.beforeBusinessDate.length <= 32)) ||
        !date(record.afterBusinessDate) || typeof record.reason !== "string" || !record.reason.trim() ||
        typeof record.commandId !== "string" || !UUID.test(record.commandId) ||
        !Number.isSafeInteger(record.chainRevision) || (record.chainRevision as number) < 1 ||
        !(record.supersedesAssignmentId === null || typeof record.supersedesAssignmentId === "string")) {
      throw new Error("performance_pre_business_cost_date_assignment_invalid");
    }
    return;
  }
  throw new Error("performance_admin_record_kind_invalid");
}

/** Admin-owned, revisioned target and append-only pre-business cost source records. */
export class PerformanceAdminSettingsServiceV1
implements PerformanceDriverTargetReadModel {
  private readonly records: FeatureRecordService<PerformanceAdminRecordV1>;
  private snapshot?: Promise<Array<RecordEnvelope<PerformanceAdminRecordV1>>>;

  constructor(private readonly repository: AtomicRecordRepository, now?: () => string) {
    this.records = new FeatureRecordService(repository, {
      featureId: "performance",
      recordIdPrefix: PERFORMANCE_RECORD_PREFIX,
      validate: validatePerformanceAdminRecord,
    }, now);
  }

  private async listValidatedRecords(): Promise<Array<RecordEnvelope<PerformanceAdminRecordV1>>> {
    const rows = await this.repository.list<unknown>();
    return rows.filter(row => row.id.startsWith(PERFORMANCE_RECORD_PREFIX) && !row.deletedAt)
      .map(row => {
        const data = row.data as { kind?: unknown } | undefined;
        const businessDate = (row as { businessDate?: unknown }).businessDate;
        const legacyManualDate = data?.kind === "pre_business_cost" &&
          businessDate !== undefined && !(typeof businessDate === "string" && isValidBusinessDate(businessDate));
        if (legacyManualDate) {
          const { businessDate: _invalidLegacyDate, ...validEnvelope } = row;
          assertRecordEnvelope(validEnvelope as RecordEnvelope<unknown>);
        } else {
          assertRecordEnvelope(row);
        }
        validatePerformanceAdminRecord(row.data);
        return row as RecordEnvelope<PerformanceAdminRecordV1>;
      }).sort((left, right) => left.id.localeCompare(right.id));
  }

  async getSettings(): Promise<RecordEnvelope<PerformanceAdminSettingsRecordV1> | undefined> {
    const record = await this.records.get(PERFORMANCE_ADMIN_SETTINGS_RECORD_ID);
    if (!record) return undefined;
    if (record.data.kind !== "settings") throw new Error("performance_admin_settings_identity_mismatch");
    return record as RecordEnvelope<PerformanceAdminSettingsRecordV1>;
  }

  async setMonthlyDriverTargetPaise(
    monthlyDriverTargetPaise: number,
    source: FeatureRecordSource,
    operation?: FeatureRecordOperationIdentityV1,
    now?: string,
  ): Promise<RecordEnvelope<PerformanceAdminSettingsRecordV1>> {
    if (!Number.isSafeInteger(monthlyDriverTargetPaise) || monthlyDriverTargetPaise < 0) {
      throw new Error("performance_driver_target_invalid");
    }
    const data: PerformanceAdminSettingsRecordV1 = {
      schemaVersion: 1, kind: "settings", monthlyDriverTargetPaise,
    };
    if (operation) {
      const replay = await this.records.replayOperation(operation, PERFORMANCE_ADMIN_SETTINGS_RECORD_ID, data);
      if (replay) return replay as RecordEnvelope<PerformanceAdminSettingsRecordV1>;
    }
    const current = await this.getSettings();
    if (!current) {
      return this.records.create({
        id: PERFORMANCE_ADMIN_SETTINGS_RECORD_ID, data, source, operation, now,
      }) as Promise<RecordEnvelope<PerformanceAdminSettingsRecordV1>>;
    }
    return this.records.update({
      id: PERFORMANCE_ADMIN_SETTINGS_RECORD_ID, expectedRevision: current.revision, data, operation, now,
    }) as Promise<RecordEnvelope<PerformanceAdminSettingsRecordV1>>;
  }

  async prepareSnapshot(_from: string, _to: string): Promise<void> {
    this.snapshot = this.listValidatedRecords();
    await this.snapshot;
  }

  releaseSnapshot(): void {
    this.snapshot = undefined;
  }

  async getSourceSnapshotIdentity(): Promise<string | undefined> {
    const records = this.snapshot ? await this.snapshot : await this.listValidatedRecords();
    const settings = records.find(record => record.id === PERFORMANCE_ADMIN_SETTINGS_RECORD_ID);
    if (!settings) return undefined;
    if (settings.data.kind !== "settings") throw new Error("performance_admin_settings_identity_mismatch");
    const manual = records.filter(record => record.data.kind === "pre_business_cost" ||
        record.data.kind === "pre_business_cost_date_assignment")
      .map(record => record.id + "@" + record.revision + ":" +
        (record.data.kind === "pre_business_cost" ? (record.businessDate ?? "undated") : record.data.kind === "pre_business_cost_date_assignment" ? record.data.afterBusinessDate : "settings"))
      .sort();
    return "performance-driver-target:" + settings.id + "@" + settings.revision + "|manual:" + manual.join(",");
  }

  async getMonthlyTargetPaise(): Promise<number> {
    const settings = this.snapshot
      ? (await this.snapshot).find(record => record.id === PERFORMANCE_ADMIN_SETTINGS_RECORD_ID)
      : await this.getSettings();
    if (!settings) throw new Error("performance_driver_target_not_configured");
    if (settings.data.kind !== "settings") throw new Error("performance_admin_settings_identity_mismatch");
    return settings.data.monthlyDriverTargetPaise;
  }

  async createPreBusinessCost(input: {
    commandId: string;
    amountPaise: number;
    note: string;
    businessDate: string;
    source: FeatureRecordSource;
    operation?: FeatureRecordOperationIdentityV1;
    now?: string;
  }): Promise<RecordEnvelope<PerformancePreBusinessCostRecordV1>> {
    if (!UUID.test(input.commandId) || !Number.isSafeInteger(input.amountPaise) ||
        input.amountPaise <= 0 || typeof input.note !== "string" || !input.note.trim() ||
        typeof input.businessDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(input.businessDate) ||
        !Number.isFinite(Date.parse(input.businessDate + "T00:00:00.000Z")) ||
        new Date(input.businessDate + "T00:00:00.000Z").toISOString().slice(0, 10) !== input.businessDate) {
      throw new Error("performance_pre_business_cost_invalid");
    }
    const commandId = input.commandId.toLowerCase();
    const id = PRE_BUSINESS_COST_PREFIX + commandId;
    const data: PerformancePreBusinessCostRecordV1 = {
      schemaVersion: 1, kind: "pre_business_cost",
      amountPaise: input.amountPaise, note: input.note.trim(), commandId,
    };
    if (input.operation) {
      const replay = await this.records.replayOperation(input.operation, id, data);
      if (replay) {
        if (replay.businessDate !== input.businessDate) throw new Error("performance_pre_business_cost_idempotency_conflict");
        return replay as RecordEnvelope<PerformancePreBusinessCostRecordV1>;
      }
    }
    const existing = await this.records.get(id);
    if (existing) {
      if (existing.data.kind !== "pre_business_cost" ||
          existing.data.amountPaise !== input.amountPaise || existing.data.note !== input.note.trim() ||
          existing.data.commandId !== commandId || existing.businessDate !== input.businessDate) {
        throw new Error("performance_pre_business_cost_idempotency_conflict");
      }
      return existing as RecordEnvelope<PerformancePreBusinessCostRecordV1>;
    }
    try {
      return await this.records.create({
        id, data, source: input.source, businessDate: input.businessDate, operation: input.operation, now: input.now,
      }) as RecordEnvelope<PerformancePreBusinessCostRecordV1>;
    } catch (error) {
      // Concurrent retries may race after both observe the identity as absent.
      // Re-read the CAS winner and accept only an exact idempotent replay.
      const committed = await this.records.get(id);
      if (committed?.data.kind === "pre_business_cost" &&
          committed.data.amountPaise === input.amountPaise &&
          committed.data.note === input.note.trim() &&
          committed.data.commandId === commandId && committed.businessDate === input.businessDate) {
        return committed as RecordEnvelope<PerformancePreBusinessCostRecordV1>;
      }
      if (committed) throw new Error("performance_pre_business_cost_idempotency_conflict");
      throw error;
    }
  }

  async assignPreBusinessCostDate(input: {
    sourceId: string; sourceRevision: number; afterBusinessDate: string; reason: string;
    commandId: string; source: FeatureRecordSource; operation?: FeatureRecordOperationIdentityV1; now?: string;
  }): Promise<RecordEnvelope<PerformancePreBusinessCostDateAssignmentRecordV1>> {
    const validDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) &&
      Number.isFinite(Date.parse(value + "T00:00:00.000Z")) &&
      new Date(value + "T00:00:00.000Z").toISOString().slice(0, 10) === value;
    if (!input.sourceId.startsWith(PRE_BUSINESS_COST_PREFIX) || !Number.isSafeInteger(input.sourceRevision) ||
        input.sourceRevision < 1 || !validDate(input.afterBusinessDate) || !input.reason.trim() ||
        !UUID.test(input.commandId)) throw new Error("performance_pre_business_cost_date_assignment_invalid");
    const source = (await this.listValidatedRecords()).find(record => record.id === input.sourceId);
    if (!source || source.revision !== input.sourceRevision || source.data.kind !== "pre_business_cost") {
      throw new Error("performance_pre_business_cost_date_assignment_source_stale");
    }
    const all = await this.listValidatedRecords();
    const commandReplay = all.find(row => row.data.kind === "pre_business_cost_date_assignment" &&
      row.data.commandId === input.commandId.toLowerCase());
    if (commandReplay) {
      if (commandReplay.data.kind !== "pre_business_cost_date_assignment" ||
          commandReplay.data.sourceId !== input.sourceId || commandReplay.data.sourceRevision !== source.revision ||
          commandReplay.data.afterBusinessDate !== input.afterBusinessDate ||
          commandReplay.data.reason !== input.reason.trim() ||
          commandReplay.businessDate !== input.afterBusinessDate) {
        throw new Error("performance_pre_business_cost_date_assignment_idempotency_conflict");
      }
      return commandReplay as RecordEnvelope<PerformancePreBusinessCostDateAssignmentRecordV1>;
    }
    const chain = all.filter(row => row.data.kind === "pre_business_cost_date_assignment" &&
      row.data.sourceId === input.sourceId).sort((a,b) =>
        (a.data.kind === "pre_business_cost_date_assignment" ? a.data.chainRevision : 0) -
        (b.data.kind === "pre_business_cost_date_assignment" ? b.data.chainRevision : 0));
    let currentDate: string | null = typeof source.businessDate === "string" ? source.businessDate : null;
    let previousId: string | null = null;
    for (let index = 0; index < chain.length; index++) {
      const row = chain[index];
      if (row.data.kind !== "pre_business_cost_date_assignment" ||
          row.data.chainRevision !== index + 1 || row.data.sourceRevision !== source.revision ||
          row.data.beforeBusinessDate !== currentDate || row.data.supersedesAssignmentId !== previousId) {
        throw new Error("performance_pre_business_cost_date_assignment_chain_conflict");
      }
      currentDate = row.data.afterBusinessDate;
      previousId = row.id;
    }
    const chainRevision = chain.length + 1;
    const id = PRE_BUSINESS_DATE_ASSIGNMENT_PREFIX + encodeURIComponent(input.sourceId) + ":" + chainRevision;
    const data: PerformancePreBusinessCostDateAssignmentRecordV1 = {
      schemaVersion: 1, kind: "pre_business_cost_date_assignment", sourceId: input.sourceId,
      sourceRevision: source.revision, beforeBusinessDate: currentDate,
      afterBusinessDate: input.afterBusinessDate, reason: input.reason.trim(),
      commandId: input.commandId.toLowerCase(), chainRevision, supersedesAssignmentId: previousId,
    };
    if (input.operation) {
      const replay = await this.records.replayOperation(input.operation, id, data);
      if (replay) {
        if (replay.businessDate !== input.afterBusinessDate) {
          throw new Error("performance_pre_business_cost_date_assignment_idempotency_conflict");
        }
        return replay as RecordEnvelope<PerformancePreBusinessCostDateAssignmentRecordV1>;
      }
    }
    try {
      return await this.records.create({ id, data, source: input.source, businessDate: input.afterBusinessDate,
        operation: input.operation, now: input.now }) as RecordEnvelope<PerformancePreBusinessCostDateAssignmentRecordV1>;
    } catch (error) {
      const committed = await this.records.get(id);
      if (committed?.data.kind === "pre_business_cost_date_assignment" &&
          committed.data.commandId === input.commandId.toLowerCase() &&
          committed.data.afterBusinessDate === input.afterBusinessDate &&
          committed.data.reason === input.reason.trim()) {
        return committed as RecordEnvelope<PerformancePreBusinessCostDateAssignmentRecordV1>;
      }
      throw error;
    }
  }

  async listEntries(): Promise<readonly PreBusinessRecoverySourceV1[]> {
    const records = this.snapshot ? await this.snapshot : await this.listValidatedRecords();
    return Object.freeze(records.flatMap(record => {
      if (record.data.kind !== "pre_business_cost") return [];
      const chain = records.filter(row => row.data.kind === "pre_business_cost_date_assignment" &&
        row.data.sourceId === record.id).sort((a,b) =>
          (a.data.kind === "pre_business_cost_date_assignment" ? a.data.chainRevision : 0) -
          (b.data.kind === "pre_business_cost_date_assignment" ? b.data.chainRevision : 0));
      let effectiveDate: string | undefined = typeof record.businessDate === "string" ? record.businessDate : undefined;
      let previousId: string | null = null;
      let valid = true;
      const refs: { sourceId: string; revision: number }[] = [{ sourceId: record.id, revision: record.revision }];
      for (let index = 0; index < chain.length; index++) {
        const correction = chain[index];
        if (correction.data.kind !== "pre_business_cost_date_assignment" ||
            correction.data.chainRevision !== index + 1 || correction.data.sourceRevision !== record.revision ||
            correction.data.beforeBusinessDate !== (effectiveDate ?? null) ||
            correction.data.supersedesAssignmentId !== previousId) { valid = false; break; }
        effectiveDate = correction.data.afterBusinessDate;
        previousId = correction.id;
        refs.push({ sourceId: correction.id, revision: correction.revision });
      }
      const validEffectiveDate = valid && !!effectiveDate &&
        isValidBusinessDate(effectiveDate);
      return [Object.freeze({
        sourceId: record.id, revision: record.revision,
        amountPaise: record.data.amountPaise, note: record.data.note, origin: "manual" as const,
        ...(validEffectiveDate ? { businessDate: effectiveDate } : {}),
        ...(!valid ? { reviewRequired: "Manual cost date correction history is inconsistent and requires review." } : {}),
        ...(refs.length > 1 ? { sourceRefs: Object.freeze(refs) } : {}),
      })];
    }));
  }
}

/** Snapshot adapter for the authoritative business-wide start date and its revision. */
export class PerformanceBusinessSettingsAdapterV1 implements PerformanceBusinessSettingsReadModel {
  private snapshot?: ReturnType<BusinessSettingsService["get"]>;

  constructor(private readonly settings: Pick<BusinessSettingsService, "get">) {}

  async prepareSnapshot(): Promise<void> {
    this.snapshot = this.settings.get();
    await this.snapshot;
  }

  releaseSnapshot(): void {
    this.snapshot = undefined;
  }

  private async record() {
    return this.snapshot ? await this.snapshot : await this.settings.get();
  }

  async getBusinessStartDate(): Promise<string> {
    const settings = await this.record();
    if (!settings) throw new Error("business_start_date_not_configured");
    return settings.data.businessStartDate;
  }

  async getBusinessStartDateRevision(): Promise<number> {
    const settings = await this.record();
    if (!settings) throw new Error("business_start_date_not_configured");
    return settings.revision;
  }

  async getSnapshotIdentity(): Promise<string> {
    const settings = await this.record();
    if (!settings) throw new Error("business_start_date_not_configured");
    return "business-settings:" + settings.revision + ":" + settings.data.businessStartDate;
  }
}
