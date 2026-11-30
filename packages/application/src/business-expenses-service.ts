import type { AtomicRecordRepository } from "../../core/src/repositories";
import type { RecordEnvelope } from "../../core/src/types";
import { FeatureRecordService, type FeatureRecordOperationIdentityV1, type FeatureRecordSource } from "./feature-record-service";
import { projectHistoricalCorrectionsV1, type HistoricalCorrectionV1 } from "../../domain/src/historical-correction";
import type { SubmitHistoricalCorrectionV1 } from "./historical-correction-service";
import type { OperatingConfigurationServiceV1 } from "./operating-configuration-service";
import { driverRecordId } from "../../domain/src/driver-record-identity";

export type FuelPurchaseV1 = Readonly<{
  schemaVersion: 1; kind: "fuel_purchase"; id: string; revision: number;
  businessDate: string; occurredAt: string; vehicleId: string; odometerKm: number;
  pricePaisePerKg: number; amountPaise: number; partialRefill: boolean;
}>;
export type BusinessExpenseEntryV1 = Readonly<{
  schemaVersion: 1; kind: "business_expense"; id: string; revision: number;
  sourceKind: "platform_fee" | "traffic_challan" | "miscellaneous";
  businessDate: string; amountPaise: number; currencyCode: "INR";
  effect: "charge" | "reversal"; reversesSourceId?: string; vehicleId?: string;
  driverId?: string; category?: string; description?: string; reference?: string;
  alreadyNettedFromIncome?: boolean; paymentStatus?: "unpaid" | "paid";
  tripExpenseTreatment?: "standalone" | "already-in-trip-closeout"; tripFinancialSourceId?: string;
  tripFinancialComponent?: "toll" | "parking" | "combined";
}>;
export type BusinessExpenseRecordV1 = FuelPurchaseV1 | BusinessExpenseEntryV1;
export type FuelPurchaseInputV1 = Omit<FuelPurchaseV1, "schemaVersion" | "kind" | "id" | "revision">;
export type BusinessExpenseEntryInputV1 = Omit<BusinessExpenseEntryV1, "schemaVersion" | "kind" | "id" | "revision">;
export type ExactRatioV1 = Readonly<{ numerator: string; denominator: string }>;
export type FuelIntervalV1 = Readonly<{
  calculationVersion: "business-expenses.fuel-interval.v1";
  status: "available" | "incomplete" | "needs_attention";
  startCheckpointId: string; endCheckpointId?: string;
  sourcePurchaseIds: readonly string[]; sourceRevisions: readonly number[]; distanceKm?: number;
  quantityMilliKg?: number; spendPaise?: number; kmPerKg?: ExactRatioV1;
  effectiveCostPaisePerKg?: ExactRatioV1; costPaisePerKm?: ExactRatioV1;
  issue?: "awaiting_full_checkpoint" | "odometer_not_increasing" | "ambiguous_timestamp" | "invalid_interval_sources";
}>;
export type FuelCostRateHistoryEntryV1 = Readonly<{
  calculationVersion: "business-expenses.fuel-cost-rate-history.v1"; effectiveFrom: string; completionBusinessDate: string;
  costPaisePerKm: ExactRatioV1; cumulativeSpendPaise: number; cumulativeDistanceKm: number;
  intervalEndCheckpointIds: readonly string[]; sourcePurchaseIds: readonly string[]; sourceRevisions: readonly number[];
}>;
export type DailyBusinessExpenseV1 = Readonly<{
  businessDate: string; currencyCode: "INR"; fuelPaise: number; platformFeesPaise: number;
  trafficChallansPaise: number; miscellaneousPaise: number; reportedSourceExpensePaise: number;
  normalOperatingExpensePaise: number; fullCostExpensePaise: number;
  sourceIds: readonly string[]; sourceRevisions: readonly number[];
}>;
export type FuelReadModelsV1 = Readonly<{
  fuelPurchases: readonly RecordEnvelope<FuelPurchaseV1>[];
  fuelCostRates: readonly FuelCostRateHistoryEntryV1[];
  dailyExpenseOutputs: readonly DailyBusinessExpenseV1[];
}>;

