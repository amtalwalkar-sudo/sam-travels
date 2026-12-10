import type { CalculationComponentResultV1, CalculationSourceRevisionV1 } from "./calculation-readiness-v1";
import type { BreakevenPeriodResultV1 } from "./full-cost-breakeven";
import { buildPerformancePassbookV1, driverTargetForPeriodV1 } from "./performance-passbook-v1";
import type {
  PerformanceCalculationResultV1,
  PerformanceDailyRevenueInputV1,
} from "./performance-calculation-v1";

type FullCostPairV1 = Readonly<{
  period?: BreakevenPeriodResultV1;
  lifetime?: BreakevenPeriodResultV1;
  periodFailureReason?: string;
  lifetimeFailureReason?: string;
}>;

function uniqueRefs(refs: readonly CalculationSourceRevisionV1[]): readonly CalculationSourceRevisionV1[] {
  const byId = new Map<string, number>();
  for (const ref of refs) {
    const previous = byId.get(ref.sourceId);
    if (previous !== undefined && previous !== ref.revision) {
      throw new Error("performance_driver_target_source_revision_conflict");
    }
    byId.set(ref.sourceId, ref.revision);
  }
  return Object.freeze([...byId].sort(([a], [b]) => a.localeCompare(b))
    .map(([sourceId, revision]) => Object.freeze({ sourceId, revision })));
}

function fullCostIssues(result: BreakevenPeriodResultV1 | undefined, from: string, to: string): {
  status: "incomplete" | "unavailable";
  reason: string;
} | undefined {
  if (!result) return { status: "unavailable", reason: "Full-Cost Breakeven could not be calculated." };
  if (result.from !== from || result.to !== to) {
    return { status: "incomplete", reason: "Full-Cost Breakeven period does not match the requested target period." };
  }
  if (result.fullCostBreakeven.status !== "complete" ||
      !Number.isSafeInteger(result.fullCostBreakeven.totalCostPaise)) {
    return { status: result.fullCostBreakeven.status === "unavailable" ? "unavailable" : "incomplete",
      reason: result.fullCostBreakeven.withheldReasons.join("; ") ||
        "Full-Cost Breakeven total is not complete for the selected period." };
  }
  const unavailable = Object.values(result.componentResults).filter(item => item.status !== "available");
  const prerequisites = Object.values(result.sharedPrerequisites).filter(item => item.status !== "available");
  const incomplete = result.provenance.completeness.filter(item => item.status !== "complete");
  if (unavailable.length || prerequisites.length || incomplete.length || !result.distanceSummary.complete ||
      !Number.isSafeInteger(result.activeDrivingDayCount) || result.activeDrivingDayCount < 0) {
    const details = [
      ...unavailable.map(item => item.componentId + ": " + (item.reason ?? item.status)),
      ...prerequisites.map(item => item.componentId + ": " + (item.reason ?? item.status)),
      ...incomplete.map(item => item.source + ": " + (item.detail ?? item.status)),
      ...(!result.distanceSummary.complete ? ["active-working-day evidence is incomplete"] : []),
    ];
    return {
      status: unavailable.some(item => item.status === "unavailable") ||
        prerequisites.some(item => item.status === "unavailable") ||
        incomplete.some(item => item.status === "unavailable") ? "unavailable" : "incomplete",
      reason: details.join("; ") || "Full-Cost or active-working-day evidence is incomplete.",
    };
  }
  return undefined;
}

function sourceRevisionIssue(
  result: PerformanceCalculationResultV1,
  breakeven: BreakevenPeriodResultV1,
): string | undefined {
  const performance = new Map<string, { revision: number; scheduleVersion?: number }>(
    result.provenance.sourceRefs.map(ref => [ref.sourceId, {
      revision: ref.revision, scheduleVersion: ref.scheduleVersion,
    }] as const),
  );
  for (const ref of breakeven.provenance.sourceRevisions) {
    const previous = performance.get(ref.sourceId);
    if (previous && (previous.revision !== ref.revision ||
        (previous.scheduleVersion !== undefined && ref.scheduleVersion !== undefined &&
         previous.scheduleVersion !== ref.scheduleVersion))) {
      return "Source " + ref.sourceId + " changed revision or schedule between Performance and Full-Cost reads.";
    }
  }
  return undefined;
}

