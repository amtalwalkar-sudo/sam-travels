import type { ExactRatioV1, FuelIntervalV1, FuelPurchaseV1 } from "./calculations";
import { calculateFuelIntervals } from "./calculations";

function safeAdd(left:number,right:number):number {
  const value=left+right;
  if(!Number.isSafeInteger(value)) throw new Error("business_expense_total_overflow");
  return value;
}
function ratio(numerator:bigint,denominator:bigint):ExactRatioV1 {
  if(numerator<0n||denominator<=0n) throw new Error("business_expense_ratio_invalid");
  return Object.freeze({numerator:numerator.toString(),denominator:denominator.toString()});
}

/** Work operational dates begin at 04:00 Asia/Kolkata, independently of Fuel calendar dates. */
function operationalDateFromInstant(instant: string): string {
  const timestamp = Date.parse(instant);
  if (!Number.isFinite(timestamp)) throw new Error("fuel_timestamp_invalid");
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date(timestamp));
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  const calendarDate = values.year + "-" + values.month + "-" + values.day;
  if (Number(values.hour) >= 4) return calendarDate;
  return new Date(Date.parse(calendarDate + "T00:00:00.000Z") - 86_400_000)
    .toISOString().slice(0, 10);
}
function nextOperationalDate(date: string): string {
  return new Date(Date.parse(date + "T00:00:00.000Z") + 86_400_000)
    .toISOString().slice(0, 10);
}

export type FuelCostRateHistoryEntryV1 = Readonly<{
  calculationVersion: "business-expenses.fuel-cost-rate-history.v1";
  effectiveFrom: string;
  completionBusinessDate: string;
  completionOperationalDate: string;
  costPaisePerKm: ExactRatioV1;
  cumulativeSpendPaise: number;
  cumulativeDistanceKm: number;
  intervalEndCheckpointIds: readonly string[];
  sourcePurchaseIds: readonly string[];
  sourceRevisions: readonly number[];
}>;

/** Rebuilds prospective weighted-average fuel cost rates from completed full-tank intervals. */
export function calculateFuelCostRateHistory(
  purchases: readonly FuelPurchaseV1[],
  intervals: readonly FuelIntervalV1[] = calculateFuelIntervals(purchases),
): readonly FuelCostRateHistoryEntryV1[] {
  const byId = new Map(purchases.map(item => [item.id, item]));
  const completed = intervals.filter(item => item.status === "available" && item.endCheckpointId &&
    Number.isSafeInteger(item.distanceKm) && item.distanceKm! > 0 &&
    Number.isSafeInteger(item.spendPaise) && item.spendPaise! > 0)
    .map(item => {
      const closing = byId.get(item.endCheckpointId!);
      if (!closing) throw new Error("fuel_interval_closing_checkpoint_missing");
      return { interval: item, closing, completionOperationalDate: operationalDateFromInstant(closing.occurredAt) };
    }).sort((a,b) => a.closing.occurredAt.localeCompare(b.closing.occurredAt) ||
      a.closing.id.localeCompare(b.closing.id));
  let spend = 0, distance = 0;
  const history: FuelCostRateHistoryEntryV1[] = [];
  for (let index = 0; index < completed.length;) {
    const completionDate = completed[index].completionOperationalDate;
    const sameDate = completed.filter(item => item.completionOperationalDate === completionDate);
    const endIds: string[] = [], sourceIds = new Set<string>(), revisions = new Map<string, number>();
    for (const item of sameDate) {
      spend = safeAdd(spend, item.interval.spendPaise!);
      distance = safeAdd(distance, item.interval.distanceKm!);
      endIds.push(item.closing.id);
      item.interval.sourcePurchaseIds.forEach((id, i) => {
        sourceIds.add(id);
        revisions.set(id, item.interval.sourceRevisions[i]);
      });
    }
    const lastClosing = sameDate[sameDate.length - 1].closing;
    history.push(Object.freeze({
      calculationVersion: "business-expenses.fuel-cost-rate-history.v1",
      effectiveFrom: nextOperationalDate(completionDate),
      completionBusinessDate: lastClosing.businessDate,
      completionOperationalDate: completionDate,
      costPaisePerKm: ratio(BigInt(spend), BigInt(distance)),
      cumulativeSpendPaise: spend,
      cumulativeDistanceKm: distance,
      intervalEndCheckpointIds: Object.freeze(endIds.sort()),
      sourcePurchaseIds: Object.freeze([...sourceIds].sort()),
      sourceRevisions: Object.freeze([...sourceIds].sort().map(id => revisions.get(id)!)),
    }));
    while (index < completed.length && completed[index].completionOperationalDate === completionDate) index++;
  }
  return Object.freeze(history);
}
