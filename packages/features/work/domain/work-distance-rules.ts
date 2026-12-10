export type DailyDistanceAllocationStatus = "allocated" | "awaiting_operational_boundary";
export type DailyDistanceEntry = Readonly<{ businessKm: number; allocationStatus: DailyDistanceAllocationStatus }>;
export type DailyDistanceTotals = Readonly<{
  totalBusinessKm: number;
  unallocatedBusinessKm: number;
  fullyAllocated: boolean;
}>;

/** Pure Work/Shift odometer rules. Persistence and event orchestration remain platform-specific. */
export function isValidShiftStartOdometer(
  previousConfirmedKm: number | undefined,
  readingKm: number,
  providedPreviousConfirmedKm: number | undefined,
  providedPersonalKm: number | undefined,
): boolean {
  if (!Number.isSafeInteger(readingKm) || readingKm < 0) return false;
  if (previousConfirmedKm === undefined) {
    return providedPreviousConfirmedKm === undefined && providedPersonalKm === undefined;
  }
  if (!Number.isSafeInteger(previousConfirmedKm) || previousConfirmedKm < 0 || readingKm < previousConfirmedKm) return false;
  return providedPreviousConfirmedKm === previousConfirmedKm &&
    providedPersonalKm === readingKm - previousConfirmedKm;
}

export function calculateShiftBusinessKm(
  startOdometerKm: number | undefined,
  endOdometerKm: number,
  providedBusinessKm: number | undefined,
): number | undefined {
  if (!Number.isSafeInteger(startOdometerKm) || (startOdometerKm as number) < 0 ||
      !Number.isSafeInteger(endOdometerKm) || endOdometerKm < (startOdometerKm as number)) return undefined;
  const businessKm = endOdometerKm - (startOdometerKm as number);
  return providedBusinessKm === businessKm ? businessKm : undefined;
}

export function classifyDailyDistanceAllocation(
  startOperationalDate: string,
  endOperationalDate: string,
  confirmedRotation: boolean,
): DailyDistanceAllocationStatus {
  return confirmedRotation || startOperationalDate === endOperationalDate
    ? "allocated"
    : "awaiting_operational_boundary";
}

export function reconcileDailyDistanceEntries(entries: readonly DailyDistanceEntry[]): DailyDistanceTotals {
  let totalBusinessKm = 0;
  let unallocatedBusinessKm = 0;
  let hasUnallocatedEntries = false;
  for (const entry of entries) {
    if (!Number.isSafeInteger(entry.businessKm) || entry.businessKm < 0) {
      throw new Error("daily_business_km_entry_invalid");
    }
    if (entry.allocationStatus === "allocated") totalBusinessKm += entry.businessKm;
    else if (entry.allocationStatus === "awaiting_operational_boundary") {
      hasUnallocatedEntries = true;
      unallocatedBusinessKm += entry.businessKm;
    }
    else throw new Error("daily_business_km_allocation_status_invalid");
    if (!Number.isSafeInteger(totalBusinessKm) || !Number.isSafeInteger(unallocatedBusinessKm)) {
      throw new Error("daily_business_km_total_out_of_range");
    }
  }
  return { totalBusinessKm, unallocatedBusinessKm, fullyAllocated: !hasUnallocatedEntries && unallocatedBusinessKm === 0 };
}