function recoveryByDate(result: PerformanceCalculationResultV1): Map<string, number> {
  const totals = new Map<string, number>();
  for (const row of result.recovery.daily) {
    totals.set(row.date, (totals.get(row.date) ?? 0) + row.amountPaise);
  }
  return totals;
}

function reconcilePeriodCosts(
  result: PerformanceCalculationResultV1,
  breakeven: BreakevenPeriodResultV1,
  recovery: ReadonlyMap<string, number>,
): string | undefined {
  if (result.daily.length !== breakeven.fullCostBreakeven.daily.length) return "Performance and Full-Cost daily periods have different coverage.";
  const fullCostByDate = new Map<string, number>(breakeven.fullCostBreakeven.daily.flatMap(row =>
    row.totalCostPaise === undefined ? [] : [[row.date, row.totalCostPaise] as const]));
  for (const row of result.daily) {
    const comparable = row.totalCostPaise - (recovery.get(row.date) ?? 0);
    if (!Number.isSafeInteger(comparable) || comparable < 0 || fullCostByDate.get(row.date) !== comparable) {
      return "Performance and Full-Cost daily costs do not reconcile on " + row.date + ".";
    }
  }
  return undefined;
}

function reconcileLifetimeCosts(
  result: PerformanceCalculationResultV1,
  breakeven: BreakevenPeriodResultV1,
  revenueRows: readonly PerformanceDailyRevenueInputV1[],
  recovery: ReadonlyMap<string, number>,
): string | undefined {
  const revenueByDate = new Map<string, number>();
  for (const row of revenueRows) {
    if (!row.verified) continue;
    revenueByDate.set(row.date, (revenueByDate.get(row.date) ?? 0) +
      row.grossFarePaise + row.cancellationFeePaise);
  }
  const passbookByDate = new Map<string, (typeof result.passbook.daily)[number]>(
    result.passbook.daily.map(row => [row.date, row] as const),
  );
  if (passbookByDate.size !== breakeven.fullCostBreakeven.daily.length) {
    return "Performance and lifetime Full-Cost daily periods have different coverage.";
  }
  for (const row of breakeven.fullCostBreakeven.daily) {
    const revenue = revenueByDate.get(row.date) ?? 0;
    const performancePassbookRow = passbookByDate.get(row.date);
    if (!performancePassbookRow) return "Performance Passbook is missing " + row.date + ".";
    const performanceCost = revenue - performancePassbookRow.actualDailySurplusPaise;
    const comparable = performanceCost - (recovery.get(row.date) ?? 0);
    if (!Number.isSafeInteger(comparable) || comparable < 0 || comparable !== row.totalCostPaise) {
      return "Performance and lifetime Full-Cost costs do not reconcile on " + row.date + ".";
    }
  }
  const recoveryThroughPeriod = result.recovery.daily
    .filter(row => row.date >= result.businessStartDate && row.date <= result.periodTo)
    .reduce((sum, row) => sum + row.amountPaise, 0);
  if (result.lifetime.costPaise - recoveryThroughPeriod !== breakeven.fullCostBreakeven.totalCostPaise) {
    return "Performance and lifetime Full-Cost totals do not reconcile.";
  }
  return undefined;
}

function readiness(
  componentId: string,
  value: number | undefined,
  reason: string | undefined,
  status: "incomplete" | "unavailable",
  refs: readonly CalculationSourceRevisionV1[],
  period: Readonly<{ from: string; to: string }>,
): CalculationComponentResultV1<number> {
  return reason || value === undefined
    ? Object.freeze({
        componentId, status: reason ? status : "unavailable",
        reason: reason ?? "The configured target or breakeven value is unavailable.",
        provenance: refs, period,
      })
    : Object.freeze({ componentId, status: "available", value, provenance: refs, period });
}

/**
 * Publishes Driver Target only after Full-Cost, active-day evidence, source
 * revisions and daily/lifetime cost totals reconcile to the same Performance run.
 */
