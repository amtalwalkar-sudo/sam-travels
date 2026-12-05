import type { CalculationComponentResultV1, CalculationSourceRevisionV1 } from "./calculation-readiness-v1";

export type FullCostSharedPrerequisitesV1 = Readonly<{
  businessStartDate: CalculationComponentResultV1<string>;
  vehicleIdentity: CalculationComponentResultV1<string>;
  confirmedBusinessDistance: CalculationComponentResultV1<number>;
}>;

function validBusinessDate(value: string | undefined): value is string {
  if (!value || !/^\\d{4}-\\d{2}-\\d{2}$/.test(value)) return false;
  const time = Date.parse(value + "T00:00:00.000Z");
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value;
}

/** Builds the shared prerequisite results without substituting values for missing identities. */
export function buildFullCostSharedPrerequisitesV1(input: {
  businessStartDate?: string;
  businessStartDateSourceRef?: CalculationSourceRevisionV1;
  vehicleIdentity?: Readonly<{ vehicleId: string; vehicleRevision: number }>;
  confirmedBusinessDistance: CalculationComponentResultV1<number>;
}): FullCostSharedPrerequisitesV1 {
  const businessStartDate = validBusinessDate(input.businessStartDate) && input.businessStartDateSourceRef
    ? Object.freeze({
        componentId: "business-start-date", status: "available" as const,
        value: input.businessStartDate,
        provenance: [input.businessStartDateSourceRef],
      })
    : Object.freeze({
        componentId: "business-start-date", status: "unavailable" as const,
        reason: "A verified Business Start Date and its settings revision are required for canonical EMI and Compliance allocation.",
        provenance: [],
      });
  const identity = input.vehicleIdentity;
  const vehicleIdentity = identity && identity.vehicleId.trim() &&
      Number.isSafeInteger(identity.vehicleRevision) && identity.vehicleRevision > 0
    ? Object.freeze({
        componentId: "vehicle-identity", status: "available" as const,
        value: identity.vehicleId,
        provenance: [{ sourceId: identity.vehicleId, revision: identity.vehicleRevision }],
      })
    : Object.freeze({
        componentId: "vehicle-identity", status: "unavailable" as const,
        reason: "A single active operating vehicle identity and revision are required for Work distance, Fuel and Maintenance.",
        provenance: [],
      });
  return Object.freeze({
    businessStartDate, vehicleIdentity,
    confirmedBusinessDistance: input.confirmedBusinessDistance,
  });
}
