import type { VehicleService } from "./vehicle-service";
import type { RecordRepository } from "../../core/src/repositories";
import type { MaintenanceService } from "./maintenance-service";
import type { BusinessExpensesService } from "./business-expenses-service";
import type { BusinessStartDateCostAllocationService } from "./business-start-date-cost-allocation-service";
import type { TripFinancialService } from "./trip-financial-service";
import type { OperatingConfigurationServiceV1 } from "./operating-configuration-service";
import { AuthoritativeRecordSnapshotBoundaryV1 } from "./authoritative-record-snapshot-boundary";
import type { FullCostBreakevenSourceActivityV1, FullCostBreakevenSourceProjectionV1 } from "./full-cost-breakeven-source-projection";
export type { FullCostBreakevenSourceActivityV1, FullCostBreakevenSourceProjectionV1 } from "./full-cost-breakeven-source-projection";
import { buildFullCostWorkDistanceProjectionV1 } from "./full-cost-breakeven-work-distance";
import { applyFullCostFuelProjectionV1 } from "./full-cost-breakeven-fuel-projection";
import {
  listProjectedHistoricalTripBackfillsV1,
  projectHistoricalTripBackfillCostsV1,
  type HistoricalTripBackfillCostReaderV1,
  type HistoricalTripBackfillCostCorrectionReaderV1,
} from "./full-cost-breakeven-historical-backfills";
import {
  calculateFullCostBreakevenV1,
  type BreakevenDailyCostV1,
  type BreakevenCompletenessV1,
  type BreakevenPeriodResultV1,
} from "../../domain/src/full-cost-breakeven";
/** Read-only projection over owning services; canonical daily allocations remain owned by the allocation service. */
export class FullCostBreakevenService {
  private readonly snapshotBoundary?: AuthoritativeRecordSnapshotBoundaryV1;
  constructor(
    private readonly vehicles: Pick<VehicleService, "list">,
    private readonly maintenance: Pick<MaintenanceService, "listVehicleRecords">,
    private readonly expenses: Pick<BusinessExpensesService, "listExpenseEntries" | "listDailyExpenseOutputs" | "listFuelPurchases" | "listFuelCostRateHistory"> & Partial<Pick<BusinessExpensesService, "listCorrectionReferences">>,
    private readonly allocation: Pick<BusinessStartDateCostAllocationService, "getReport">,
    private readonly tripFinancials: Pick<TripFinancialService, "submittedTripFinancialRecords">,
    /** Shared authoritative records repository used to verify Work daily shift projections. */
    private readonly recordRepository?: Pick<RecordRepository, "list">,
    private readonly operatingConfiguration?: Pick<OperatingConfigurationServiceV1, "getForReadOnly" | "getVehicleForReadOnly"> &
      Partial<Pick<OperatingConfigurationServiceV1, "assertCurrentForReadOnly" | "assertVehicleCurrentForReadOnly">>,
    private readonly historicalTripBackfills?: HistoricalTripBackfillCostReaderV1,
    private readonly historicalTripBackfillCorrections?: HistoricalTripBackfillCostCorrectionReaderV1,
  ) {
    this.snapshotBoundary = recordRepository
      ? new AuthoritativeRecordSnapshotBoundaryV1(recordRepository)
      : undefined;
  }
  async getSourceProjection(from: string, to: string): Promise<FullCostBreakevenSourceProjectionV1> {
    // Fence direct Full-Cost reads against mixed-revision projections.
    let repositorySnapshotBefore: Awaited<ReturnType<AuthoritativeRecordSnapshotBoundaryV1["capture"]>> | undefined;
    let snapshotCaptureFailure: string | undefined;
    try {
      repositorySnapshotBefore = await this.snapshotBoundary?.capture();
    } catch (error) {
      // The fence and the Work record read share one repository dependency. If
      // its initial snapshot cannot be captured, retain other costs but withhold
      // Work-derived distance instead of aborting independent components.
      snapshotCaptureFailure = error instanceof Error ? error.message : String(error);
    }
    const operating = await this.operatingConfiguration?.getForReadOnly().catch(error => {
      if (error instanceof Error && error.message === "work_driver_not_selected") return undefined;
      throw error;
    });
    const operatingVehicle = operating
      ? { schemaVersion: 1 as const, vehicleId: operating.vehicleId, vehicleRevision: operating.vehicleRevision }
      : await this.operatingConfiguration?.getVehicleForReadOnly();
    const [vehiclesRead, expensesRead, dailyExpensesRead, allocationRead, tripFinancialsRead, authoritativeRecordsRead, fuelPurchasesRead, fuelRatesRead] =
      await Promise.allSettled([
        Promise.resolve().then(() => this.vehicles.list()),
        Promise.resolve().then(() => this.expenses.listExpenseEntries()),
        Promise.resolve().then(() => this.expenses.listDailyExpenseOutputs()),
        Promise.resolve().then(() => this.allocation.getReport()),
        Promise.resolve().then(() => this.tripFinancials.submittedTripFinancialRecords()),
        Promise.resolve().then(() => this.recordRepository ? this.recordRepository.list<unknown>() : undefined),
        Promise.resolve().then(() => this.expenses.listFuelPurchases()),
        Promise.resolve().then(() => this.expenses.listFuelCostRateHistory()),
      ] as const);
    const readFailure = (reason: unknown) => reason instanceof Error ? reason.message : String(reason);
    // Vehicle identity and the fixed-cost allocation snapshot are shared prerequisites;
    // never turn either failed read into an apparently valid zero-cost projection.
    if (vehiclesRead.status === "rejected") throw new Error("full_cost_vehicle_identity_read_unavailable: " + readFailure(vehiclesRead.reason));
    if (allocationRead.status === "rejected") throw new Error("full_cost_business_start_date_allocation_read_unavailable: " + readFailure(allocationRead.reason));
    const vehicles = vehiclesRead.value;
    const allocationReport = allocationRead.value;
    const expenses = expensesRead.status === "fulfilled" ? expensesRead.value : [];
    const dailyExpenseOutputs = dailyExpensesRead.status === "fulfilled" ? dailyExpensesRead.value : [];
    const tripFinancialRecords = tripFinancialsRead.status === "fulfilled" ? tripFinancialsRead.value : [];
    const authoritativeRecords = !snapshotCaptureFailure && authoritativeRecordsRead.status === "fulfilled"
      ? authoritativeRecordsRead.value : undefined;
    const expenseReadFailure = expensesRead.status === "rejected" || dailyExpensesRead.status === "rejected"
      ? [expensesRead, dailyExpensesRead].filter(read => read.status === "rejected").map(read => readFailure(read.reason)).join("; ")
      : undefined;
    const tripReadFailure = tripFinancialsRead.status === "rejected" ? readFailure(tripFinancialsRead.reason) : undefined;
    const authoritativeReadFailure = snapshotCaptureFailure ??
      (authoritativeRecordsRead.status === "rejected" ? readFailure(authoritativeRecordsRead.reason) : undefined);
    // Each fuel source retains its own failure reason while fuel remains isolated from other components.
    const fuelPurchases = fuelPurchasesRead.status === "fulfilled" ? fuelPurchasesRead.value : [];
    const fuelRates = fuelRatesRead.status === "fulfilled" ? fuelRatesRead.value : [];
    const fuelReadFailures = [
      ...(fuelPurchasesRead.status === "rejected" ? [{ source: "Fuel purchase", reason: fuelPurchasesRead.reason }] : []),
      ...(fuelRatesRead.status === "rejected" ? [{ source: "Fuel rate-history", reason: fuelRatesRead.reason }] : []),
    ];
    let projectedHistoricalBackfills: Awaited<ReturnType<typeof listProjectedHistoricalTripBackfillsV1>> = [];
    let historicalBackfillReadFailure: string | undefined;
    try {
      projectedHistoricalBackfills = await listProjectedHistoricalTripBackfillsV1(
        this.historicalTripBackfills, this.historicalTripBackfillCorrections,
      );
    } catch (error) {
      historicalBackfillReadFailure = readFailure(error);
    }
    const correctionRefsBySourceId = new Map<string, readonly Readonly<{ sourceId: string; revision: number }>[]>();
    const correctionReadFailures = new Map<string, string>();
    if (this.expenses.listCorrectionReferences) {
      const correctionTargets = [...new Set([
        ...expenses.map(record => record.id),
        ...fuelPurchases.map(record => record.id),
      ])];
      const correctionEntries = await Promise.allSettled(correctionTargets.map(async sourceId => [
        sourceId, await this.expenses.listCorrectionReferences!(sourceId),
      ] as const));
      correctionEntries.forEach((entry, index) => {
        const sourceId = correctionTargets[index];
        if (entry.status === "fulfilled") correctionRefsBySourceId.set(sourceId, entry.value[1]);
        else correctionReadFailures.set(sourceId, readFailure(entry.reason));
      });
    }
    const operatingVehicles = operatingVehicle
      ? vehicles.filter(vehicle => vehicle.id === operatingVehicle.vehicleId &&
          vehicle.data?.lifecycleState === "active" && vehicle.revision === operatingVehicle.vehicleRevision)
      : vehicles;
    if (operating && operatingVehicles.length !== 1) throw new Error("operating_configuration_stale");
    if (!operating && operatingVehicles.length !== 1) {
      throw new Error("breakeven_single_vehicle_scope_requires_exactly_one_vehicle");
    }
    const configuredDriverId = operating?.driverId;
    const completeness: BreakevenCompletenessV1[] = [
      { source: "finance-and-compliance-allocation", status: "complete" },
      { source: "business-expenses", status: expenseReadFailure || [...correctionReadFailures.keys()].some(id => expenses.some(record => record.id === id)) ? "unavailable" : "complete",
        ...((expenseReadFailure || [...correctionReadFailures.keys()].some(id => expenses.some(record => record.id === id))) ? {
          detail: [
            ...(expenseReadFailure ? ["Business expense source read failed: " + expenseReadFailure] : []),
            ...[...correctionReadFailures].filter(([id]) => expenses.some(record => record.id === id))
              .map(([id, reason]) => "Business expense correction-reference read failed for " + id + ": " + reason),
          ].join("; "),
        } : {}) },
      { source: "trip-financials", status: tripReadFailure ? "unavailable" : "complete",
        ...(tripReadFailure ? { detail: "Trip financial source read failed: " + tripReadFailure } : {}) },
      { source: "historical-trip-backfills", status: historicalBackfillReadFailure ? "unavailable" : "complete",
        ...(historicalBackfillReadFailure ? { detail: "Historical trip backfill source read failed: " + historicalBackfillReadFailure } : {}) },
      { source: "fuel-rate-history",
        status: fuelReadFailures.length > 0 || [...correctionReadFailures.keys()].some(id => fuelPurchases.some(record => record.id === id)) ? "unavailable" : "complete",
        ...((fuelReadFailures.length > 0 || [...correctionReadFailures.keys()].some(id => fuelPurchases.some(record => record.id === id))) ? {
          detail: [
            ...fuelReadFailures.map(read => read.source + " read failed: " + readFailure(read.reason)),
            ...[...correctionReadFailures].filter(([id]) => fuelPurchases.some(record => record.id === id))
              .map(([id, reason]) => "Fuel correction-reference read failed for " + id + ": " + reason),
          ].join("; "),
        } : {}) },
      { source: "maintenance-accruals", status: "complete" },
    ];
    const vehicleId = operatingVehicles[0].id;
    const {
      activityByDate, distanceByDate, activeDaySourceIssues,
    } = buildFullCostWorkDistanceProjectionV1({
      dailyDistanceRecords: authoritativeRecords?.filter(record =>
        record.id.startsWith("work:daily-business-km:")) ?? [],
      tripFinancialRecords, vehicleId, from, to,
    });
    const distanceStatus: BreakevenCompletenessV1 = !authoritativeRecords
      ? { source: "active-driving-day-distance", status: "unavailable", detail: authoritativeReadFailure
          ? "The shared Work record repository read failed: " + authoritativeReadFailure
          : "The shared Work record repository was not supplied to verify finalized daily-distance provenance." }
      : activeDaySourceIssues.length
        ? { source: "active-driving-day-distance", status: "incomplete", detail: activeDaySourceIssues.length +
            " Work/Trip source record(s) need review. Active-day classification uses immutable trip context; unconfirmed distance is withheld." }
        : distanceByDate.size > 0
          ? { source: "active-driving-day-distance", status: "complete" }
          : { source: "active-driving-day-distance", status: "unavailable", detail: "No confirmed Work daily-distance records exist in the selected period." };
    completeness.push(distanceStatus);
    if (tripReadFailure) {
      completeness.push({ source: "active-driving-day-classification", status: "unavailable",
        detail: "Active-working-day classification could not read submitted trip financial records: " + tripReadFailure });
    } else {
      completeness.push({ source: "active-driving-day-classification", status: "complete" });
    }
    const accruedOperationalDates = new Set<string>();
    const maintenanceReads = await Promise.allSettled(
      operatingVehicles.map(vehicle => this.maintenance.listVehicleRecords(vehicle.id)),
    );
    for (const [vehicleIndex, maintenanceRead] of maintenanceReads.entries()) {
      const vehicle = operatingVehicles[vehicleIndex];
      applyFullCostFuelProjectionV1({
        vehicleId: vehicle.id, fuelPurchases, fuelRates, distanceByDate, activityByDate,
        correctionRefsBySourceId, completeness,
      });
      if (maintenanceRead.status === "rejected") {
        const maintenanceIndex = completeness.findIndex(item => item.source === "maintenance-accruals");
        completeness[maintenanceIndex] = {
          source: "maintenance-accruals", status: "unavailable",
          detail: "Maintenance source read failed: " +
            (maintenanceRead.reason instanceof Error ? maintenanceRead.reason.message : String(maintenanceRead.reason)),
        };
        continue;
      }
      const records = maintenanceRead.value;
      for (const accrual of records.accruals) {
        const date = accrual.data.operationalDate;
        if (date < from || date > to) continue;
        const distance = distanceByDate.get(date);
        const bucket = activityByDate.get(date) ?? {
          businessKm: 0, fuelCostPaise: 0, maintenanceCostPaise: 0, activeDrivingDay: false,
          refs: [], fuelRefs: [], maintenanceRefs: [],
        };
        const personalKm = distance?.entries.reduce((sum, entry) => sum + (entry.personalKm ?? 0), 0) ?? 0;
        const effectiveRate = records.rateHistory.filter(item => item.effectiveFrom <= date).slice(-1)[0];
        const expectedAmount = distance && distance.complete
          ? distance.businessKm * accrual.data.ratePaisePerKm : -1;
        const sourceMatches = !!distance && distance.complete &&
          accrual.data.dailyBusinessKmRecordId === distance.record.id &&
          accrual.data.dailyBusinessKmRevision === distance.record.revision &&
          accrual.data.businessKm === distance.businessKm;
        const rateMatches = !!effectiveRate &&
          accrual.data.rateEffectiveFrom === effectiveRate.effectiveFrom &&
          accrual.data.ratePaisePerKm === effectiveRate.ratePaisePerKm;
        const amountMatches = Number.isSafeInteger(expectedAmount) &&
          accrual.data.amountPaise === expectedAmount &&
          (accrual.data.personalKm ?? 0) === personalKm &&
          (accrual.data.personalAmountPaise ?? 0) === personalKm * accrual.data.ratePaisePerKm;
        if (!sourceMatches || !rateMatches || !amountMatches) {
          completeness.push({ source: "maintenance-accruals", status: "incomplete",
            detail: "Maintenance accrual " + accrual.id +
              " does not reconcile to the finalized Work distance and effective operational-date rate." });
          continue;
        }
        accruedOperationalDates.add(date);
        bucket.maintenanceCostPaise += accrual.data.amountPaise;
        const accrualRef = { sourceId: accrual.id, revision: accrual.revision };
        bucket.refs.push(accrualRef);
        bucket.maintenanceRefs.push(accrualRef);
        if (records.rateHistoryRecord) {
          const rateRef = { sourceId: records.rateHistoryRecord.id, revision: records.rateHistoryRecord.revision };
          bucket.refs.push(rateRef);
          bucket.maintenanceRefs.push(rateRef);
        } else {
          const vehicleRef = { sourceId: vehicle.id, revision: vehicle.revision };
          bucket.refs.push(vehicleRef);
          bucket.maintenanceRefs.push(vehicleRef);
        }
        const distanceRef = { sourceId: distance!.record.id, revision: distance!.record.revision };
        bucket.maintenanceRefs.push(distanceRef);
        if (![bucket.businessKm, bucket.fuelCostPaise, bucket.maintenanceCostPaise].every(Number.isSafeInteger)) {
          throw new Error("breakeven_activity_total_overflow");
        }
        activityByDate.set(date, bucket);
      }
    }
    for (const [date, distance] of distanceByDate) {
      if (distance.complete && distance.businessKm > 0 && !accruedOperationalDates.has(date)) {
        completeness.push({ source: "maintenance-accruals", status: "incomplete",
          detail: "Confirmed business distance on " + date + " has no matching immutable Maintenance accrual." });
      }
    }
    if (![...accruedOperationalDates].some(date => date >= from && date <= to) &&
        ![...distanceByDate.values()].some(distance => distance.complete && distance.businessKm > 0) &&
        ![...activityByDate.values()].some(activity => activity.activeDrivingDay) &&
        !(distanceStatus.status === "complete" && distanceByDate.size > 0)) {
      const maintenanceIndex = completeness.findIndex(item => item.source === "maintenance-accruals");
      completeness[maintenanceIndex] = { source: "maintenance-accruals", status: "unavailable",
        detail: "No committed daily business-kilometre maintenance accruals exist and there is no complete Work distance evidence for the selected period." };
    }
    const dailyActivity: FullCostBreakevenSourceActivityV1[] = [...activityByDate].map(([date, value]) => ({
      date, businessKm: value.businessKm, activeDrivingDay: value.activeDrivingDay,
      fuelCostPaise: value.fuelCostPaise, maintenanceCostPaise: value.maintenanceCostPaise,
      distanceSourceId: value.refs.map(ref => ref.sourceId).sort().join("|"),
      distanceSourceRevision: Math.max(1, ...value.refs.map(ref => ref.revision)),
      sourceRefs: value.refs,
      fuelSourceRefs: value.fuelRefs,
      maintenanceSourceRefs: value.maintenanceRefs,
    }));
    const datedCosts: BreakevenDailyCostV1[] = [];
    const expenseById = new Map(expenses.map(record => [record.id, record]));
    const tripFinancialById = new Map(tripFinancialRecords.map(record => [record.id, record]));
    const shadowedTripDuplicateExpenseIds = new Set<string>();
    const withheldTripLinkedExpenseIds = new Set<string>();
    const withheldLegacyTollParkingExpenseIds = new Set<string>();
    for (const expense of expenses) {
      if (expense.data.sourceKind === "miscellaneous" &&
          /\b(tolls?|parking)\b/i.test(expense.data.category ?? "") &&
          !expense.data.tripExpenseTreatment) {
        withheldLegacyTollParkingExpenseIds.add(expense.id);
        completeness.push({
          source: "business-expenses", status: "review-required",
          detail: "Legacy toll/parking expense " + expense.id +
            " has no explicit standalone or trip-closeout treatment and was withheld.",
        });
      }
    }
    for (const expense of expenses) {
      const linkedTripId = expense.data.tripFinancialSourceId;
      if (!linkedTripId) continue;
      const linkedTrip = tripFinancialById.get(linkedTripId);
      const tripData = linkedTrip?.data;
      const expectedLinkedAmount = tripData?.kind === "completed_ride_financials"
        ? expense.data.tripFinancialComponent === "toll"
          ? (tripData.tollPayer === "driver" ? tripData.tollPaise ?? 0 : 0)
          : expense.data.tripFinancialComponent === "parking"
            ? (tripData.parkingPayer === "driver" ? tripData.parkingPaise ?? 0 : 0)
            : expense.data.tripFinancialComponent === "combined"
              ? (tripData.tollPayer === "driver" ? tripData.tollPaise ?? 0 : 0) +
                (tripData.parkingPayer === "driver" ? tripData.parkingPaise ?? 0 : 0)
              : 0
        : 0;
      const original = expense.data.effect === "reversal"
        ? expenseById.get(expense.data.reversesSourceId ?? "") : undefined;
      const linkedDate = tripData?.kind === "completed_ride_financials"
        ? tripData.tripContext?.operationalDate : undefined;
      const originalMatches = expense.data.effect === "charge" ||
        (original?.data.kind === "business_expense" && original.data.effect === "charge" &&
          original.data.tripExpenseTreatment === "already-in-trip-closeout" &&
          original.data.tripFinancialSourceId === linkedTripId &&
          original.data.tripFinancialComponent === expense.data.tripFinancialComponent &&
          original.data.amountPaise === expense.data.amountPaise &&
          original.data.businessDate === linkedDate);
      const validLink = expense.data.sourceKind === "miscellaneous" &&
        expense.data.tripExpenseTreatment === "already-in-trip-closeout" &&
        tripData?.kind === "completed_ride_financials" && tripData.status === "submitted" &&
        Number.isSafeInteger(expectedLinkedAmount) && expectedLinkedAmount > 0 &&
        expense.data.amountPaise === expectedLinkedAmount && originalMatches &&
        (expense.data.effect === "reversal" || expense.data.businessDate === linkedDate);
      if (validLink) shadowedTripDuplicateExpenseIds.add(expense.id);
      else {
        withheldTripLinkedExpenseIds.add(expense.id);
        completeness.push({
        source: "business-expenses", status: "review-required",
        detail: "Miscellaneous expense " + expense.id +
          " has an invalid trip-financial duplicate link and was withheld.",
        });
      }
    }
    const expenseKinds = [
      { field: "platformFeesPaise", sourceKind: "platform_fee", kind: "platform-fee" },
      { field: "trafficChallansPaise", sourceKind: "traffic_challan", kind: "traffic-challan" },
      { field: "miscellaneousPaise", sourceKind: "miscellaneous", kind: "miscellaneous" },
    ] as const;
    for (const daily of dailyExpenseOutputs) {
      for (const category of expenseKinds) {
        let amountPaise = daily[category.field];
        const refs = daily.sourceIds.flatMap((sourceId, index) => {
          const source = expenseById.get(sourceId);
          const assignedToOperatingPair = source && (source.data.vehicleId === undefined ||
            source.data.vehicleId === vehicleId) && (source.data.driverId === undefined ||
            !operating || source.data.driverId === configuredDriverId);
          return source?.data.sourceKind === category.sourceKind && assignedToOperatingPair &&
            !shadowedTripDuplicateExpenseIds.has(sourceId) &&
            !withheldTripLinkedExpenseIds.has(sourceId) &&
            !withheldLegacyTollParkingExpenseIds.has(sourceId)
            ? [
                { sourceId, revision: daily.sourceRevisions[index] ?? source.revision },
                ...(correctionRefsBySourceId.get(sourceId) ?? []),
              ]
            : [];
        });
        if (category.sourceKind === "miscellaneous") {
          amountPaise = refs.reduce((sum, ref) => {
            const source = expenseById.get(ref.sourceId)!;
            const sign = source.data.effect === "reversal" ? -1 : 1;
            return sum + sign * source.data.amountPaise;
          }, 0);
        }
        if (!Number.isSafeInteger(amountPaise)) throw new Error("breakeven_expense_amount_invalid");
        if (amountPaise !== 0 && !refs.length) {
          completeness.push({ source: "business-expenses", status: "incomplete",
            detail: "Daily expense output has no matching source records for " + daily.businessDate + " (" + category.sourceKind + ")." });
          continue;
        }
        if (amountPaise !== 0 || refs.length) datedCosts.push({
          date: daily.businessDate, amountPaise, kind: category.kind,
          sourceId: refs.map(ref => ref.sourceId).sort().join("|") || "expense-output:" + daily.businessDate,
          sourceRevision: Math.max(1, ...refs.map(ref => ref.revision)),
          sourceRefs: refs,
        });
      }
    }
    for (const record of tripFinancialRecords) {
      if (record.data.kind !== "completed_ride_financials") continue;
      const context = record.data.tripContext;
      const driverExpenses = (record.data.tollPayer === "driver" ? record.data.tollPaise ?? 0 : 0) +
        (record.data.parkingPayer === "driver" ? record.data.parkingPaise ?? 0 : 0);
      if (!context) {
        if (driverExpenses > 0) completeness.push({ source: "trip-financials", status: "incomplete",
          detail: "Driver-paid parking/toll has no recoverable immutable trip context: " + record.id });
        continue;
      }
      if (context.vehicleId !== vehicleId) continue;
      if (driverExpenses > 0) datedCosts.push({
        date: context.operationalDate, amountPaise: driverExpenses, kind: "miscellaneous",
        sourceId: record.id, sourceRevision: record.revision,
        sourceRefs: [
          { sourceId: record.id, revision: record.revision },
          ...(record.correctionRefs ?? []).map(ref => ({ sourceId: ref.sourceId, revision: ref.revision })),
        ],
      });
    }
    datedCosts.push(...projectHistoricalTripBackfillCostsV1(
      projectedHistoricalBackfills, vehicleId, from, to,
    ));
    for (const source of allocationReport.result.sources) {
      if (source.disposition === "overlap_review_required" &&
          (source.eligibleFrom === undefined || source.eligibleFrom <= to) &&
          (source.eligibleTo === undefined || source.eligibleTo >= from)) {
        completeness[0] = { source: "finance-and-compliance-allocation", status: "review-required",
          detail: "Compliance overlap requires review: " + source.sourceId };
      }
      for (const row of source.daily) {
        datedCosts.push({
          date: row.date, amountPaise: row.amountPaise,
          kind: row.sourceKind === "compliance" ? "compliance" : "emi",
          sourceId: row.sourceId, sourceRevision: row.sourceVersion,
          ...(row.scheduleVersion !== undefined ? { scheduleVersion: row.scheduleVersion } : {}),
        });
      }
    }
    if (operating) await this.operatingConfiguration?.assertCurrentForReadOnly?.(operating);
    else if (operatingVehicle) await this.operatingConfiguration?.assertVehicleCurrentForReadOnly?.(operatingVehicle);
    if (repositorySnapshotBefore !== undefined) {
      await this.snapshotBoundary?.assertUnchanged(
        repositorySnapshotBefore, "full_cost_breakeven_source_snapshot_changed_during_calculation",
      );
    }
    return Object.freeze({
      businessStartDate: allocationReport.businessStartDate,
      businessSettingsSourceId: allocationReport.businessSettingsSourceId,
      businessSettingsRevision: allocationReport.businessSettingsRevision,
      vehicleIdentity: Object.freeze({
        vehicleId: operatingVehicles[0].id,
        vehicleRevision: operatingVehicles[0].revision,
      }),
      dailyActivity: Object.freeze(dailyActivity),
      datedCosts: Object.freeze(datedCosts),
      completeness: Object.freeze(completeness),
    });
  }
  async calculate(from: string, to: string): Promise<BreakevenPeriodResultV1> {
    const projection = await this.getSourceProjection(from, to);
    return calculateFullCostBreakevenV1({
      from, to, dailyActivity: projection.dailyActivity,
      datedCosts: projection.datedCosts, completeness: projection.completeness,
      businessStartDate: projection.businessStartDate,
      ...(projection.businessStartDate && projection.businessSettingsSourceId && projection.businessSettingsRevision
        ? { businessStartDateSourceRef: {
            sourceId: projection.businessSettingsSourceId, revision: projection.businessSettingsRevision,
          } } : {}),
      vehicleIdentity: projection.vehicleIdentity,
    });
  }
}