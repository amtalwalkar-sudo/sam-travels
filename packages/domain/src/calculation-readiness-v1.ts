/**
 * Shared calculation readiness and dependency contract.
 *
 * This module is platform-neutral. It defines result semantics and the
 * calculation dependency graph; adapters remain responsible for loading and
 * validating coherent source snapshots before constructing component results.
 */
export const CALCULATION_READINESS_STATUSES_V1 = [
  "available",
  "building",
  "incomplete",
  "unavailable",
  "not_applicable",
] as const;

export type CalculationReadinessStatusV1 =
  (typeof CALCULATION_READINESS_STATUSES_V1)[number];

export type CalculationSourceRevisionV1 = Readonly<{
  sourceId: string;
  revision: number;
}>;

export type CalculationPeriodV1 = Readonly<{
  from: string;
  to: string;
}>;

export type CalculationComponentResultV1<T> = Readonly<{
  componentId: string;
  status: CalculationReadinessStatusV1;
  /** Present only when the component has an established value (zero is valid). */
  value?: T;
  currency?: "INR";
  period?: CalculationPeriodV1;
  effectiveFrom?: string;
  effectiveTo?: string;
  provenance: readonly CalculationSourceRevisionV1[];
  /** Required for building/incomplete/unavailable; explains the withheld result. */
  reason?: string;
  /** Downstream component IDs that must be reconsidered when this result changes. */
  invalidates?: readonly string[];
}>;

export type CalculationDependencyNodeV1 = Readonly<{
  /** Stable calculation component identifier. */
  id: string;
  /** Authoritative source categories required as one coherent dependency bundle. */
  sourceDependencies: readonly string[];
  /** Upstream calculation components required to establish this component. */
  calculationDependencies: readonly string[];
}>;

/**
 * This graph records logical dependencies, not current implementation call
 * structure. In particular, source categories are not coupled merely because
 * an adapter currently reads them together.
 */
export const CALCULATION_DEPENDENCY_GRAPH_V1: readonly CalculationDependencyNodeV1[] =
  Object.freeze([
    { id: "revenue", sourceDependencies: ["submitted-trip-financials", "trip-financial-corrections", "historical-trip-backfills"], calculationDependencies: [] },
    { id: "platform-fees", sourceDependencies: ["business-expense-entries", "business-expense-daily-projection", "business-expense-corrections"], calculationDependencies: [] },
    { id: "paid-challans", sourceDependencies: ["business-expense-entries", "business-expense-daily-projection", "business-expense-corrections"], calculationDependencies: [] },
    { id: "miscellaneous-expenses", sourceDependencies: ["business-expense-entries", "business-expense-daily-projection", "business-expense-corrections"], calculationDependencies: [] },
    { id: "fuel", sourceDependencies: ["fuel-purchases", "fuel-rate-history", "confirmed-business-distance", "fuel-corrections", "distance-corrections"], calculationDependencies: [] },
    { id: "maintenance", sourceDependencies: ["maintenance-daily-accruals", "maintenance-rate-history", "confirmed-business-distance", "distance-corrections"], calculationDependencies: [] },
    { id: "emi", sourceDependencies: ["loan-records", "loan-payment-records", "loan-prepayment-history", "loan-settlement-records", "business-start-date"], calculationDependencies: [] },
    { id: "compliance", sourceDependencies: ["compliance-records", "compliance-corrections", "business-start-date"], calculationDependencies: [] },
    { id: "active-driving-days", sourceDependencies: ["work-shift-records", "daily-distance-records", "submitted-trip-financials", "cancellation-closeouts"], calculationDependencies: [] },
    { id: "operating-costs", sourceDependencies: [], calculationDependencies: ["platform-fees", "miscellaneous-expenses", "fuel", "maintenance", "emi", "compliance"] },
    { id: "full-costs", sourceDependencies: [], calculationDependencies: ["operating-costs", "paid-challans"] },
    { id: "operating-breakeven", sourceDependencies: [], calculationDependencies: ["operating-costs", "active-driving-days"] },
    { id: "full-cost-breakeven", sourceDependencies: [], calculationDependencies: ["full-costs", "active-driving-days"] },
    { id: "profit-loss", sourceDependencies: [], calculationDependencies: ["revenue", "full-costs"] },
    { id: "driver-target-threshold", sourceDependencies: ["driver-target-setting"], calculationDependencies: ["full-cost-breakeven", "active-driving-days"] },
    { id: "driver-target-achievement", sourceDependencies: [], calculationDependencies: ["revenue", "driver-target-threshold"] },
  ] satisfies readonly CalculationDependencyNodeV1[]);