export type BusinessExpensesDomain = Readonly<{
  validateRecord(value: unknown): asserts value is BusinessExpenseRecordV1;
  validateFuelPurchase(value: unknown): asserts value is FuelPurchaseV1;
  validateExpenseEntry(value: unknown): asserts value is BusinessExpenseEntryV1;
  calculateDailyExpenses(fuel: readonly FuelPurchaseV1[], entries: readonly BusinessExpenseEntryV1[]): readonly DailyBusinessExpenseV1[];
  calculateFuelIntervals(fuel: readonly FuelPurchaseV1[]): readonly FuelIntervalV1[];
  calculateFuelCostRateHistory(fuel: readonly FuelPurchaseV1[], intervals?: readonly FuelIntervalV1[]): readonly FuelCostRateHistoryEntryV1[];
}>;
export type BusinessExpenseVehicleDirectory = {
  getById(id: string): Promise<RecordEnvelope<{ lifecycleState: string }> | undefined>;
};
export type BusinessExpenseHistoricalCorrectionPortV1 = Readonly<{
  listForTarget(targetRecordId: string): Promise<HistoricalCorrectionV1[]>;
  submit?(input: SubmitHistoricalCorrectionV1): Promise<Readonly<{
    correction: HistoricalCorrectionV1; currentData: unknown; chainRevision: number;
  }>>;
}>;

const PREFIX = "feature:business-expenses:";
const FUEL_PREFIX = PREFIX + "fuel:";
const ENTRY_PREFIX = PREFIX + "entry:";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function sourceId(prefix: string, uuid: string): string {
  if (typeof uuid !== "string" || !UUID.test(uuid)) throw new Error("business_expense_uuid_invalid");
  return prefix + uuid.toLowerCase();
}

/** Shared application service for authoritative expense facts and deterministic read models. */
export class BusinessExpensesService {
  private readonly records: FeatureRecordService<BusinessExpenseRecordV1>;

  constructor(
    private readonly repository: AtomicRecordRepository,
    private readonly domain: BusinessExpensesDomain,
    private readonly vehicles: BusinessExpenseVehicleDirectory,
    now: () => string = () => new Date().toISOString(),
    private readonly historicalCorrections?: BusinessExpenseHistoricalCorrectionPortV1,
    private readonly operatingConfiguration?: Pick<OperatingConfigurationServiceV1, "get" | "assertCurrent"> &
      Partial<Pick<OperatingConfigurationServiceV1, "getForReadOnly" | "getVehicleForReadOnly" | "assertCurrentForReadOnly" | "assertVehicleCurrentForReadOnly">>,
  ) {
    this.records = new FeatureRecordService(repository, {
      featureId: "business-expenses",
      recordIdPrefix: PREFIX,
      validate: domain.validateRecord,
    }, now);
  }

  private async requireVehicle(vehicleId: string, expectedConfiguration?: Awaited<ReturnType<OperatingConfigurationServiceV1["get"]>>) {
    const configuration = expectedConfiguration ?? await this.operatingConfiguration?.get();
    if (configuration && configuration.vehicleId !== vehicleId) throw new Error("business_expense_operating_vehicle_mismatch");
    const vehicle = await this.vehicles.getById(vehicleId);
    if (!vehicle) throw new Error("business_expense_vehicle_not_found");
    return configuration;
  }

