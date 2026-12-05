import type { CalculationComponentResultV1, CalculationSourceRevisionV1 } from "./calculation-readiness-v1";

/** Independently settled Performance source outcomes carried into domain and presentation. */
export type PerformanceSourceReadinessV1 = Readonly<{
  revenue: CalculationComponentResultV1<number>;
  operatingCosts: CalculationComponentResultV1<number>;
  emi: CalculationComponentResultV1<number>;
  compliance: CalculationComponentResultV1<number>;
  manualPreBusinessCosts: CalculationComponentResultV1<number>;
  sourceCompleteness: CalculationComponentResultV1<number>;
  driverTarget: CalculationComponentResultV1<number>;
}>;

export function performanceSourceResultV1(
  componentId: string,
  value: number | undefined,
  reason: string | undefined,
  provenance: readonly CalculationSourceRevisionV1[],
  period: Readonly<{ from: string; to: string }>,
): CalculationComponentResultV1<number> {
  if (value !== undefined) {
    if (!Number.isSafeInteger(value) || value < 0) throw new Error("performance_component_amount_invalid");
    return Object.freeze({ componentId, status: "available", value, provenance, period });
  }
  return Object.freeze({
    componentId, status: "unavailable",
    reason: reason?.trim() || "The source could not be read.",
    provenance, period,
  });
}
