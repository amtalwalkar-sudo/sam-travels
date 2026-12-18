export type FuelHistoricalShiftSegmentV1 = Readonly<{
  shiftId?: string;
  shiftStartEventId?: string;
  shiftEndEventId?: string;
  shiftStartedAt?: string;
  shiftEndedAt?: string;
  startOdometerKm?: number;
  endOdometerKm?: number;
  businessKm: number;
  allocationStatus: string;
}>;

export type FuelHistoricalDailyAllocationV1 = Readonly<{
  businessKm: number;
  fuelCostPaise: number;
  complete: boolean;
  reason?: string;
  sourcePurchaseIds: readonly string[];
  sourcePurchaseRevisions: readonly number[];
  shiftIds: readonly string[];
  shiftEventIds: readonly string[];
}>;

type FuelPurchaseSnapshot = Readonly<{ id: string; revision: number; kind: "fuel_purchase"; vehicleId: string; occurredAt: string; odometerKm: number; partialRefill: boolean }> ;
type FuelIntervalSnapshot = Readonly<{ status: string; endCheckpointId?: string; startCheckpointId: string; distanceKm?: number; spendPaise?: number; sourcePurchaseIds: readonly string[]; sourceRevisions: readonly number[] }>;
type PurchaseEnvelope = Readonly<{ id: string; revision: number; data: FuelPurchaseSnapshot }>;
type DailyDistance = Readonly<{
  date: string;
  complete: boolean;
  businessKm: number;
  entries: readonly FuelHistoricalShiftSegmentV1[];
}>;

function safeAdd(a: number, b: number): number {
  const result = a + b;
  if (!Number.isSafeInteger(result)) throw new Error("fuel_historical_allocation_overflow");
  return result;
}
function amountForKm(km: number, spend: number, distance: number): number {
  if (!Number.isSafeInteger(km) || km < 0 || !Number.isSafeInteger(spend) ||
      spend < 0 || !Number.isSafeInteger(distance) || distance <= 0) {
    throw new Error("fuel_historical_allocation_ratio_invalid");
  }
  const value = (BigInt(km) * BigInt(spend) * 2n + BigInt(distance)) /
    (2n * BigInt(distance));
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error("fuel_historical_allocation_overflow");
  return Number(value);
}

/**
 * Rebuilds historical daily Fuel cost from completed full-to-full intervals.
 * Odometer intersections allocate only confirmed business distance; personal
 * gaps and incomplete Work contributions are never included.
 */