  async createFuelPurchase(input: {
    uuid: string; data: FuelPurchaseInputV1; source: FeatureRecordSource;
    operation?: FeatureRecordOperationIdentityV1;
    now?: string;
  }): Promise<RecordEnvelope<FuelPurchaseV1>> {
    const operating = this.operatingConfiguration?.getVehicleForReadOnly
      ? await this.operatingConfiguration.getVehicleForReadOnly()
      : await this.requireVehicle(input.data.vehicleId);
    if (operating && operating.vehicleId !== input.data.vehicleId) throw new Error("business_expense_operating_vehicle_mismatch");
    if (this.operatingConfiguration?.getVehicleForReadOnly && operating) {
      await this.vehicles.getById(input.data.vehicleId).then(vehicle => {
        if (!vehicle) throw new Error("business_expense_vehicle_not_found");
      });
      await this.operatingConfiguration.assertVehicleCurrentForReadOnly?.(operating as Awaited<ReturnType<NonNullable<OperatingConfigurationServiceV1["getVehicleForReadOnly"]>>>);
    }
    const id = sourceId(FUEL_PREFIX, input.uuid);
    const data: FuelPurchaseV1 = { ...input.data, schemaVersion: 1, kind: "fuel_purchase", id, revision: 1 };
    this.domain.validateFuelPurchase(data);
    if (operating) await this.operatingConfiguration?.assertCurrent(operating);
    return this.records.create({ id, data, source: input.source, businessDate: data.businessDate, operation: input.operation, now: input.now }) as
      Promise<RecordEnvelope<FuelPurchaseV1>>;
  }


