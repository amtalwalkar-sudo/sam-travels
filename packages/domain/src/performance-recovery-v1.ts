import type { PerformanceSourceRefV1 } from "./performance-calculation-v1";

export type PerformancePreBusinessRecoveryDailyV1 = Readonly<{
  date: string;
  amountPaise: number;
  sourceId: string;
  revision: number;
  origin: "manual";
  note: string;
  scheduleVersion?: number;
  sourceRefs?: readonly PerformanceSourceRefV1[];
}>;

export type PerformanceRecoveryV1 = Readonly<{
  from: string;
  toExclusive: string;
  totalPaise: number;
  daily: readonly PerformancePreBusinessRecoveryDailyV1[];
}>;

/** Validates and presents the canonical Business Start Date recovery rows without reallocating them. */
export function buildPerformanceRecoveryFromCanonicalDailyV1(
  from: string,
  toExclusive: string,
  rows: readonly PerformancePreBusinessRecoveryDailyV1[],
): PerformanceRecoveryV1 {
  const validDate = (value: string) => /^\\d{4}-\\d{2}-\\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value + "T00:00:00.000Z")) &&
    new Date(value + "T00:00:00.000Z").toISOString().slice(0, 10) === value;
  if (!validDate(from) || !validDate(toExclusive) || toExclusive <= from) {
    throw new Error("performance_recovery_window_invalid");
  }
  const daily = [...rows].sort((left, right) =>
    left.date.localeCompare(right.date) || left.sourceId.localeCompare(right.sourceId));
  const seen = new Set<string>();
  let totalPaise = 0;
  for (const row of daily) {
    if (!validDate(row.date) || row.date < from || row.date >= toExclusive ||
        !Number.isSafeInteger(row.amountPaise) || row.amountPaise < 0 ||
        !row.sourceId.trim() || !Number.isSafeInteger(row.revision) || row.revision < 1 || row.origin !== "manual" ||
        typeof row.note !== "string" || !row.note.trim()) {
      throw new Error("performance_recovery_daily_source_invalid");
    }
    const key = row.sourceId + ":" + row.date;
    if (seen.has(key)) throw new Error("performance_recovery_daily_duplicate");
    seen.add(key);
    for (const ref of row.sourceRefs ?? []) {
      if (!ref.sourceId.trim() || !Number.isSafeInteger(ref.revision) || ref.revision < 1 ||
          (ref.scheduleVersion !== undefined && (!Number.isSafeInteger(ref.scheduleVersion) || ref.scheduleVersion < 1))) {
        throw new Error("performance_source_provenance_invalid");
      }
    }
    totalPaise += row.amountPaise;
    if (!Number.isSafeInteger(totalPaise)) throw new Error("performance_recovery_amount_overflow");
  }
  return Object.freeze({ from, toExclusive, totalPaise, daily: Object.freeze(daily.map(row => Object.freeze({ ...row }))) });
}
