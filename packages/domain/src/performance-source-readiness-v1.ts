import type { CalculationComponentResultV1, CalculationSourceRevisionV1 } from "./calculation-readiness-v1";

/** Independently settled Performance source outcomes carried into domain and presentation. */
export type PerformanceSourceReadinessV1 = Readonly<{
  revenue: CalculationComponentResultV1<number>;
  fuel: CalculationComponentResultV1<number>;
  maintenance: CalculationComponentResultV1<number>;
  datedOperatingCosts: CalculationComponentResultV1<number>;
  emi: CalculationComponentResultV1<number>;
  compliance: CalculationComponentResultV1<number>;
  manualPreBusinessCosts: CalculationComponentResultV1<number>;
  sourceCompleteness: CalculationComponentResultV1<boolean>;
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

export function defaultPerformanceSourceReadinessV1(input: {
  revenuePaise: number; fuelPaise: number; maintenancePaise: number; datedOperatingCostsPaise: number; emiPaise: number; compliancePaise: number;
  manualPreBusinessCostsPaise: number; driverTargetPaise: number; complete: boolean;
  provenance: readonly CalculationSourceRevisionV1[]; period: Readonly<{ from: string; to: string }>;
}): PerformanceSourceReadinessV1 {
  const { provenance, period } = input;
  const available = (componentId: string, value: number) => ({
    componentId, status: "available" as const, value, provenance, period,
  });
  return Object.freeze({
    revenue: available("revenue", input.revenuePaise),
    fuel: available("fuel", input.fuelPaise),
    maintenance: available("maintenance", input.maintenancePaise),
    datedOperatingCosts: available("dated-operating-costs", input.datedOperatingCostsPaise),
    emi: available("emi", input.emiPaise),
    compliance: available("compliance", input.compliancePaise),
    manualPreBusinessCosts: available("manual-pre-business-costs", input.manualPreBusinessCostsPaise),
    sourceCompleteness: input.complete
      ? { componentId: "source-completeness", status: "available" as const, value: true, provenance, period }
      : { componentId: "source-completeness", status: "incomplete" as const,
          reason: "One or more source completeness checks require review.", provenance, period },
    driverTarget: available("driver-target", input.driverTargetPaise),
  });
}