  async createExpenseEntry(input: {
    uuid: string; data: BusinessExpenseEntryInputV1; source: FeatureRecordSource;
    operation?: FeatureRecordOperationIdentityV1; now?: string;
  }): Promise<RecordEnvelope<BusinessExpenseEntryV1>> {
    const id = sourceId(ENTRY_PREFIX, input.uuid);
    // Expense entries must remain available while Work locks its selected driver.
    const operating = await (this.operatingConfiguration?.getForReadOnly?.() ?? this.operatingConfiguration?.get());
    const driverId = input.data.driverId ?? (
      operating && input.data.effect === "charge" &&
      (input.data.sourceKind === "traffic_challan" || input.data.sourceKind === "miscellaneous")
        ? driverRecordId(operating.driverId)
        : undefined
    );
    const data: BusinessExpenseEntryV1 = {
      ...input.data,
      ...(driverId ? { driverId } : {}),
      schemaVersion: 1, kind: "business_expense", id, revision: 1,
    };
    if (data.sourceKind === "platform_fee" && !data.vehicleId) {
      throw new Error("platform_fee_vehicle_required");
    }
    if (data.sourceKind === "platform_fee" && data.alreadyNettedFromIncome === true) {
      throw new Error("business_expense_platform_fee_netting_not_supported");
    }
    if (data.sourceKind === "miscellaneous" && /\b(tolls?|parking)\b/i.test(data.category ?? "") &&
        data.tripExpenseTreatment !== "standalone" &&
        data.tripExpenseTreatment !== "already-in-trip-closeout") {
      throw new Error("business_expense_toll_parking_treatment_required");
    }
    if (operating && data.driverId !== undefined && data.driverId !== driverRecordId(operating.driverId)) {
      throw new Error("business_expense_operating_driver_mismatch");
    }
    this.domain.validateExpenseEntry(data);
    if (data.vehicleId) await this.requireVehicle(data.vehicleId, operating);
    if (data.sourceKind === "traffic_challan" && !data.vehicleId) {
      throw new Error("traffic_challan_vehicle_required");
    }
    if (data.sourceKind === "traffic_challan" && !data.description?.trim() && !data.reference?.trim()) {
      throw new Error("traffic_challan_reason_or_reference_required");
    }
    if (data.sourceKind === "traffic_challan" && data.paymentStatus !== "unpaid" && data.paymentStatus !== "paid") {
      throw new Error("traffic_challan_payment_status_required");
    }
    if (data.sourceKind !== "traffic_challan" && data.paymentStatus !== undefined) {
      throw new Error("traffic_challan_payment_status_not_applicable");
    }
    if (data.sourceKind === "platform_fee" && !data.reference?.trim()) {
      throw new Error("platform_fee_source_reference_required");
    }
    if (data.sourceKind === "miscellaneous" && !data.category?.trim()) {
      throw new Error("miscellaneous_expense_category_required");
    }
    if (data.sourceKind !== "platform_fee" && data.alreadyNettedFromIncome !== undefined) {
      throw new Error("business_expense_income_treatment_not_applicable");
    }
    if (data.tripFinancialSourceId) {
      const linked = await this.repository.get(data.tripFinancialSourceId);
      const linkedData = linked?.data as {
        kind?: string; status?: string; tripContext?: { operationalDate?: string };
        tollPaise?: number; tollPayer?: string; parkingPaise?: number; parkingPayer?: string;
      } | undefined;
      const linkedExpenseOriginal = data.effect === "reversal"
        ? await this.records.get(data.reversesSourceId!) : undefined;
      const originalBusinessDate = linkedExpenseOriginal?.data.kind === "business_expense"
        ? linkedExpenseOriginal.data.businessDate : undefined;
      const expectedLinkedAmount = data.tripFinancialComponent === "toll"
        ? (linkedData?.tollPayer === "driver" ? linkedData.tollPaise ?? 0 : 0)
        : data.tripFinancialComponent === "parking"
          ? (linkedData?.parkingPayer === "driver" ? linkedData.parkingPaise ?? 0 : 0)
          : data.tripFinancialComponent === "combined"
            ? (linkedData?.tollPayer === "driver" ? linkedData.tollPaise ?? 0 : 0) +
              (linkedData?.parkingPayer === "driver" ? linkedData.parkingPaise ?? 0 : 0)
            : 0;
      const sourceDateMatches = data.effect === "charge"
        ? linkedData?.tripContext?.operationalDate === data.businessDate
        : linkedData?.tripContext?.operationalDate === originalBusinessDate;
      if (linkedData?.kind !== "completed_ride_financials" || linkedData.status !== "submitted" ||
          !Number.isSafeInteger(expectedLinkedAmount) || expectedLinkedAmount <= 0 ||
          !sourceDateMatches || expectedLinkedAmount !== data.amountPaise) {
        throw new Error("business_expense_trip_financial_link_invalid");
      }
      if (data.effect === "charge") {
        throw new Error("business_expense_trip_financial_duplicate");
      }
    }
    if (data.effect === "reversal") {
      const original = await this.records.get(data.reversesSourceId!);
      if (!original || original.data.kind !== "business_expense" ||
          original.data.effect !== "charge" || original.data.sourceKind !== data.sourceKind ||
          original.data.amountPaise !== data.amountPaise ||
          original.data.businessDate > data.businessDate ||
          (original.data.alreadyNettedFromIncome ?? false) !== (data.alreadyNettedFromIncome ?? false) ||
          original.data.paymentStatus !== data.paymentStatus ||
          original.data.tripExpenseTreatment !== data.tripExpenseTreatment ||
          original.data.tripFinancialSourceId !== data.tripFinancialSourceId ||
          original.data.tripFinancialComponent !== data.tripFinancialComponent) {
        throw new Error("business_expense_reversal_link_invalid");
      }
      const existing = await this.listExpenseEntries();
      if (existing.some(entry => entry.data.effect === "reversal" &&
          entry.data.reversesSourceId === data.reversesSourceId)) {
        throw new Error("business_expense_source_already_reversed");
      }
    }
    if (operating) await (this.operatingConfiguration?.assertCurrentForReadOnly?.(operating) ??
      this.operatingConfiguration?.assertCurrent(operating));
    return this.records.create({ id, data, source: input.source, businessDate: data.businessDate,
      operation: input.operation, now: input.now }) as
      Promise<RecordEnvelope<BusinessExpenseEntryV1>>;
  }

