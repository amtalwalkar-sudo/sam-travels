import type { BreakevenDailyActivityV1, BreakevenDailyCostV1, BreakevenCompletenessV1 } from "../../domain/src/full-cost-breakeven";

export type FullCostBreakevenSourceActivityV1 = Readonly<BreakevenDailyActivityV1 & {
  fuelSourceRefs: readonly Readonly<{ sourceId: string; revision: number }>[];
  maintenanceSourceRefs: readonly Readonly<{ sourceId: string; revision: number }>[];
}>;

export type FullCostBreakevenSourceProjectionV1 = Readonly<{
  /** Identity of the fixed-cost allocation snapshot used by this projection. */
  businessStartDate?: string;
  businessSettingsSourceId?: string;
  businessSettingsRevision?: number;
  vehicleIdentity?: Readonly<{ vehicleId: string; vehicleRevision: number }>;
  dailyActivity: readonly FullCostBreakevenSourceActivityV1[];
  datedCosts: readonly BreakevenDailyCostV1[];
  completeness: readonly BreakevenCompletenessV1[];
}>;

export function ratioAmount(km: number, ratio: { numerator: string; denominator: string }): number {
  const numerator = BigInt(ratio.numerator), denominator = BigInt(ratio.denominator);
  if (denominator <= 0n || numerator < 0n) throw new Error("breakeven_source_rate_invalid");
  const amount = (BigInt(km) * numerator * 2n + denominator) / (2n * denominator);
  if (amount > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error("breakeven_source_amount_overflow");
  return Number(amount);
}
