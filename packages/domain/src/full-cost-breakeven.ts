import { buildFullCostSharedPrerequisitesV1 } from "./full-cost-breakeven-prerequisites";
/**
 * Full-cost breakeven calculation v1.
 *
 * Pure calculation layer: source adapters must supply authoritative, versioned
 * daily activity and time-based allocations. This module never mutates sources.
 */
export const FULL_COST_BREAKEVEN_ID = "performance.full-cost-breakeven.v1" as const;
export const FULL_COST_BREAKEVEN_VERSION = 1 as const;
export type BreakevenCostKindV1 =
  | "fuel" | "maintenance" | "platform-fee" | "traffic-challan"
  | "miscellaneous" | "compliance" | "emi";
export type BreakevenDailyCostV1 = Readonly<{
  date: string;
  amountPaise: number;
  kind: Exclude<BreakevenCostKindV1, "fuel" | "maintenance">;
  sourceId: string;
  sourceRevision: number;
  scheduleVersion?: number;
  sourceRefs?: readonly Readonly<{ sourceId: string; revision: number }>[];
}>;
export type BreakevenDailyActivityV1 = Readonly<{
  date: string;
  businessKm: number;
  /** True only when an authoritative Online shift and a recorded completed ride share this date/shift. */
  activeDrivingDay?: boolean;
  fuelCostPaisePerKm?: Readonly<{ numerator: string; denominator: string }>;
  maintenanceRatePaisePerKm?: number;
  fuelCostPaise?: number;
  maintenanceCostPaise?: number;
  sourceRefs?: readonly Readonly<{ sourceId: string; revision: number }>[];
  fuelSourceRefs?: readonly Readonly<{ sourceId: string; revision: number }>[];
  maintenanceSourceRefs?: readonly Readonly<{ sourceId: string; revision: number }>[];
  distanceSourceId: string;
  distanceSourceRevision: number;
}>;
export type BreakevenCompletenessV1 = Readonly<{
  source: string;
  status: "complete" | "incomplete" | "unavailable" | "review-required";
  detail?: string;
}>;
export type BreakevenInputV1 = Readonly<{
  from: string;
  to: string;
  dailyActivity: readonly BreakevenDailyActivityV1[];
  datedCosts: readonly BreakevenDailyCostV1[];
  completeness: readonly BreakevenCompletenessV1[];
  businessStartDate?: string;
  businessStartDateSourceRef?: Readonly<{ sourceId: string; revision: number }>;
  vehicleIdentity?: Readonly<{ vehicleId: string; vehicleRevision: number }>;
}>;
export type BreakevenDailyResultV1 = Readonly<{
  date: string;
  totalCostPaise: number;
  costs: Readonly<Record<BreakevenCostKindV1, number>>;
  businessKm: number;
  activeDrivingDay: boolean;
  complete: boolean;
}>;
export type BreakevenDistanceBucketV1 = Readonly<{
  period: string;
  from: string;
  to: string;
  businessKm: number;
  activeDrivingDayCount: number;
  averageBusinessKmPerActiveDrivingDay: number | null;
  complete: boolean;
}>;
export type BreakevenDistanceSummaryV1 = Readonly<{
  totalBusinessKm: number;
  activeDrivingDayCount: number;
  averageBusinessKmPerActiveDrivingDay: number | null;
  complete: boolean;
  daily: readonly Readonly<{
    date: string;
    businessKm: number;
    activeDrivingDay: boolean;
    averageBusinessKmPerActiveDrivingDay: number | null;
    complete: boolean;
  }>[];
  weekly: readonly BreakevenDistanceBucketV1[];
  monthly: readonly BreakevenDistanceBucketV1[];
}>;
export type BreakevenOutputSummaryV1 = Readonly<{
  status: "complete" | "incomplete" | "unavailable";
  /** Verified component subtotal; never labelled as a complete breakeven. */
  verifiedSubtotalPaise: number;
  /** Present only when every component required by this output is available. */
  totalCostPaise?: number;
  daily: readonly Readonly<{ date: string; verifiedSubtotalPaise: number; totalCostPaise?: number; complete: boolean }>[];
  weekly: readonly Readonly<{ period: string; from: string; to: string; verifiedSubtotalPaise: number; totalCostPaise?: number; complete: boolean }>[];
  monthly: readonly Readonly<{ period: string; from: string; to: string; verifiedSubtotalPaise: number; totalCostPaise?: number; complete: boolean }>[];
  yearly: readonly Readonly<{ period: string; from: string; to: string; verifiedSubtotalPaise: number; totalCostPaise?: number; complete: boolean }>[];
  withheldReasons: readonly string[];
}>;
export type BreakevenPeriodResultV1 = Readonly<{
  /** Independent verified component outcomes; withheld components never carry a numeric value. */
  componentResults: Readonly<Record<"fuel" | "maintenance" | "platform-fees" | "paid-challans" | "miscellaneous-expenses" | "compliance" | "emi" | "confirmed-business-distance" | "active-driving-days", import("./calculation-readiness-v1").CalculationComponentResultV1<number>>>;\n  /** Operating excludes paid traffic challans; Full-Cost includes them. */\n  operatingBreakeven: BreakevenOutputSummaryV1;\n  fullCostBreakeven: BreakevenOutputSummaryV1;
  sharedPrerequisites: Readonly<{
    businessStartDate: import("./calculation-readiness-v1").CalculationComponentResultV1<string>;
    vehicleIdentity: import("./calculation-readiness-v1").CalculationComponentResultV1<string>;
    confirmedBusinessDistance: import("./calculation-readiness-v1").CalculationComponentResultV1<number>;
  }>;
  from: string;
  to: string;
  totalCostPaise: number;
  activeDrivingDayCount: number;
  /** Confirmed business kilometres divided by qualifying active driving days; null when none qualify. */
  averageBusinessKmPerActiveDrivingDay: number | null;
  /** Canonical daily, ISO-week and calendar-month distance totals and active-day averages. */
  distanceSummary: BreakevenDistanceSummaryV1;
  daily: readonly BreakevenDailyResultV1[];
  weekly: readonly Readonly<{ week: string; from: string; to: string; totalCostPaise: number }>[];
  monthly: readonly Readonly<{ month: string; totalCostPaise: number }>[];
  yearly: readonly Readonly<{ year: string; totalCostPaise: number }>[];
  calculationId: typeof FULL_COST_BREAKEVEN_ID;
  calculationVersion: typeof FULL_COST_BREAKEVEN_VERSION;
  provenance: Readonly<{
    sourceIds: readonly string[];
    sourceRevisions: readonly Readonly<{ sourceId: string; revision: number; scheduleVersion?: number }>[];
    completeness: readonly BreakevenCompletenessV1[];
  }>;
}>;
const DAY_MS = 86_400_000, DATE = /^\d{4}-\d{2}-\d{2}$/;
const KINDS: readonly BreakevenCostKindV1[] = Object.freeze([
  "fuel", "maintenance", "platform-fee", "traffic-challan", "miscellaneous", "compliance", "emi",
]);
function assertDate(value: string): void {
  if (!DATE.test(value) || !Number.isFinite(Date.parse(value + "T00:00:00Z")) ||
      new Date(Date.parse(value + "T00:00:00Z")).toISOString().slice(0,10) !== value) {
    throw new Error("breakeven_date_invalid");
  }
}
function days(from: string, to: string): string[] {
  assertDate(from); assertDate(to);
  const start = Date.parse(from + "T00:00:00Z"), end = Date.parse(to + "T00:00:00Z");
  if (end < start) throw new Error("breakeven_period_invalid");
  const count = (end - start) / DAY_MS + 1;
  if (!Number.isSafeInteger(count) || count > 36600) throw new Error("breakeven_period_too_large");
  return Array.from({ length: count }, (_, i) => new Date(start + i * DAY_MS).toISOString().slice(0,10));
}
function paise(value: number): void {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error("breakeven_amount_invalid");
}
function safeAdd(a: number, b: number): number {
  const sum = a + b;
  if (!Number.isSafeInteger(sum)) throw new Error("breakeven_amount_overflow");
  return sum;
}
function ratioCost(km: number, ratio?: Readonly<{ numerator: string; denominator: string }>): number {
  if (ratio === undefined) throw new Error("breakeven_fuel_rate_unavailable");
  if (!Number.isSafeInteger(km) || km < 0) throw new Error("breakeven_business_km_invalid");
  let numerator: bigint, denominator: bigint;
  try { numerator = BigInt(ratio.numerator); denominator = BigInt(ratio.denominator); }
  catch { throw new Error("breakeven_fuel_rate_invalid"); }
  if (numerator < 0n || denominator <= 0n) throw new Error("breakeven_fuel_rate_invalid");
  // Deterministic half-up paise rounding.
  const result = (BigInt(km) * numerator * 2n + denominator) / (2n * denominator);
  if (result > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error("breakeven_amount_overflow");
  return Number(result);
}
/** Calculates a date-inclusive period; all summaries are sums of canonical daily rows. */
export function calculateFullCostBreakevenV1(input: BreakevenInputV1): BreakevenPeriodResultV1 {
  const periodDays = days(input.from, input.to);
  const activityByDate = new Map<string, BreakevenDailyActivityV1>();
  for (const item of input.dailyActivity) {
    assertDate(item.date);
    if (activityByDate.has(item.date) || !Number.isSafeInteger(item.businessKm) || item.businessKm < 0 ||
        !item.distanceSourceId.trim() || !Number.isSafeInteger(item.distanceSourceRevision) || item.distanceSourceRevision < 1 ||
        (item.fuelCostPaise !== undefined && (!Number.isSafeInteger(item.fuelCostPaise) || item.fuelCostPaise < 0)) ||
        (item.maintenanceCostPaise !== undefined && (!Number.isSafeInteger(item.maintenanceCostPaise) || item.maintenanceCostPaise < 0)) ||
        (item.sourceRefs !== undefined && (!Array.isArray(item.sourceRefs) || item.sourceRefs.some(ref =>
          !ref.sourceId.trim() || !Number.isSafeInteger(ref.revision) || ref.revision < 1)))) {
      throw new Error("breakeven_activity_source_invalid");
    }
    activityByDate.set(item.date, item);
  }
  const costsByDate = new Map<string, BreakevenDailyCostV1[]>();
  for (const item of input.datedCosts) {
    assertDate(item.date);
    if (!Number.isSafeInteger(item.amountPaise)) throw new Error("breakeven_amount_invalid");
    if (!item.sourceId.trim() || !Number.isSafeInteger(item.sourceRevision) || item.sourceRevision < 1 ||
        (item.scheduleVersion !== undefined && (!Number.isSafeInteger(item.scheduleVersion) || item.scheduleVersion < 1)) ||
        (item.sourceRefs !== undefined && (!Array.isArray(item.sourceRefs) || item.sourceRefs.some(ref =>
          !ref.sourceId.trim() || !Number.isSafeInteger(ref.revision) || ref.revision < 1)))) {
      throw new Error("breakeven_cost_source_invalid");
    }
    const bucket = costsByDate.get(item.date) ?? [];
    bucket.push(item); costsByDate.set(item.date, bucket);
  }
  const daily: BreakevenDailyResultV1[] = periodDays.map(date => {
    const totals = Object.fromEntries(KINDS.map(kind => [kind, 0])) as Record<BreakevenCostKindV1, number>;
    const activity = activityByDate.get(date);
    let businessKm = activity?.businessKm ?? 0;
    if (activity) {
      if (businessKm > 0) {
        totals.fuel = activity.fuelCostPaise === undefined
          ? ratioCost(businessKm, activity.fuelCostPaisePerKm) : activity.fuelCostPaise;
        if (activity.maintenanceCostPaise !== undefined) {
          paise(activity.maintenanceCostPaise);
          totals.maintenance = activity.maintenanceCostPaise;
        } else {
          if (activity.maintenanceRatePaisePerKm === undefined) throw new Error("breakeven_maintenance_rate_unavailable");
          paise(activity.maintenanceRatePaisePerKm);
          totals.maintenance = safeAdd(0, businessKm * activity.maintenanceRatePaisePerKm);
          if (!Number.isSafeInteger(totals.maintenance)) throw new Error("breakeven_amount_overflow");
        }
        paise(totals.fuel);
      }
    }
    for (const cost of costsByDate.get(date) ?? []) totals[cost.kind] = safeAdd(totals[cost.kind], cost.amountPaise);
    const totalCostPaise = KINDS.reduce((sum, kind) => safeAdd(sum, totals[kind]), 0);
    const complete = input.completeness.every(item => item.status === "complete");
    return Object.freeze({ date, totalCostPaise, costs: Object.freeze(totals), businessKm,
      activeDrivingDay: activity?.activeDrivingDay === true, complete });
  });
  const weekly = new Map<string, { from: string; to: string; totalCostPaise: number }>();
  const monthly = new Map<string, number>(), yearly = new Map<string, number>();
  for (const row of daily) {
    const day = new Date(row.date + "T00:00:00Z");
    const weekday = day.getUTCDay() || 7;
    day.setUTCDate(day.getUTCDate() + 4 - weekday);
    const weekYear = day.getUTCFullYear();
    const yearStart = new Date(Date.UTC(weekYear, 0, 1));
    const weekNumber = Math.ceil((((day.getTime() - yearStart.getTime()) / DAY_MS) + 1) / 7);
    const week = `${weekYear}-W${String(weekNumber).padStart(2, "0")}`;
    const weeklyBucket = weekly.get(week) ?? { from: row.date, to: row.date, totalCostPaise: 0 };
    weeklyBucket.from = weeklyBucket.from < row.date ? weeklyBucket.from : row.date;
    weeklyBucket.to = weeklyBucket.to > row.date ? weeklyBucket.to : row.date;
    weeklyBucket.totalCostPaise = safeAdd(weeklyBucket.totalCostPaise, row.totalCostPaise);
    weekly.set(week, weeklyBucket);
    const month = row.date.slice(0,7), year = row.date.slice(0,4);
    monthly.set(month, safeAdd(monthly.get(month) ?? 0, row.totalCostPaise));
    yearly.set(year, safeAdd(yearly.get(year) ?? 0, row.totalCostPaise));
  }
  const sourceRevisions = [
    ...input.dailyActivity.filter(item => item.date >= input.from && item.date <= input.to).flatMap(item => item.sourceRefs?.length
      ? item.sourceRefs.map(ref => ({ sourceId: ref.sourceId, revision: ref.revision }))
      : [{ sourceId: item.distanceSourceId, revision: item.distanceSourceRevision }]),
    ...input.datedCosts.filter(item => item.date >= input.from && item.date <= input.to).flatMap(item => item.sourceRefs?.length
      ? item.sourceRefs.map(ref => ({ sourceId: ref.sourceId, revision: ref.revision }))
      : [{ sourceId: item.sourceId, revision: item.sourceRevision,
          ...(item.scheduleVersion !== undefined ? { scheduleVersion: item.scheduleVersion } : {}) }]),
  ].sort((a,b) => a.sourceId.localeCompare(b.sourceId) || a.revision - b.revision);
  const activeDrivingDayCount = daily.filter(row => row.activeDrivingDay).length;
  // Every confirmed allocated business kilometre is in the numerator. Active
  // driving days are the denominator, not a filter that discards confirmed
  // distance from an otherwise valid date without a submitted ride.
  const confirmedBusinessKm = daily.reduce((sum, row) => safeAdd(sum, row.businessKm), 0);
  const distanceComplete = input.completeness
    .filter(item => item.source === "active-driving-day-distance")
    .every(item => item.status === "complete");
  const distanceWeekly = new Map<string, {
    from: string; to: string; businessKm: number; activeDrivingDayCount: number;
  }>();
  const distanceMonthly = new Map<string, {
    from: string; to: string; businessKm: number; activeDrivingDayCount: number;
  }>();
  const distanceDaily = daily.map(row => Object.freeze({
    date: row.date, businessKm: row.businessKm, activeDrivingDay: row.activeDrivingDay,
    averageBusinessKmPerActiveDrivingDay: row.activeDrivingDay ? row.businessKm : null,
    complete: distanceComplete,
  }));
  for (const row of daily) {
    const day = new Date(row.date + "T00:00:00Z");
    const weekday = day.getUTCDay() || 7;
    day.setUTCDate(day.getUTCDate() + 4 - weekday);
    const weekYear = day.getUTCFullYear();
    const yearStart = new Date(Date.UTC(weekYear, 0, 1));
    const weekNumber = Math.ceil((((day.getTime() - yearStart.getTime()) / DAY_MS) + 1) / 7);
    const week = `${weekYear}-W${String(weekNumber).padStart(2, "0")}`;
    const weeklyBucket = distanceWeekly.get(week) ?? {
      from: row.date, to: row.date, businessKm: 0, activeDrivingDayCount: 0,
    };
    weeklyBucket.from = weeklyBucket.from < row.date ? weeklyBucket.from : row.date;
    weeklyBucket.to = weeklyBucket.to > row.date ? weeklyBucket.to : row.date;
    weeklyBucket.businessKm = safeAdd(weeklyBucket.businessKm, row.businessKm);
    if (row.activeDrivingDay) weeklyBucket.activeDrivingDayCount++;
    distanceWeekly.set(week, weeklyBucket);
    const month = row.date.slice(0, 7);
    const monthlyBucket = distanceMonthly.get(month) ?? {
      from: row.date, to: row.date, businessKm: 0, activeDrivingDayCount: 0,
    };
    monthlyBucket.from = monthlyBucket.from < row.date ? monthlyBucket.from : row.date;
    monthlyBucket.to = monthlyBucket.to > row.date ? monthlyBucket.to : row.date;
    monthlyBucket.businessKm = safeAdd(monthlyBucket.businessKm, row.businessKm);
    if (row.activeDrivingDay) monthlyBucket.activeDrivingDayCount++;
    distanceMonthly.set(month, monthlyBucket);
  }
  const toDistanceBuckets = (values: Map<string, {
    from: string; to: string; businessKm: number; activeDrivingDayCount: number;
  }>) => [...values].sort(([left], [right]) => left.localeCompare(right)).map(([period, value]) =>
    Object.freeze({
      period, ...value,
      averageBusinessKmPerActiveDrivingDay: value.activeDrivingDayCount > 0
        ? value.businessKm / value.activeDrivingDayCount : null,
      complete: distanceComplete,
    }));
  const distanceSummary: BreakevenDistanceSummaryV1 = Object.freeze({
    totalBusinessKm: confirmedBusinessKm,
    activeDrivingDayCount,
    averageBusinessKmPerActiveDrivingDay: activeDrivingDayCount > 0
      ? confirmedBusinessKm / activeDrivingDayCount : null,
    complete: distanceComplete,
    daily: Object.freeze(distanceDaily),
    weekly: Object.freeze(toDistanceBuckets(distanceWeekly)),
    monthly: Object.freeze(toDistanceBuckets(distanceMonthly)),
  });
  const componentDefinitions = [
    { id: "fuel", costKind: "fuel", completenessSources: ["fuel-rate-history", "active-driving-day-distance"] },
    { id: "maintenance", costKind: "maintenance", completenessSources: ["maintenance-accruals", "active-driving-day-distance"] },
    { id: "platform-fees", costKind: "platform-fee", completenessSources: ["business-expenses"], optionalCompletenessSources: ["platform-fee-corrections"] },
    { id: "paid-challans", costKind: "traffic-challan", completenessSources: ["business-expenses"], optionalCompletenessSources: ["traffic-challan-corrections"] },
    { id: "miscellaneous-expenses", costKind: "miscellaneous", completenessSources: ["business-expenses", "trip-financials"], optionalCompletenessSources: ["historical-trip-backfills", "miscellaneous-expense-corrections"] },
    { id: "compliance", costKind: "compliance", completenessSources: ["compliance-allocation"] },
    { id: "emi", costKind: "emi", completenessSources: ["emi-allocation"] },
  ] as const;
  const componentResults = Object.fromEntries(componentDefinitions.map(definition => {
    const aliases = definition.completenessSources.flatMap(source =>
      source === "fuel-rate-history" ? ["fuel"] : source === "emi-allocation" || source === "compliance-allocation"
        ? ["finance-and-compliance-allocation", "finance"] : []);
    const sourceStates = [
      ...definition.completenessSources.map(source =>
        input.completeness.find(item => item.source === source) ??
        input.completeness.find(item => aliases.includes(item.source))),
      ...(("optionalCompletenessSources" in definition ? definition.optionalCompletenessSources : []) ?? [])
        .map(source => input.completeness.find(item => item.source === source)).filter(Boolean),
    ];
    const sourceState = sourceStates.find(state => state && state.status !== "complete") ?? sourceStates[0];
    const ready = sourceStates.every(state => state?.status === "complete");
    const provenance = definition.costKind === "fuel" || definition.costKind === "maintenance"
      ? input.dailyActivity.flatMap(activity => (definition.costKind === "fuel" ? activity.fuelSourceRefs : activity.maintenanceSourceRefs)?.length
        ? (definition.costKind === "fuel" ? activity.fuelSourceRefs! : activity.maintenanceSourceRefs!)
        : (activity.sourceRefs ?? [{ sourceId: activity.distanceSourceId, revision: activity.distanceSourceRevision }]).filter(ref => definition.costKind === "fuel" ? /fuel|distance|daily-business-km/i.test(ref.sourceId) : /maintenance|distance|daily-business-km/i.test(ref.sourceId))
      )
      : input.datedCosts.filter(cost => cost.kind === definition.costKind)
          .flatMap(cost => cost.sourceRefs?.length ? cost.sourceRefs : [
            { sourceId: cost.sourceId, revision: cost.sourceRevision },
          ]);
    const base = {
      componentId: definition.id,
      currency: "INR" as const,
      period: { from: input.from, to: input.to },
      provenance,
    };
    if (ready) return [definition.id, Object.freeze({
      ...base, status: "available" as const,
      value: daily.reduce((sum, row) => safeAdd(sum, row.costs[definition.costKind]), 0),
    })];
    return [definition.id, Object.freeze({
      ...base,
      status: !sourceState || sourceState.status === "unavailable" ? "unavailable" as const : "incomplete" as const,
      reason: sourceStates.filter(state => state && state.status !== "complete")
        .map(state => state?.detail?.trim()).filter(Boolean).join(" ") ||
        "No successful source-read readiness evidence exists for this component and period.",
    })];
  })) as BreakevenPeriodResultV1["componentResults"];
  const distanceState = input.completeness.find(item => item.source === "active-driving-day-distance");
  const distanceProvenance = sourceRevisions.filter(ref => ref.sourceId.includes("daily-business-km") || ref.sourceId.includes("distance"));
  const distanceResult = !distanceState || distanceState.status === "unavailable" || distanceState.status === "incomplete" || distanceState.status === "review-required"
    ? Object.freeze({
        componentId: "confirmed-business-distance", status: !distanceState || distanceState.status === "unavailable" ? "unavailable" as const : "incomplete" as const,
        period: { from: input.from, to: input.to }, provenance: distanceProvenance,
        reason: distanceState?.detail?.trim() || "No successful confirmed-distance source read exists for this period.",
      })
    : Object.freeze({
        componentId: "confirmed-business-distance", status: "available" as const,
        value: confirmedBusinessKm,
        period: { from: input.from, to: input.to }, provenance: distanceProvenance,
      });
  const activeDayClassificationState = input.completeness.find(item => item.source === "active-driving-day-classification");
  const activeDrivingDaysResult = Object.freeze(distanceResult.status !== "available"
    ? { componentId: "active-driving-days", status: distanceResult.status,
        reason: distanceResult.reason || "Authoritative confirmed-distance evidence is incomplete.",
        period: { from: input.from, to: input.to }, provenance: distanceProvenance }
    : activeDayClassificationState && activeDayClassificationState.status !== "complete"
      ? { componentId: "active-driving-days", status: activeDayClassificationState.status === "unavailable" ? "unavailable" as const : "incomplete" as const,
          reason: activeDayClassificationState.detail || "Authoritative active-working-day classification is incomplete.",
          period: { from: input.from, to: input.to }, provenance: distanceProvenance }
      : { componentId: "active-driving-days", status: "available" as const, value: activeDrivingDayCount,
          period: { from: input.from, to: input.to }, provenance: distanceProvenance });
  const sharedPrerequisites = buildFullCostSharedPrerequisitesV1({
    businessStartDate: input.businessStartDate,
    businessStartDateSourceRef: input.businessStartDateSourceRef,
    vehicleIdentity: input.vehicleIdentity,
    confirmedBusinessDistance: distanceResult,
  });
  const finalComponentResults = Object.freeze({
    ...componentResults,
    "confirmed-business-distance": distanceResult,
    "active-driving-days": activeDrivingDaysResult,
  });
  const outputSummary = (includeChallans: boolean): BreakevenOutputSummaryV1 => {
    const requiredIds = ["fuel", "maintenance", "platform-fees", "miscellaneous-expenses", "compliance", "emi",
      ...(includeChallans ? ["paid-challans"] : [])] as const;
    const required = requiredIds.map(id => finalComponentResults[id]);
    const prerequisites = Object.values(sharedPrerequisites);
    const unavailable = [...required, ...prerequisites].filter(item => item.status === "unavailable");
    const missing = [...required, ...prerequisites].filter(item => item.status !== "available");
    const status: BreakevenOutputSummaryV1["status"] = missing.length === 0 ? "complete"
      : unavailable.length > 0 ? "unavailable" : "incomplete";
    const withheldReasons = [...new Set(missing.map(item => "reason" in item ? item.reason : item.componentId + " is " + item.status))];
    const includedKinds = new Set<BreakevenCostKindV1>([
      ...(finalComponentResults.fuel.status === "available" ? ["fuel" as const] : []),
      ...(finalComponentResults.maintenance.status === "available" ? ["maintenance" as const] : []),
      ...(finalComponentResults["platform-fees"].status === "available" ? ["platform-fee" as const] : []),
      ...(finalComponentResults["miscellaneous-expenses"].status === "available" ? ["miscellaneous" as const] : []),
      ...(finalComponentResults.compliance.status === "available" ? ["compliance" as const] : []),
      ...(finalComponentResults.emi.status === "available" ? ["emi" as const] : []),
      ...(includeChallans && finalComponentResults["paid-challans"].status === "available" ? ["traffic-challan" as const] : []),
    ]);
    const rowSubtotal = (row: BreakevenDailyResultV1) => [...includedKinds]
      .reduce((sum, kind) => safeAdd(sum, row.costs[kind]), 0);
    const dailyRows = daily.map(row => Object.freeze({
      date: row.date, verifiedSubtotalPaise: rowSubtotal(row),
      ...(status === "complete" ? { totalCostPaise: rowSubtotal(row) } : {}), complete: status === "complete",
    }));
    const bucket = (key: "week" | "month" | "year") => {
      const groups = new Map<string, { from: string; to: string; subtotal: number }>();
      for (const row of daily) {
        let period: string;
        if (key === "week") {
          const day = new Date(row.date + "T00:00:00Z");
          const weekday = day.getUTCDay() || 7; day.setUTCDate(day.getUTCDate() + 4 - weekday);
          const year = day.getUTCFullYear(); const start = new Date(Date.UTC(year, 0, 1));
          const number = Math.ceil((((day.getTime() - start.getTime()) / DAY_MS) + 1) / 7);
          period = `${year}-W${String(number).padStart(2, "0")}`;
        } else period = key === "month" ? row.date.slice(0, 7) : row.date.slice(0, 4);
        const current = groups.get(period) ?? { from: row.date, to: row.date, subtotal: 0 };
        current.from = current.from < row.date ? current.from : row.date;
        current.to = current.to > row.date ? current.to : row.date;
        current.subtotal = safeAdd(current.subtotal, rowSubtotal(row)); groups.set(period, current);
      }
      return [...groups].sort(([a], [b]) => a.localeCompare(b)).map(([period, value]) => Object.freeze({
        period, from: value.from, to: value.to, verifiedSubtotalPaise: value.subtotal,
        ...(status === "complete" ? { totalCostPaise: value.subtotal } : {}), complete: status === "complete",
      }));
    };
    const verifiedSubtotalPaise = dailyRows.reduce((sum, row) => safeAdd(sum, row.verifiedSubtotalPaise), 0);
    return Object.freeze({ status, verifiedSubtotalPaise,
      ...(status === "complete" ? { totalCostPaise: verifiedSubtotalPaise } : {}),
      daily: Object.freeze(dailyRows), weekly: Object.freeze(bucket("week")),
      monthly: Object.freeze(bucket("month")), yearly: Object.freeze(bucket("year")),
      withheldReasons: Object.freeze(withheldReasons),
    });
  };
  const operatingBreakeven = outputSummary(false);
  const fullCostBreakeven = outputSummary(true);
  return Object.freeze({
    operatingBreakeven, fullCostBreakeven,
    componentResults: finalComponentResults,
      ...componentResults,
      "confirmed-business-distance": distanceResult,
      "active-driving-days": activeDrivingDaysResult,
    }),
    sharedPrerequisites,
    from: input.from, to: input.to,
    totalCostPaise: daily.reduce((sum, row) => safeAdd(sum, row.totalCostPaise), 0),
    activeDrivingDayCount,
    averageBusinessKmPerActiveDrivingDay: distanceSummary.averageBusinessKmPerActiveDrivingDay,
    distanceSummary,
    daily: Object.freeze(daily),
    weekly: Object.freeze([...weekly].sort(([a],[b]) => a.localeCompare(b)).map(([week,value]) => Object.freeze({week,...value}))),
    monthly: Object.freeze([...monthly].sort(([a],[b]) => a.localeCompare(b)).map(([month,totalCostPaise]) => Object.freeze({month,totalCostPaise}))),
    yearly: Object.freeze([...yearly].sort(([a],[b]) => a.localeCompare(b)).map(([year,totalCostPaise]) => Object.freeze({year,totalCostPaise}))),
    calculationId: FULL_COST_BREAKEVEN_ID,
    calculationVersion: FULL_COST_BREAKEVEN_VERSION,
    provenance: Object.freeze({
      sourceIds: Object.freeze([...new Set(sourceRevisions.map(item => item.sourceId))].sort()),
      sourceRevisions: Object.freeze(sourceRevisions),
      completeness: Object.freeze(input.completeness.map(item => Object.freeze({...item}))),
    }),
  });
}