  private async projectCorrections<T extends BusinessExpenseRecordV1>(
    records: readonly RecordEnvelope<T>[],
  ): Promise<readonly RecordEnvelope<T>[]> {
    if (!this.historicalCorrections) return records;
    return Object.freeze(await Promise.all(records.map(async record => {
      const corrections = await this.historicalCorrections!.listForTarget(record.id);
      if (!corrections.length) return record;
      const projection = projectHistoricalCorrectionsV1(record.data, corrections);
      if (projection.status !== "valid") throw new Error("business_expense_historical_correction_projection_needs_attention");
      this.domain.validateRecord(projection.data);
      return Object.freeze({ ...record, data: projection.data as T });
    })));
  }

  /** Returns the append-only correction events for audit history presentation. */
  async listCorrectionHistory(targetRecordId: string): Promise<readonly HistoricalCorrectionV1[]> {
    if (!this.historicalCorrections) return Object.freeze([]);
    return Object.freeze(await this.historicalCorrections.listForTarget(targetRecordId));
  }

  /** Returns immutable correction-chain references separately from the original source revision. */
  async listCorrectionReferences(targetRecordId: string): Promise<readonly Readonly<{ sourceId: string; revision: number }>[]> {
    if (!this.historicalCorrections) return Object.freeze([]);
    const corrections = await this.historicalCorrections.listForTarget(targetRecordId);
    return Object.freeze(corrections.map(correction => Object.freeze({
      sourceId: "historical-correction:" + correction.correctionId,
      revision: correction.chainRevision,
    })));
  }

  async listFuelPurchases(): Promise<readonly RecordEnvelope<FuelPurchaseV1>[]> {
    const records = await this.records.list();
    const operatingVehicle = this.operatingConfiguration
      ? await (this.operatingConfiguration.getVehicleForReadOnly
        ? this.operatingConfiguration.getVehicleForReadOnly()
        : this.operatingConfiguration.getForReadOnly
          ? this.operatingConfiguration.getForReadOnly()
          : this.operatingConfiguration.get())
      : undefined;
    const fuel = records.filter(item => item.data.kind === "fuel_purchase" &&
      (!operatingVehicle || item.data.vehicleId === operatingVehicle.vehicleId)) as RecordEnvelope<FuelPurchaseV1>[];
    return await this.projectCorrections(fuel);
  }

  async listExpenseEntries(): Promise<readonly RecordEnvelope<BusinessExpenseEntryV1>[]> {
    const records = await this.records.list();
    const [operatingVehicle, operating] = this.operatingConfiguration
      ? await Promise.all([
          this.operatingConfiguration.getVehicleForReadOnly
            ? this.operatingConfiguration.getVehicleForReadOnly()
            : this.operatingConfiguration.getForReadOnly
              ? this.operatingConfiguration.getForReadOnly()
              : this.operatingConfiguration.get(),
          this.operatingConfiguration.getForReadOnly
            ? this.operatingConfiguration.getForReadOnly().catch(error => {
                // Vehicle expense projections remain useful without a complete
                // Work assignment. Driver-attributed entries stay excluded below
                // until a valid operating Driver–Vehicle pair exists.
                if (error instanceof Error && [
                  "work_driver_not_selected", "operating_driver_missing", "operating_assignment_missing",
                ].includes(error.message)) return undefined;
                throw error;
              })
            : this.operatingConfiguration.get(),
        ])
      : [undefined, undefined];
    const expenses = records.filter(item => item.data.kind === "business_expense" &&
      (!operatingVehicle || (item.data.vehicleId === undefined || item.data.vehicleId === operatingVehicle.vehicleId)) &&
      (operating
        ? item.data.driverId === undefined || item.data.driverId === driverRecordId(operating.driverId)
        : item.data.driverId === undefined)
    ) as RecordEnvelope<BusinessExpenseEntryV1>[];
    return await this.projectCorrections(expenses);
  }

  async listDailyExpenseOutputs(): Promise<readonly DailyBusinessExpenseV1[]> {
    const [fuel, expenses] = await Promise.all([this.listFuelPurchases(), this.listExpenseEntries()]);
    return this.domain.calculateDailyExpenses(fuel.map(item => item.data), expenses.map(item => item.data));
  }

