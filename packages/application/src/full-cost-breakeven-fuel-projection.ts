import type { BusinessExpensesService } from "./business-expenses-service";
import type { BreakevenCompletenessV1 } from "../../domain/src/full-cost-breakeven";
import type { FullCostWorkDistanceProjectionV1 } from "./full-cost-breakeven-work-distance";
import { ratioAmount } from "./full-cost-breakeven-source-projection";

type FuelPurchaseV1 = Awaited<ReturnType<BusinessExpensesService["listFuelPurchases"]>>[number];
type FuelRateV1 = Awaited<ReturnType<BusinessExpensesService["listFuelCostRateHistory"]>>[number];

/** Applies Fuel independently from Maintenance while retaining exact source and distance provenance. */
export function applyFullCostFuelProjectionV1(input: {
  vehicleId: string;
  fuelPurchases: readonly FuelPurchaseV1[];
  fuelRates: readonly FuelRateV1[];
  distanceByDate: FullCostWorkDistanceProjectionV1["distanceByDate"];
  activityByDate: FullCostWorkDistanceProjectionV1["activityByDate"];
  correctionRefsBySourceId: ReadonlyMap<string, readonly Readonly<{ sourceId: string; revision: number }>[]>;
  completeness: BreakevenCompletenessV1[];
}): void {
  const rates = input.fuelRates.filter(rate => rate.sourcePurchaseIds.some(id => {
    const purchase = input.fuelPurchases.find(item => item.id === id);
    return purchase?.data.kind === "fuel_purchase" && purchase.data.vehicleId === input.vehicleId;
  }));
  for (const [date, distance] of input.distanceByDate) {
    if (!distance.complete || distance.businessKm === 0) continue;
    const bucket = input.activityByDate.get(date)!;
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
}