const GRAPH_BY_ID = new Map(CALCULATION_DEPENDENCY_GRAPH_V1.map(node => [node.id, node]));

/** Validates the status/value invariant at component boundaries. */
export function assertCalculationComponentResultV1<T>(
  result: CalculationComponentResultV1<T>,
): CalculationComponentResultV1<T> {
  if (!result.componentId.trim()) throw new Error("calculation_component_id_invalid");
  if (!CALCULATION_READINESS_STATUSES_V1.includes(result.status)) {
    throw new Error("calculation_status_invalid");
  }
  if (result.status === "available" && !("value" in result)) {
    throw new Error("calculation_available_value_missing");
  }
  if (result.status !== "available" && result.status !== "not_applicable" && !result.reason?.trim()) {
    throw new Error("calculation_withheld_reason_missing");
  }
  if (result.status !== "available" && "value" in result) {
    throw new Error("calculation_withheld_value_forbidden");
  }
  if (result.provenance.some(ref => !ref.sourceId.trim() || !Number.isSafeInteger(ref.revision) || ref.revision < 1)) {
    throw new Error("calculation_provenance_invalid");
  }
  if (result.period && (result.period.from > result.period.to)) {
    throw new Error("calculation_period_invalid");
  }
  return Object.freeze({
    ...result,
    provenance: Object.freeze(result.provenance.map(ref => Object.freeze({ ...ref }))),
    ...(result.invalidates ? { invalidates: Object.freeze([...result.invalidates]) } : {}),
  });
}

/**
 * Returns all calculation components affected by changed source categories.
 * The result is deterministic and includes transitive downstream consumers.
 */
export function affectedCalculationComponentsV1(
  changedSourceDependencies: readonly string[],
  graph: readonly CalculationDependencyNodeV1[] = CALCULATION_DEPENDENCY_GRAPH_V1,
): readonly string[] {
  const affected = new Set<string>();
  const changed = new Set(changedSourceDependencies);
  for (const node of graph) {
    if (node.sourceDependencies.some(source => changed.has(source))) affected.add(node.id);
  }
  let expanded = true;
  while (expanded) {
    expanded = false;
    for (const node of graph) {
      if (!affected.has(node.id) && node.calculationDependencies.some(id => affected.has(id))) {
        affected.add(node.id);
        expanded = true;
      }
    }
  }
  return Object.freeze([...affected].sort());
}

/** Rejects malformed graphs early in tests and adapter wiring. */
export function validateCalculationDependencyGraphV1(
  graph: readonly CalculationDependencyNodeV1[] = CALCULATION_DEPENDENCY_GRAPH_V1,
): void {
  const ids = new Set<string>();
  for (const node of graph) {
    if (!node.id.trim() || ids.has(node.id)) throw new Error("calculation_dependency_id_invalid");
    ids.add(node.id);
  }
  for (const node of graph) {
    if (node.calculationDependencies.some(id => !ids.has(id))) {
      throw new Error("calculation_dependency_reference_invalid");
    }
  }
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const visit = (id: string): void => {
    if (visiting.has(id)) throw new Error("calculation_dependency_cycle");
    if (visited.has(id)) return;
    visiting.add(id);
    for (const dependency of graph.find(node => node.id === id)!.calculationDependencies) visit(dependency);
    visiting.delete(id);
    visited.add(id);
  };
  for (const id of ids) visit(id);
}

validateCalculationDependencyGraphV1();