export function applyPerformanceFullCostDriverTargetV1(input: {
  result: PerformanceCalculationResultV1;
  fullCost: FullCostPairV1;
  revenue: readonly PerformanceDailyRevenueInputV1[];
}): PerformanceCalculationResultV1 {
  const { result, fullCost, revenue } = input;
  const recovery = recoveryByDate(result);
  const periodIssues = fullCostIssues(fullCost.period, result.periodFrom, result.periodTo);
  const lifetimeIssues = fullCostIssues(fullCost.lifetime, result.businessStartDate, result.periodTo);
  let periodReason = periodIssues?.reason ?? fullCost.periodFailureReason;
  let lifetimeReason = lifetimeIssues?.reason ?? fullCost.lifetimeFailureReason;
  let periodStatus: "incomplete" | "unavailable" = periodIssues?.status ?? "unavailable";
  let lifetimeStatus: "incomplete" | "unavailable" = lifetimeIssues?.status ?? "unavailable";

  if (result.sourceReadiness.driverTarget.status !== "available") {
    periodReason = result.sourceReadiness.driverTarget.reason ?? "The configured monthly Driver Target is unavailable.";
    lifetimeReason = periodReason;
    periodStatus = lifetimeStatus = result.sourceReadiness.driverTarget.status === "incomplete" ? "incomplete" : "unavailable";
  } else if (result.sourceReadiness.revenue.status !== "available") {
    periodReason = result.sourceReadiness.revenue.reason ?? "Verified trip revenue is incomplete.";
    lifetimeReason = periodReason;
    periodStatus = lifetimeStatus = result.sourceReadiness.revenue.status === "incomplete" ? "incomplete" : "unavailable";
  }

  if (!periodReason && fullCost.period) {
    periodReason = sourceRevisionIssue(result, fullCost.period) ??
      reconcilePeriodCosts(result, fullCost.period, recovery);
    if (periodReason) periodStatus = "incomplete";
  }
  if (!lifetimeReason && fullCost.lifetime) {
    lifetimeReason = sourceRevisionIssue(result, fullCost.lifetime) ??
      reconcileLifetimeCosts(result, fullCost.lifetime, revenue, recovery);
    if (lifetimeReason) lifetimeStatus = "incomplete";
  }
  if (fullCost.period && fullCost.lifetime) {
    const revisions = new Map<string, { revision: number; scheduleVersion?: number }>(
      fullCost.lifetime.provenance.sourceRevisions.map(ref => [ref.sourceId, {
        revision: ref.revision, scheduleVersion: ref.scheduleVersion,
      }] as const),
    );
    const mismatch = fullCost.period.provenance.sourceRevisions.some(ref => {
      const previous = revisions.get(ref.sourceId);
      return !!previous && (previous.revision !== ref.revision ||
        (previous.scheduleVersion !== undefined && ref.scheduleVersion !== undefined &&
         previous.scheduleVersion !== ref.scheduleVersion));
    });
    if (mismatch) {
      periodReason = lifetimeReason = "Selected-period and lifetime Full-Cost results use mixed source revisions.";
      periodStatus = lifetimeStatus = "incomplete";
    }
  }

  let refs: readonly CalculationSourceRevisionV1[] = Object.freeze([]);
  try {
    refs = uniqueRefs([
      ...result.provenance.sourceRefs,
      ...(fullCost.period?.provenance.sourceRevisions ?? []),
      ...(fullCost.lifetime?.provenance.sourceRevisions ?? []),
    ]);
  } catch {
    periodReason = lifetimeReason = "Driver Target source provenance contains conflicting revisions.";
    periodStatus = lifetimeStatus = "incomplete";
  }

  let periodPosition = !periodReason && fullCost.period && result.period.targetPaise !== undefined
    ? result.period.revenuePaise - fullCost.period.fullCostBreakeven.totalCostPaise! - result.period.targetPaise : undefined;
  let lifetimePosition = !lifetimeReason && fullCost.lifetime && result.lifetime.targetPaise !== undefined
    ? result.lifetime.revenuePaise - fullCost.lifetime.fullCostBreakeven.totalCostPaise! - result.lifetime.targetPaise : undefined;
  if (periodPosition !== undefined && !Number.isSafeInteger(periodPosition)) {
    periodPosition = undefined;
    periodReason = "Selected-period Driver Target position exceeds the safe paise range.";
    periodStatus = "incomplete";
  }
  if (lifetimePosition !== undefined && !Number.isSafeInteger(lifetimePosition)) {
    lifetimePosition = undefined;
    lifetimeReason = "Lifetime Driver Target position exceeds the safe paise range.";
    lifetimeStatus = "incomplete";
  }
  const periodReadiness = readiness("period-driver-target-achievement", periodPosition, periodReason,
    periodStatus, refs, { from: result.periodFrom, to: result.periodTo });
  const lifetimeReadiness = readiness("lifetime-driver-target-achievement", lifetimePosition, lifetimeReason,
    lifetimeStatus, refs, { from: result.businessStartDate, to: result.periodTo });

  let passbook = result.passbook;
  if (lifetimeReadiness.status === "available" && fullCost.lifetime) {
    const revenueByDate = new Map<string, number>();
    for (const row of revenue) {
      if (row.verified) revenueByDate.set(row.date, (revenueByDate.get(row.date) ?? 0) +
        row.grossFarePaise + row.cancellationFeePaise);
    }
    const previousRefs = new Map<string, (typeof result.passbook.daily)[number]["sourceRefs"]>(
      result.passbook.daily.map(row => [row.date, row.sourceRefs] as const),
    );
    const manualRecoveryIds = new Set(result.recovery.daily.flatMap(row => [
      row.sourceId, ...(row.sourceRefs ?? []).map(ref => ref.sourceId),
    ]));
    passbook = buildPerformancePassbookV1({
      businessStartDate: result.businessStartDate,
      periodTo: result.periodTo,
      monthlyDriverTargetPaise: result.period.monthlyDriverTargetPaise!,
      daily: fullCost.lifetime.daily.map(row => ({
        date: row.date,
        profitPaise: (revenueByDate.get(row.date) ?? 0) - row.totalCostPaise,
        sourceRefs: (previousRefs.get(row.date) ?? []).filter(ref => !manualRecoveryIds.has(ref.sourceId)),
      })),
    });
  }

  const monthlyTargetPositions = periodReadiness.status === "available" && fullCost.period
    ? Object.freeze(fullCost.period.fullCostBreakeven.monthly.map(month => {
        const rows = result.daily.filter(row => row.date.startsWith(month.period + "-"));
        const monthFrom = rows[0]?.date;
        const monthTo = rows[rows.length - 1]?.date;
        const targetPaise = monthFrom && monthTo
          ? driverTargetForPeriodV1(result.period.monthlyDriverTargetPaise!, result.businessStartDate, monthFrom, monthTo) : 0;
        const revenuePaise = rows.reduce((sum, row) => sum + row.grossRevenuePaise, 0);
        return Object.freeze({
          month: month.period, revenuePaise, fullCostPaise: month.totalCostPaise!,
          targetPaise, positionPaise: revenuePaise - month.totalCostPaise! - targetPaise,
        });
      }))
    : undefined;

  const activeDrivingDayReadiness: CalculationComponentResultV1<number> =
    fullCost.period?.componentResults["active-driving-days"] ?? Object.freeze({
      componentId: "active-driving-days", status: "unavailable" as const,
      reason: fullCost.periodFailureReason ?? "Full-Cost active-working-day evidence is unavailable.",
      provenance: [], period: { from: result.periodFrom, to: result.periodTo },
    });

  return Object.freeze({
    ...result,
    period: Object.freeze({
      ...result.period, targetAchievementReadiness: periodReadiness,
      activeDrivingDayReadiness,
      ...(activeDrivingDayReadiness.status === "available" && fullCost.period
        ? {
            activeDrivingDayCount: activeDrivingDayReadiness.value,
            averageBusinessKmPerActiveDrivingDay: fullCost.period.averageBusinessKmPerActiveDrivingDay,
          } : {}),
      ...(monthlyTargetPositions ? { monthlyTargetPositions } : {}),
    }),
    lifetime: Object.freeze({
      ...result.lifetime,
      targetAchievementReadiness: lifetimeReadiness,
      ...(lifetimeReadiness.status === "available" ? { targetPositionPaise: lifetimeReadiness.value } : {}),
      ...(lifetimeReadiness.status !== "available" ? { targetPositionPaise: undefined } : {}),
    }),
    passbook,
  });
}
