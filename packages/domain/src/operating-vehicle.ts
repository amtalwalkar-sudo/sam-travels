import type { RecordEnvelope } from "../../core/src/types";
import { normalizeVehicleRegistrationNumber } from "./vehicle-identity";

const VEHICLE_PREFIX = "feature:vehicle:";

export type OperatingVehicleV1 = Readonly<{
  schemaVersion: 1;
  vehicleId: string;
  vehicleRevision: number;
}>;

function dataOf(record: RecordEnvelope<unknown>): Record<string, unknown> {
  if (!record.data || typeof record.data !== "object" || Array.isArray(record.data)) {
    throw new Error("operating_configuration_record_invalid");
  }
  return record.data as Record<string, unknown>;
}

/** Resolves the single active business Vehicle without requiring Work Driver selection or assignment. */
export function resolveOperatingVehicle(records: readonly RecordEnvelope<unknown>[]): OperatingVehicleV1 {
  const liveRecords = records.filter(record => !record.deletedAt);
  const activeVehicles: Array<{ record: RecordEnvelope<unknown>; data: Record<string, unknown> }> = [];
  for (const record of liveRecords.filter(item => item.id.startsWith(VEHICLE_PREFIX))) {
    const data = dataOf(record);
    if (data.lifecycleState !== "active" && data.lifecycleState !== "inactive" && data.lifecycleState !== "sold") {
      throw new Error("operating_vehicle_invalid");
    }
    if (data.lifecycleState === "active") {
      const expectedKeys = ["fuelType", "lifecycleState", "make", "model", "ownership", "registrationNumber", "schemaVersion", "vehicleType", "yearOfManufacture"];
      let registration = "";
      try {
        if (typeof data.registrationNumber === "string") registration = normalizeVehicleRegistrationNumber(data.registrationNumber);
      } catch { throw new Error("operating_vehicle_invalid"); }
      if (Object.keys(data).sort().join(",") !== expectedKeys.sort().join(",") || data.schemaVersion !== 1 ||
          typeof data.registrationNumber !== "string" || data.registrationNumber !== registration ||
          record.id !== VEHICLE_PREFIX + registration ||
          !["make", "model", "vehicleType", "fuelType", "ownership"].every(key => typeof data[key] === "string" && (data[key] as string).trim()) ||
          !Number.isSafeInteger(data.yearOfManufacture) || (data.yearOfManufacture as number) < 1) {
        throw new Error("operating_vehicle_invalid");
      }
      activeVehicles.push({ record, data });
    }
  }
  if (activeVehicles.length === 0) throw new Error("operating_vehicle_missing");
  if (activeVehicles.length !== 1) throw new Error("operating_vehicle_ambiguous");
  const vehicle = activeVehicles[0];
  return Object.freeze({ schemaVersion: 1, vehicleId: vehicle.record.id, vehicleRevision: vehicle.record.revision });
}
