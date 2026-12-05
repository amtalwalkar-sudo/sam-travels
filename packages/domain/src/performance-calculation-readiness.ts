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
