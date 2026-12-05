import type { CalculationComponentResultV1, CalculationPeriodV1, CalculationSourceRevisionV1 } from "./calculation-readiness-v1";

export function performanceProfitReadinessV1(
  componentId: string,
  value: number,
  reason: string | undefined,
  provenance: readonly CalculationSourceRevisionV1[],
  period: CalculationPeriodV1,
  unavailableStatus: "incomplete" | "unavailable" = "unavailable",
): CalculationComponentResultV1<number> {
  return Object.freeze(reason
    ? { componentId, status: unavailableStatus, reason, provenance, period }
    : { componentId, status: "available", value, provenance, period });
}

export function performanceProfitReadinessSetV1(input: {
  completeness: readonly Readonly<{ source: string; status: string; detail?: string }>[];
  sourceRefs: readonly Readonly<{ sourceId: string; revision: number }>[];
  periodFrom: string; periodTo: string; periodProfitPaise: number; lifetimeProfitPaise: number;
  periodTargetPaise: number; lifetimeTargetPaise: number;
}) {
  const unavailable = input.completeness.filter(item => item.status !== "complete");
  const reason = unavailable.length
    ? "Actual profit is withheld because required source data is incomplete: " +
      unavailable.map(item => item.source + (item.detail ? " (" + item.detail + ")" : "")).join("; ")
    : undefined;
  const provenance = Object.freeze(input.sourceRefs.map(ref => Object.freeze({ sourceId: ref.sourceId, revision: ref.revision })));
  const period = Object.freeze({ from: input.periodFrom, to: input.periodTo });
  return Object.freeze({
    periodProfitReadiness: performanceProfitReadinessV1("period-profit-loss", input.periodProfitPaise, reason, provenance, period),
    lifetimeProfitReadiness: performanceProfitReadinessV1("lifetime-profit-loss", input.lifetimeProfitPaise, reason, provenance, period),
    targetAchievementReadiness: performanceProfitReadinessV1("period-driver-target-achievement", 0,
      "Driver Target achievement is withheld until confirmed breakeven and active-working-day dependencies are integrated.", provenance, period),
    lifetimeTargetAchievementReadiness: performanceProfitReadinessV1("lifetime-driver-target-achievement", 0,
      "Lifetime Driver Target achievement is withheld until lifetime breakeven and active-working-day dependencies are integrated.", provenance, period),
  });
}
