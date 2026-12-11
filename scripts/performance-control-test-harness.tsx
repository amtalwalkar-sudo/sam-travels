import { useState } from "react";
import { createRoot } from "react-dom/client";
import { calculatePerformanceV1 } from "../packages/domain/src/performance-calculation-v1";
import { buildPerformancePassbookV1 } from "../packages/domain/src/performance-passbook-v1";
import { PerformanceScreen, type PerformanceScreenContextV1 } from "../packages/features/performance";

function PerformanceControlHarness() {
  const [settle, setSettle] = useState<((outcome: "resolve" | "reject") => void) | undefined>();
  const [requestCount, setRequestCount] = useState(0);
  const context: PerformanceScreenContextV1 = {
    loadPeriod: (from: string, to: string) => {
      setRequestCount(count => count + 1);
      return new Promise((resolve, reject) => {
        setSettle(() => outcome => {
          if (outcome === "reject") reject(new Error("Controlled Performance calculation failure"));
          else {
            const businessStartDate = "2026-03-15";
            const monthlyDriverTargetPaise = 50_000;
            const result = calculatePerformanceV1({
              businessStartDate,
              periodFrom: from,
              periodTo: to,
              monthlyDriverTargetPaise,
              revenue: [],
              costs: [],
              preBusinessRecovery: [],
              completeness: [{ source: "complete-passbook-harness", status: "complete" }],
            });
            const period = Object.freeze({ from, to });
            const periodReadiness = Object.freeze({
              componentId: "period-driver-target-achievement",
              status: "available" as const,
              value: 0,
              provenance: Object.freeze([]),
              period,
            });
            const lifetimeReadiness = Object.freeze({
              ...periodReadiness,
              componentId: "lifetime-driver-target-achievement",
            });
            const activeDayReadiness = Object.freeze({
              componentId: "active-driving-days",
              status: "available" as const,
              value: 0,
              provenance: Object.freeze([]),
              period,
            });
            const daily: { date: string; profitPaise: number }[] = [];
            for (let cursor = Date.parse(businessStartDate + "T00:00:00.000Z");
              cursor <= Date.parse(to + "T00:00:00.000Z"); cursor += 86_400_000) {
              daily.push({ date: new Date(cursor).toISOString().slice(0, 10), profitPaise: 0 });
            }
            const passbook = buildPerformancePassbookV1({
              businessStartDate,
              periodTo: to,
              monthlyDriverTargetPaise,
              daily,
            });
            resolve({
              result: {
                ...result,
                period: { ...result.period, targetAchievementReadiness: periodReadiness, activeDrivingDayReadiness: activeDayReadiness, activeDrivingDayCount: 0 },
                lifetime: { ...result.lifetime, targetAchievementReadiness: lifetimeReadiness },
                passbook,
              },
            });
          }
        });
      });
    },
  };
  return <>
    <nav aria-label="Performance acceptance controls">
      <button type="button" disabled={!settle} onClick={() => settle?.("reject")}>Fail pending calculation</button>
      <button type="button" disabled={!settle} onClick={() => settle?.("resolve")}>Resolve pending calculation</button>
      <output aria-label="Performance request count">{requestCount}</output>
    </nav>
    <PerformanceScreen context={context} />
  </>;
}

createRoot(document.getElementById("root")!).render(<PerformanceControlHarness />);
