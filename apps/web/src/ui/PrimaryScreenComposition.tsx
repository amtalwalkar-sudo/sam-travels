import { useCallback, useMemo } from "react";
import type { FullCostBreakevenService, PerformanceCalculationServiceV1 } from "../../../../packages/application/src";
import type { RuntimeRegistry } from "../../../../packages/core/src";
import { EndOfDaySummary } from "../../../../packages/features/work";
import type { DriveScreenContextV1, DriveScreenWorkspaceV1, DriveDailyReadModelV1 } from "../../../../packages/features/work";
import type { TimelineScreenContext } from "../../../../packages/features/timeline";
import { PerformanceScreenControllerV1, PerformanceScreenServicesAdapterV1, type PerformanceScreenContextV1 } from "../../../../packages/features/performance";
import type { AdminPresentationContextV1 } from "../../../../packages/features/admin";
import { FeatureScreenHost } from "./FeatureScreenHost";
import { AdminWorkspace } from "./AdminWorkspace";
import { TripHistory } from "../../../../packages/features/logbook";
import type { TripHistoryRecord } from "../../../../packages/domain/src/trip-history";
import type { PrimaryScreen } from "./ApplicationShell";

const WORK_SCREEN_CONTRACT = Object.freeze({
  mountPoint: "WorkScreen",
  contextContract: Object.freeze({ id: "work.drive-screen", version: 1 }),
});
const ADMIN_SCREEN_CONTRACT = Object.freeze({
  mountPoint: "Admin",
  contextContract: Object.freeze({ id: "admin.workspace", version: 1 }),
});

export type PrimaryScreenWorkspace = Readonly<DriveScreenWorkspaceV1 & {
  loadTimeline: TimelineScreenContext["loadTimeline"];
  tripHistory?: readonly TripHistoryRecord[];
}>;

export type PrimaryScreenCompositionProps = Readonly<{
  activeScreen: PrimaryScreen;
  runtimeRegistry: RuntimeRegistry;
  workspace: PrimaryScreenWorkspace;
  performanceCalculation: Pick<PerformanceCalculationServiceV1, "calculate">;
  fullCostBreakeven: Pick<FullCostBreakevenService, "calculate">;
}>;

/** Generic primary-screen host. Feature renderers own their UI; this layer supplies typed contexts only. */
export function PrimaryScreenComposition({
  activeScreen, runtimeRegistry, workspace,
  performanceCalculation, fullCostBreakeven,
}: PrimaryScreenCompositionProps) {
  const performanceController = useMemo(
    () => new PerformanceScreenControllerV1(
      new PerformanceScreenServicesAdapterV1(performanceCalculation, fullCostBreakeven),
    ),
    [performanceCalculation, fullCostBreakeven],
  );

  const loadDaily = useCallback(async (date: string): Promise<DriveDailyReadModelV1> => {
    const [performanceRead, breakevenRead] = await Promise.allSettled([
      performanceCalculation.calculate(date, date),
      fullCostBreakeven.calculate(date, date),
    ]);
    return {
      ...(performanceRead.status === "fulfilled" ? {
        performanceDaily: performanceRead.value.daily.find(row => row.date === date),
      } : {
        performanceError: performanceRead.reason instanceof Error ? performanceRead.reason.message : "Performance revenue sources unavailable.",
      }),
      revenueAvailable: performanceRead.status === "fulfilled" &&
        performanceRead.value.sourceReadiness.revenue.status === "available",
      ...(breakevenRead.status === "fulfilled" ? { breakeven: breakevenRead.value } : {
        breakevenError: breakevenRead.reason instanceof Error ? breakevenRead.reason.message : "Breakeven sources unavailable.",
      }),
    };
  }, [performanceCalculation, fullCostBreakeven]);

  const workContext: DriveScreenContextV1 = {
    workspace,
    loadDaily,
    extensions: (
      <>
        <TripHistory trips={workspace.tripHistory ?? []} />
        <FeatureScreenHost registry={runtimeRegistry} mountPoint="Drive"
          contextContract={{ id: "drive.host", version: 1 }} context={{ activeScreen: "Drive" }} />
      </>
    ),
  };
  const timelineContext: TimelineScreenContext = {
    loadTimeline: workspace.loadTimeline,
    endOfDaySummary: workspace.lastShiftEnd
      ? <EndOfDaySummary shiftEnd={workspace.lastShiftEnd} loadDaily={loadDaily} alwaysVisible />
      : undefined,
  };
  const performanceContext: PerformanceScreenContextV1 = {
    loadPeriod: (from, to) => performanceController.loadPeriod(from, to),
  };
  const adminContext: AdminPresentationContextV1 = <AdminWorkspace />;

  switch (activeScreen) {
    case "Drive":
      return <FeatureScreenHost registry={runtimeRegistry} mountPoint={WORK_SCREEN_CONTRACT.mountPoint}
        contextContract={WORK_SCREEN_CONTRACT.contextContract} context={workContext} />;
    case "Timeline":
      return <FeatureScreenHost registry={runtimeRegistry} mountPoint="Timeline"
        contextContract={{ id: "timeline.main", version: 1 }} context={timelineContext} />;
    case "Performance":
      return <FeatureScreenHost registry={runtimeRegistry} mountPoint="Performance"
        contextContract={{ id: "performance.host", version: 1 }} context={performanceContext} />;
    case "Admin":
      return <FeatureScreenHost registry={runtimeRegistry} mountPoint={ADMIN_SCREEN_CONTRACT.mountPoint}
        contextContract={ADMIN_SCREEN_CONTRACT.contextContract} context={adminContext} />;
    default:
      throw new Error("primary_screen_not_registered");
  }
}
