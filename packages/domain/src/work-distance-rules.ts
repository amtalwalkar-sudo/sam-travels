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


type WorkDistanceSourceEvent = {
  eventId?: unknown;
  committedAt?: unknown;
  command?: {
    workflowVersion?: unknown;
    eventType?: unknown;
    transitionAt?: unknown;
    odometer?: { readingKm?: unknown; businessKm?: unknown; personalKm?: unknown };
    rotation?: { boundaryAt?: unknown };
    driverContext?: { vehicleId?: unknown };
  };
};

/** Fail-closed reconciliation of saved daily projections against immutable Work events. */
export function validateWorkDailyDistanceProjections(records: readonly unknown[], sourceEvents: readonly unknown[]): void {
  const events = new Map<string, WorkDistanceSourceEvent>();
  for (const raw of sourceEvents) {
    if (!raw || typeof raw !== "object") continue;
    const event = raw as WorkDistanceSourceEvent;
    if (typeof event.eventId === "string") events.set(event.eventId, event);
  }
  const projectedEndEventIds = new Set<string>();
  const projectedShiftIds = new Set<string>();
  const dailyRows = records.filter((raw): raw is Record<string, unknown> =>
    !!raw && typeof raw === "object" && typeof (raw as Record<string, unknown>).id === "string" &&
    String((raw as Record<string, unknown>).id).startsWith("work:daily-business-km:"));
  for (const raw of dailyRows) {
    const id = String(raw.id);
    const envelope = raw as { data?: Record<string, unknown>; revision?: number };
    const data = envelope.data;
    if (!data || data.schemaVersion !== 1 || data.kind !== "daily_business_kilometres" ||
        typeof data.vehicleId !== "string" || typeof data.operationalDate !== "string" ||
        !Array.isArray(data.entries) || data.entries.length === 0 ||
        id !== "work:daily-business-km:" + encodeURIComponent(data.vehicleId) + ":" + data.operationalDate) {
      throw new Error("backup_work_daily_distance_record_invalid");
    }
    const entries = data.entries as Array<Record<string, unknown>>;
    const totals: DailyDistanceEntry[] = [];
    for (const rawEntry of entries) {
      if (!rawEntry || typeof rawEntry !== "object" || Array.isArray(rawEntry)) {
        throw new Error("backup_work_daily_distance_entry_invalid");
      }
      const entry = rawEntry as Record<string, unknown>;
      const shiftId = entry.shiftId;
      const startId = entry.shiftStartEventId;
      const endId = entry.shiftEndEventId;
      if (typeof shiftId !== "string" || shiftId !== startId || typeof endId !== "string" ||
          projectedShiftIds.has(shiftId) || projectedEndEventIds.has(endId)) {
        throw new Error("backup_work_daily_distance_identity_invalid");
      }
      const startEvent = events.get(startId);
      const endEvent = events.get(endId);
      const startCommand = startEvent?.command;
      const endCommand = endEvent?.command;
      if (!startEvent || !endEvent || startCommand?.workflowVersion !== 2 || endCommand?.workflowVersion !== 2 ||
          !["shift_start", "shift_rotate"].includes(String(startCommand.eventType)) ||
          !["shift_end", "shift_rotate"].includes(String(endCommand.eventType))) {
        throw new Error("backup_work_daily_distance_source_event_missing");
      }
      const startOdometer = startCommand.odometer?.readingKm;
      const endOdometer = endCommand.odometer?.readingKm;
      const businessKm = endCommand.odometer?.businessKm;
      const startAt = startCommand.eventType === "shift_rotate"
        ? startCommand.rotation?.boundaryAt : startCommand.transitionAt;
      const endAt = endCommand.eventType === "shift_rotate"
        ? endCommand.rotation?.boundaryAt : endCommand.transitionAt;
      const personalKm = startCommand.eventType === "shift_start"
        ? (startCommand.odometer?.personalKm ?? 0) : 0;
      const expectedBusinessKm = calculateShiftBusinessKm(
        typeof startOdometer === "number" ? startOdometer : undefined,
        typeof endOdometer === "number" ? endOdometer : -1,
        typeof businessKm === "number" ? businessKm : undefined,
      );
      const expectedAllocation = classifyDailyDistanceAllocation(
        data.operationalDate,
        typeof endCommand.transitionAt === "string" ? operationalDateForDistance(endCommand.transitionAt) : "",
        endCommand.eventType === "shift_rotate",
      );
      if (startAt !== entry.shiftStartedAt || endAt !== entry.shiftEndedAt ||
          startOdometer !== entry.startOdometerKm || endOdometer !== entry.endOdometerKm ||
          expectedBusinessKm === undefined || expectedBusinessKm !== entry.businessKm ||
          personalKm !== entry.personalKm || expectedAllocation !== entry.allocationStatus) {
        throw new Error("backup_work_daily_distance_source_mismatch");
      }
      if (startCommand.eventType === "shift_start" && startCommand.driverContext?.vehicleId !== data.vehicleId) {
        throw new Error("backup_work_daily_distance_vehicle_mismatch");
      }
      projectedShiftIds.add(shiftId);
      projectedEndEventIds.add(endId);
      totals.push({
        businessKm: Number(entry.businessKm),
        allocationStatus: entry.allocationStatus as DailyDistanceAllocationStatus,
      });
    }
    const reconciled = reconcileDailyDistanceEntries(totals);
    if (data.totalBusinessKm !== reconciled.totalBusinessKm ||
        data.unallocatedBusinessKm !== reconciled.unallocatedBusinessKm) {
      throw new Error("backup_work_daily_distance_total_mismatch");
    }
  }
  for (const event of events.values()) {
    const command = event.command;
    if (command?.workflowVersion === 2 && ["shift_end", "shift_rotate"].includes(String(command.eventType)) &&
        typeof event.eventId === "string" && !projectedEndEventIds.has(event.eventId)) {
      throw new Error("backup_work_daily_distance_projection_missing");
    }
  }
}

function operationalDateForDistance(instant: string): string {
  const parsed = Date.parse(instant);
  if (!Number.isFinite(parsed)) return "";
  const local = new Date(parsed + 330 * 60_000);
  let day = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate());
  if (local.getUTCHours() < 4) day -= 86_400_000;
  return new Date(day).toISOString().slice(0, 10);
}