  /** Builds all Fuel screen readbacks from one projected purchase snapshot. */
  async listFuelReadModels(): Promise<FuelReadModelsV1> {
    const [fuel, expenses] = await Promise.all([this.listFuelPurchases(), this.listExpenseEntries()]);
    const purchases = fuel.map(item => item.data);
    const intervals = this.domain.calculateFuelIntervals(purchases);
    return Object.freeze({
      fuelPurchases: fuel,
      fuelCostRates: this.domain.calculateFuelCostRateHistory(purchases, intervals),
      dailyExpenseOutputs: this.domain.calculateDailyExpenses(purchases, expenses.map(item => item.data)),
    });
  }

  async listFuelIntervalOutputs(): Promise<readonly FuelIntervalV1[]> {
    const fuel = await this.listFuelPurchases();
    return this.domain.calculateFuelIntervals(fuel.map(item => item.data));
  }

  /** Historical rates are rebuilt from completed intervals; each rate starts the day after completion. */
  async listFuelCostRateHistory(): Promise<readonly FuelCostRateHistoryEntryV1[]> {
    const fuel = await this.listFuelPurchases();
    const purchases = fuel.map(item => item.data);
    const intervals = this.domain.calculateFuelIntervals(purchases);
    return this.domain.calculateFuelCostRateHistory(purchases, intervals);
  }

  async correctSource(input: Readonly<{
    correctionId: string;
    targetRecordId: string;
    fieldPath: string;
    afterValue: import("../../domain/src/historical-correction").CorrectionJsonValue;
    reason: string;
    businessEffectiveDate?: string;
    expectedTargetRevision?: number;
    expectedChainRevision?: number;
  }>) {
    if (!this.historicalCorrections?.submit) throw new Error("business_expense_historical_correction_unavailable");
    const target = await this.records.get(input.targetRecordId);
    if (!target) throw new Error("historical_correction_target_unavailable");
    const targetData = target.data as BusinessExpenseRecordV1;
    const vehicle = await this.operatingConfiguration?.getVehicleForReadOnly?.();
    if (vehicle && targetData.vehicleId !== vehicle.vehicleId) {
      throw new Error("business_expense_operating_context_mismatch");
    }
    const operating = targetData.kind === "business_expense" && targetData.driverId !== undefined
      ? await (this.operatingConfiguration?.getForReadOnly?.() ?? this.operatingConfiguration?.get())
      : undefined;
    if (operating && targetData.kind === "business_expense" &&
        targetData.driverId !== driverRecordId(operating.driverId)) {
      throw new Error("business_expense_operating_context_mismatch");
    }
    const corrections = await this.historicalCorrections.listForTarget(input.targetRecordId);
    if (vehicle && this.operatingConfiguration?.assertVehicleCurrentForReadOnly) {
      await this.operatingConfiguration.assertVehicleCurrentForReadOnly(vehicle);
    }
    if (operating) {
      if (this.operatingConfiguration?.assertCurrentForReadOnly) {
        await this.operatingConfiguration.assertCurrentForReadOnly(operating);
      } else {
        await this.operatingConfiguration?.assertCurrent(operating);
      }
    }
    return this.historicalCorrections.submit({
      correctionId: input.correctionId,
      targetRecordId: input.targetRecordId,
      expectedTargetRevision: input.expectedTargetRevision ?? target.revision,
      expectedChainRevision: input.expectedChainRevision ?? corrections.length,
      fieldPath: input.fieldPath,
      afterValue: input.afterValue,
      reason: input.reason,
      ...(input.businessEffectiveDate ? { businessEffectiveDate: input.businessEffectiveDate } : {}),
    });
  }

  async listAll(): Promise<readonly RecordEnvelope<BusinessExpenseRecordV1>[]> {
    return Object.freeze(await this.records.list());
  }
}
