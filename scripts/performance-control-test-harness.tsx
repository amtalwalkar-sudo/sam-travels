import { useState } from "react";
import { createRoot } from "react-dom/client";
import { calculatePerformanceV1 } from "../packages/domain/src/performance-calculation-v1";
import { PerformanceScreen } from "../packages/features/performance/presentation/PerformanceScreen";
import type { PerformanceScreenContextV1 } from "../packages/features/performance/presentation/performance-screen-model";

function PerformanceControlHarness() {
  const [settle, setSettle] = useState<((outcome: "resolve" | "reject") => void) | undefined>();
  const [requestCount, setRequestCount] = useState(0);
  const context: PerformanceScreenContextV1 = {
    loadPeriod: (from: string, to: string) => {
      setRequestCount(count => count + 1);
      return new Promise((resolve, reject) => {
        setSettle(() => outcome => {
          if (outcome === "reject") reject(new Error("Controlled Performance calculation failure"));
          else resolve({
            result: calculatePerformanceV1({
              businessStartDate: from,
              periodFrom: from,
              periodTo: to,
              monthlyDriverTargetPaise: 0,
              revenue: [],
              costs: [],
              preBusinessRecovery: [],
              completeness: [],
            }),
          });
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