export function projectFuelHistoricalDailyAllocationsV1(input: {
  purchases: readonly PurchaseEnvelope[];
  intervals: readonly FuelIntervalSnapshot[];
  dailyDistances: readonly DailyDistance[];
}): ReadonlyMap<string, FuelHistoricalDailyAllocationV1> {
  const purchaseById = new Map(input.purchases.map(item => [item.id, item]));
  const mutable = new Map<string, {
    businessKm: number; coveredKm: number; fuelCostPaise: number;
    purchaseRevisions: Map<string, number>; shiftIds: Set<string>; eventIds: Set<string>;
    issue?: string;
  }>();
  const ensure = (date: string) => {
    let row = mutable.get(date);
    if (!row) {
      row = { businessKm: 0, coveredKm: 0, fuelCostPaise: 0,
        purchaseRevisions: new Map(), shiftIds: new Set(), eventIds: new Set() };
      mutable.set(date, row);
    }
    return row;
  };
  const completed = input.intervals.filter(item => item.status === "available" &&
    item.endCheckpointId && item.distanceKm && item.spendPaise);

  // One-time bootstrap: use the first completed interval's measured average
  // only for confirmed business kilometres completed before the first Fuel record.
  // A shift crossing the first-purchase instant is intentionally not split because
  // this source model has no authoritative intra-shift odometer timestamp.
  const firstPurchase = [...input.purchases].sort((a, b) =>
    a.data.occurredAt.localeCompare(b.data.occurredAt) || a.id.localeCompare(b.id))[0];
  const bootstrapInterval = completed.map(interval => ({
    interval, opening: purchaseById.get(interval.startCheckpointId),
  })).filter(item => item.opening && firstPurchase &&
    Date.parse(item.opening.data.occurredAt) >= Date.parse(firstPurchase.data.occurredAt))
    .sort((a, b) => a.opening!.data.occurredAt.localeCompare(b.opening!.data.occurredAt))[0]?.interval;

  if (firstPurchase && bootstrapInterval?.distanceKm && bootstrapInterval.spendPaise) {
    for (const daily of input.dailyDistances) {
      if (!daily.complete) continue;
      for (const shift of daily.entries) {
        if (typeof shift.shiftStartedAt !== "string" || typeof shift.shiftEndedAt !== "string" ||
            !Number.isFinite(Date.parse(shift.shiftStartedAt)) ||
            !Number.isFinite(Date.parse(shift.shiftEndedAt)) ||
            Date.parse(shift.shiftStartedAt) >= Date.parse(shift.shiftEndedAt) ||
            Date.parse(shift.shiftEndedAt) >= Date.parse(firstPurchase.data.occurredAt) ||
            shift.allocationStatus !== "allocated" ||
            typeof shift.shiftId !== "string" || !shift.shiftId ||
            typeof shift.shiftStartEventId !== "string" || typeof shift.shiftEndEventId !== "string" ||
            !Number.isSafeInteger(shift.startOdometerKm) || !Number.isSafeInteger(shift.endOdometerKm) ||
            !Number.isSafeInteger(shift.businessKm) || shift.businessKm < 0 ||
            shift.endOdometerKm! - shift.startOdometerKm! !== shift.businessKm ||
            shift.endOdometerKm! > firstPurchase.data.odometerKm) continue;
        if (shift.businessKm === 0) continue;
        const row = ensure(daily.date);
        row.businessKm = safeAdd(row.businessKm, shift.businessKm);
        row.coveredKm = safeAdd(row.coveredKm, shift.businessKm);
        row.fuelCostPaise = safeAdd(row.fuelCostPaise,
          amountForKm(shift.businessKm, bootstrapInterval.spendPaise, bootstrapInterval.distanceKm));
        row.shiftIds.add(shift.shiftId);
        row.eventIds.add(shift.shiftStartEventId);
        row.eventIds.add(shift.shiftEndEventId);
        row.purchaseRevisions.set(firstPurchase.id, firstPurchase.revision);
        bootstrapInterval.sourcePurchaseIds.forEach((id, index) => {
          const purchase = purchaseById.get(id);
          if (purchase) row.purchaseRevisions.set(id,
            bootstrapInterval.sourceRevisions[index] ?? purchase.revision);
        });
      }
    }
  }

  for (const interval of completed) {
    const opening = purchaseById.get(interval.startCheckpointId);
    const closing = purchaseById.get(interval.endCheckpointId!);
    if (!opening || !closing || opening.data.partialRefill || closing.data.partialRefill ||
        Date.parse(opening.data.occurredAt) >= Date.parse(closing.data.occurredAt) ||
        closing.data.odometerKm <= opening.data.odometerKm ||
        closing.data.odometerKm - opening.data.odometerKm !== interval.distanceKm) {
      throw new Error("fuel_historical_interval_checkpoint_evidence_invalid");
    }
    for (const id of interval.sourcePurchaseIds) {
      if (!purchaseById.has(id)) throw new Error("fuel_historical_interval_purchase_missing");
    }
    for (const daily of input.dailyDistances) {
      if (!daily.complete) continue;
      for (const shift of daily.entries) {
        if (typeof shift.shiftStartedAt !== "string" || typeof shift.shiftEndedAt !== "string" ||
            !Number.isFinite(Date.parse(shift.shiftStartedAt)) ||
            !Number.isFinite(Date.parse(shift.shiftEndedAt)) ||
            Date.parse(shift.shiftStartedAt) >= Date.parse(shift.shiftEndedAt) ||
            Date.parse(shift.shiftStartedAt) >= Date.parse(closing.data.occurredAt) ||
            Date.parse(shift.shiftEndedAt) <= Date.parse(opening.data.occurredAt)) continue;
        const row = ensure(daily.date);
        if (shift.allocationStatus !== "allocated" ||
            typeof shift.shiftId !== "string" || !shift.shiftId ||
            typeof shift.shiftStartEventId !== "string" || typeof shift.shiftEndEventId !== "string" ||
            !Number.isSafeInteger(shift.startOdometerKm) || !Number.isSafeInteger(shift.endOdometerKm) ||
            !Number.isSafeInteger(shift.businessKm) || shift.businessKm < 0 ||
            shift.endOdometerKm! - shift.startOdometerKm! !== shift.businessKm) continue;
        const overlapStart = Math.max(shift.startOdometerKm!, opening.data.odometerKm);
        const overlapEnd = Math.min(shift.endOdometerKm!, closing.data.odometerKm);
        const overlapKm = Math.max(0, overlapEnd - overlapStart);
        if (overlapKm === 0) continue;
        row.businessKm = safeAdd(row.businessKm, overlapKm);
        row.coveredKm = safeAdd(row.coveredKm, overlapKm);
        row.fuelCostPaise = safeAdd(row.fuelCostPaise,
          amountForKm(overlapKm, interval.spendPaise!, interval.distanceKm!));
        row.shiftIds.add(shift.shiftId);
        row.eventIds.add(shift.shiftStartEventId!);
        row.eventIds.add(shift.shiftEndEventId!);
        interval.sourcePurchaseIds.forEach((id, index) => {
          const purchase = purchaseById.get(id)!;
          row.purchaseRevisions.set(id, interval.sourceRevisions[index] ?? purchase.revision);
        });
      }
    }
  }
  const output = new Map<string, FuelHistoricalDailyAllocationV1>();
  for (const daily of input.dailyDistances) {
    const row = mutable.get(daily.date);
    if (!row || !daily.complete || daily.businessKm === 0) continue;
    const covered = row?.coveredKm ?? 0;
    const complete = covered === daily.businessKm;
    output.set(daily.date, Object.freeze({
      businessKm: complete ? covered : 0,
      fuelCostPaise: complete ? row!.fuelCostPaise : 0,
      complete,
      ...(complete ? {} : { reason: covered > daily.businessKm
        ? "Overlapping Fuel intervals double-cover confirmed Work kilometres"
        : "Completed Fuel interval evidence does not cover all confirmed business kilometres for this operational date" }),
      sourcePurchaseIds: Object.freeze([...(row?.purchaseRevisions.keys() ?? [])].sort()),
      sourcePurchaseRevisions: Object.freeze([...(row?.purchaseRevisions.entries() ?? [])]
        .sort(([a], [b]) => a.localeCompare(b)).map(([, revision]) => revision)),
      shiftIds: Object.freeze([...(row?.shiftIds ?? [])].sort()),
      shiftEventIds: Object.freeze([...(row?.eventIds ?? [])].sort()),
    }));
  }
  return output;
}
