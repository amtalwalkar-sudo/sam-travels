import type { VehicleService } from "./vehicle-service";
import type { MaintenanceService } from "./maintenance-service";
import type { BreakevenCompletenessV1 } from "../../domain/src/full-cost-breakeven";
import type { FullCostWorkDistanceProjectionV1 } from "./full-cost-breakeven-work-distance";

type VehicleRecordV1 = Awaited<ReturnType<VehicleService["list"]>>[number];

/** Reconciles Maintenance independently against confirmed Work distance and effective operational-date rates. */
export async function applyFullCostMaintenanceProjectionV1(input: {
  maintenance: Pick<MaintenanceService, "listVehicleRecords">;
  operatingVehicles: readonly VehicleRecordV1[];
  from: string;
  to: string;
  distanceStatus: BreakevenCompletenessV1;
  distanceByDate: FullCostWorkDistanceProjectionV1["distanceByDate"];
  activityByDate: FullCostWorkDistanceProjectionV1["activityByDate"];
  completeness: BreakevenCompletenessV1[];
}): Promise<void> {
  const accruedOperationalDates = new Set<string>();
  const maintenanceReads = await Promise.allSettled(
    input.operatingVehicles.map(vehicle => Promise.resolve().then(() =>
      input.maintenance.listVehicleRecords(vehicle.id))),
  );
  for (const [vehicleIndex, maintenanceRead] of maintenanceReads.entries()) {
    const vehicle = input.operatingVehicles[vehicleIndex];
    if (maintenanceRead.status === "rejected") {
      const maintenanceIndex = input.completeness.findIndex(item => item.source === "maintenance-accruals");
      input.completeness[maintenanceIndex] = {
        source: "maintenance-accruals", status: "unavailable",
        detail: "Maintenance source read failed: " +
          (maintenanceRead.reason instanceof Error ? maintenanceRead.reason.message : String(maintenanceRead.reason)),
      };
      continue;
    }
    const records = maintenanceRead.value;
    for (const accrual of records.accruals) {
      const date = accrual.data.operationalDate;
      if (date < input.from || date > input.to) continue;
      const distance = input.distanceByDate.get(date);
      const bucket = input.activityByDate.get(date) ?? {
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
        input.completeness.push({ source: "maintenance-accruals", status: "incomplete",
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
      input.activityByDate.set(date, bucket);
    }
  }
  for (const [date, distance] of input.distanceByDate) {
    if (distance.complete && distance.businessKm > 0 && !accruedOperationalDates.has(date)) {
      input.completeness.push({ source: "maintenance-accruals", status: "incomplete",
        detail: "Confirmed business distance on " + date + " has no matching immutable Maintenance accrual." });
    }
  }
  if (![...accruedOperationalDates].some(date => date >= input.from && date <= input.to) &&
      ![...input.distanceByDate.values()].some(distance => distance.complete && distance.businessKm > 0) &&
      ![...input.activityByDate.values()].some(activity => activity.activeDrivingDay) &&
      !(input.distanceStatus.status === "complete" && input.distanceByDate.size > 0)) {
    const maintenanceIndex = input.completeness.findIndex(item => item.source === "maintenance-accruals");
    input.completeness[maintenanceIndex] = { source: "maintenance-accruals", status: "unavailable",
      detail: "No committed daily business-kilometre maintenance accruals exist and there is no complete Work distance evidence for the selected period." };
  }
}
