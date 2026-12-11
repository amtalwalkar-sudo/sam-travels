import type { BreakevenCostKindV1, BreakevenDailyResultV1 } from "./full-cost-breakeven";
import type { CalculationReadinessStatusV1 } from "./calculation-readiness-v1";

export type BreakevenOutputSummaryV1 = Readonly<{
  status: "complete" | "incomplete" | "unavailable";
  /** Verified component subtotal; never labelled as a complete breakeven. */
  verifiedSubtotalPaise: number;
  /** Present only when every component required by this output is available. */
  totalCostPaise?: number;
  daily: readonly Readonly<{ date: string; verifiedSubtotalPaise: number; totalCostPaise?: number; complete: boolean }>[];
  weekly: readonly Readonly<{ period: string; from: string; to: string; verifiedSubtotalPaise: number; totalCostPaise?: number; complete: boolean }>[];
  monthly: readonly Readonly<{ period: string; from: string; to: string; verifiedSubtotalPaise: number; totalCostPaise?: number; complete: boolean }>[];
  yearly: readonly Readonly<{ period: string; from: string; to: string; verifiedSubtotalPaise: number; totalCostPaise?: number; complete: boolean }>[];
  withheldReasons: readonly string[];
}>;
const DAY_MS = 86_400_000, DATE = /^\d{4}-\d{2}-\d{2}$/;
export function assertBreakevenDate(value: string): void {
  if (!DATE.test(value) || !Number.isFinite(Date.parse(value + "T00:00:00Z")) ||
      new Date(Date.parse(value + "T00:00:00Z")).toISOString().slice(0,10) !== value) {
    throw new Error("breakeven_date_invalid");
  }
}
export function breakevenDays(from: string, to: string): string[] {
  assertBreakevenDate(from); assertBreakevenDate(to);
  const start = Date.parse(from + "T00:00:00Z"), end = Date.parse(to + "T00:00:00Z");
  if (end < start) throw new Error("breakeven_period_invalid");
  const count = (end - start) / DAY_MS + 1;
  if (!Number.isSafeInteger(count) || count > 36600) throw new Error("breakeven_period_too_large");
  return Array.from({ length: count }, (_, i) => new Date(start + i * DAY_MS).toISOString().slice(0,10));
}

type ComponentState = Readonly<{ componentId: string; status: CalculationReadinessStatusV1; reason?: string }>;
type ComponentStates = Readonly<Record<string, ComponentState>>;
function safeAdd(a: number, b: number): number {
  const sum = a + b;
  if (!Number.isSafeInteger(sum)) throw new Error("breakeven_amount_overflow");
  return sum;
}

export function composeBreakevenOutputSummariesV1(input: {
  daily: readonly BreakevenDailyResultV1[];
  componentResults: ComponentStates;
  sharedPrerequisites: Readonly<Record<string, ComponentState>>;
}): Readonly<{ operatingBreakeven: BreakevenOutputSummaryV1; fullCostBreakeven: BreakevenOutputSummaryV1 }> {
  const { daily, componentResults, sharedPrerequisites } = input;
  const outputSummary = (includeChallans: boolean): BreakevenOutputSummaryV1 => {
    const requiredIds = ["fuel", "maintenance", "platform-fees", "miscellaneous-expenses", "compliance", "emi", "pre-business-recovery",
      ...(includeChallans ? ["paid-challans"] : [])];
    const required = requiredIds.map(id => componentResults[id] ?? {
      componentId: id, status: "unavailable" as const,
      reason: "No source-read readiness evidence exists for " + id + ".",
    });
    const prerequisites = Object.values(sharedPrerequisites);
    const unavailable = [...required, ...prerequisites].filter(item => item.status === "unavailable");
    const missing = [...required, ...prerequisites].filter(item => item.status !== "available");
    const status: BreakevenOutputSummaryV1["status"] = missing.length === 0 ? "complete"
      : unavailable.length > 0 ? "unavailable" : "incomplete";
    const withheldReasons = [...new Set(missing.map(item => item.reason || item.componentId + " is " + item.status))];
    const includedKinds = new Set<BreakevenCostKindV1>([
      ...(componentResults.fuel.status === "available" ? ["fuel" as const] : []),
      ...(componentResults.maintenance.status === "available" ? ["maintenance" as const] : []),
      ...(componentResults["platform-fees"].status === "available" ? ["platform-fee" as const] : []),
      ...(componentResults["miscellaneous-expenses"].status === "available" ? ["miscellaneous" as const] : []),
      ...(componentResults.compliance.status === "available" ? ["compliance" as const] : []),
      ...(componentResults.emi.status === "available" ? ["emi" as const] : []),
      ...(componentResults["pre-business-recovery"]?.status === "available" ? ["pre-business-manual-recovery" as const] : []),
      ...(includeChallans && componentResults["paid-challans"].status === "available" ? ["traffic-challan" as const] : []),
    ]);
    const rowSubtotal = (row: BreakevenDailyResultV1) => [...includedKinds]
      .reduce((sum, kind) => safeAdd(sum, row.costs[kind]), 0);
    const dailyRows = daily.map(row => Object.freeze({
      date: row.date, verifiedSubtotalPaise: rowSubtotal(row),
      ...(status === "complete" ? { totalCostPaise: rowSubtotal(row) } : {}), complete: status === "complete",
    }));
    const bucket = (key: "week" | "month" | "year") => {
      const groups = new Map<string, { from: string; to: string; subtotal: number }>();
      for (const row of daily) {
        let period: string;
        if (key === "week") {
          const day = new Date(row.date + "T00:00:00Z");
          const weekday = day.getUTCDay() || 7; day.setUTCDate(day.getUTCDate() + 4 - weekday);
          const year = day.getUTCFullYear(); const start = new Date(Date.UTC(year, 0, 1));
          const number = Math.ceil((((day.getTime() - start.getTime()) / 86_400_000) + 1) / 7);
          period = `${year}-W${String(number).padStart(2, "0")}`;
        } else period = key === "month" ? row.date.slice(0, 7) : row.date.slice(0, 4);
        const current = groups.get(period) ?? { from: row.date, to: row.date, subtotal: 0 };
        current.from = current.from < row.date ? current.from : row.date;
        current.to = current.to > row.date ? current.to : row.date;
        current.subtotal = safeAdd(current.subtotal, rowSubtotal(row)); groups.set(period, current);
      }
      return [...groups].sort(([a], [b]) => a.localeCompare(b)).map(([period, value]) => Object.freeze({
        period, from: value.from, to: value.to, verifiedSubtotalPaise: value.subtotal,
        ...(status === "complete" ? { totalCostPaise: value.subtotal } : {}), complete: status === "complete",
      }));
    };
    const verifiedSubtotalPaise = dailyRows.reduce((sum, row) => safeAdd(sum, row.verifiedSubtotalPaise), 0);
    return Object.freeze({ status, verifiedSubtotalPaise,
      ...(status === "complete" ? { totalCostPaise: verifiedSubtotalPaise } : {}),
      daily: Object.freeze(dailyRows), weekly: Object.freeze(bucket("week")),
      monthly: Object.freeze(bucket("month")), yearly: Object.freeze(bucket("year")),
      withheldReasons: Object.freeze(withheldReasons),
    });
  };
  return Object.freeze({ operatingBreakeven: outputSummary(false), fullCostBreakeven: outputSummary(true) });
}
