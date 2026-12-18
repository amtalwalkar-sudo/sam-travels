import type { BusinessExpensesService } from "./business-expenses-service";
import type { BreakevenCompletenessV1 } from "../../domain/src/full-cost-breakeven";
import type { FullCostWorkDistanceProjectionV1 } from "./full-cost-breakeven-work-distance";
import { ratioAmount } from "./full-cost-breakeven-source-projection";
import { projectFuelHistoricalDailyAllocationsV1 } from "./full-cost-breakeven-fuel-historical-allocation";

type FuelPurchaseV1 = Awaited<ReturnType<BusinessExpensesService["listFuelPurchases"]>>[number];
type FuelRateV1 = Awaited<ReturnType<BusinessExpensesService["listFuelCostRateHistory"]>>[number];
type FuelIntervalV1 = Awaited<ReturnType<BusinessExpensesService["listFuelIntervalOutputs"]>>[number];

/** Applies Fuel independently from Maintenance while retaining exact source and distance provenance. */
export function applyFullCostFuelProjectionV1(input: {
  vehicleId: string;
  fuelPurchases: readonly FuelPurchaseV1[];
  fuelRates: readonly FuelRateV1[];
  fuelIntervals: readonly FuelIntervalV1[];
  distanceByDate: FullCostWorkDistanceProjectionV1["distanceByDate"];
  activityByDate: FullCostWorkDistanceProjectionV1["activityByDate"];
  correctionRefsBySourceId: ReadonlyMap<string, readonly Readonly<{ sourceId: string; revision: number }>[]>;
  completeness: BreakevenCompletenessV1[];
}): void {
  try {
  const vehiclePurchases = input.fuelPurchases.filter(item => item.data.vehicleId === input.vehicleId);
  const vehiclePurchaseIds = new Set(vehiclePurchases.map(item => item.id));
  const historical = projectFuelHistoricalDailyAllocationsV1({
    purchases: vehiclePurchases.map(item => ({ id: item.id, revision: item.revision, data: item.data })),
    intervals: input.fuelIntervals.filter(item => vehiclePurchaseIds.has(item.startCheckpointId)),
    dailyDistances: [...input.distanceByDate].map(([date, distance]) => ({
      date, complete: distance.complete, businessKm: distance.businessKm, entries: distance.entries,
    })),
  });
  const rates = input.fuelRates.filter(rate => rate.sourcePurchaseIds.some(id => {
    const purchase = input.fuelPurchases.find(item => item.id === id);
    return purchase?.data.kind === "fuel_purchase" && purchase.data.vehicleId === input.vehicleId;
  }));
  for (const [date, distance] of input.distanceByDate) {
    if (!distance.complete || distance.businessKm === 0) continue;
    const bucket = input.activityByDate.get(date)!;
    const matured = historical.get(date);
    if (matured) {
      if (!matured.complete) {
        const fuelIndex = input.completeness.findIndex(item => item.source === "fuel-rate-history");
        if (fuelIndex >= 0) input.completeness[fuelIndex] = { source: "fuel-rate-history", status: "incomplete",
          detail: "Historical Fuel allocation is withheld for " + date + ": " + matured.reason };
        continue;
      }
      bucket.fuelCostPaise += matured.fuelCostPaise;
      const distanceRef = { sourceId: distance.record.id, revision: distance.record.revision };
      bucket.refs.push(distanceRef); bucket.fuelRefs.push(distanceRef);
      matured.sourcePurchaseIds.forEach((sourceId, index) => {
        const ref = { sourceId, revision: matured.sourcePurchaseRevisions[index] ?? 1 };
        bucket.refs.push(ref); bucket.fuelRefs.push(ref);
        for (const correctionRef of input.correctionRefsBySourceId.get(sourceId) ?? []) {
          bucket.refs.push(correctionRef); bucket.fuelRefs.push(correctionRef);
        }
      });
      matured.shiftEventIds.forEach(sourceId => {
        const ref = { sourceId, revision: distance.record.revision };
        bucket.refs.push(ref); bucket.fuelRefs.push(ref);
      });
      continue;
    }
    const rate = rates.filter(item => item.effectiveFrom <= date).slice(-1)[0];
    if (!rate) {
      const fuelIndex = input.completeness.findIndex(item => item.source === "fuel-rate-history");
      if (fuelIndex >= 0 && input.completeness[fuelIndex].status === "complete") {
        input.completeness[fuelIndex] = { source: "fuel-rate-history", status: "incomplete",
          detail: "No effective fuel cost rate for " + input.vehicleId + " on " + date };
      }
      continue;
    }
    bucket.fuelCostPaise += ratioAmount(distance.businessKm, rate.costPaisePerKm);
    const distanceRef = { sourceId: distance.record.id, revision: distance.record.revision };
    bucket.refs.push(distanceRef);
    bucket.fuelRefs.push(distanceRef);
    rate.sourcePurchaseIds.forEach((sourceId, index) => {
      const ref = { sourceId, revision: rate.sourceRevisions[index] ?? 1 };
      bucket.refs.push(ref);
      bucket.fuelRefs.push(ref);
      for (const correctionRef of input.correctionRefsBySourceId.get(sourceId) ?? []) {
        bucket.refs.push(correctionRef);
        bucket.fuelRefs.push(correctionRef);
      }
    });
  }
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    const fuelIndex = input.completeness.findIndex(item => item.source === "fuel-rate-history");
    const failure: BreakevenCompletenessV1 = { source: "fuel-rate-history", status: "incomplete",
      detail: "Fuel historical projection failed and was withheld: " + detail };
    if (fuelIndex >= 0) input.completeness[fuelIndex] = failure;
    else input.completeness.push(failure);
  }
}
