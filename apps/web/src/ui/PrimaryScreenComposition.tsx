import { useCallback, useMemo } from "react";
import type { FullCostBreakevenService, PerformanceCalculationServiceV1 } from "../../../../packages/application/src";
import type { RuntimeRegistry } from "../../../../packages/core/src";
import type { DriveScreenContextV1, DriveScreenWorkspaceV1, DriveDailyReadModelV1 } from "../../../../packages/features/work";
import type { TimelineDailyFinancialSummary, TimelineFinancialEvent, TimelineScreenContext, TimelineShiftEndRef } from "../../../../packages/features/timeline";
import { EndOfDaySummary } from "../../../../packages/features/work";
import type { BusinessExpensesService } from "../../../../packages/application/src/business-expenses-service";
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
  loadShiftDuration?: PerformanceScreenContextV1["loadShiftDuration"];
  tripHistory?: readonly TripHistoryRecord[];
}>;

export type PrimaryScreenCompositionProps = Readonly<{
  activeScreen: PrimaryScreen;
  runtimeRegistry: RuntimeRegistry;
  workspace: PrimaryScreenWorkspace;
  performanceCalculation: Pick<PerformanceCalculationServiceV1, "calculate">;
  fullCostBreakeven: Pick<FullCostBreakevenService, "calculate">;
  businessExpenses?: Pick<BusinessExpensesService, "listFuelPurchases" | "listExpenseEntries">;
  onOpenBusinessAdmin?: () => void;
}>;

/** Generic primary-screen host. Feature renderers own their UI; this layer supplies typed contexts only. */
export function PrimaryScreenComposition({
  activeScreen, runtimeRegistry, workspace,
  performanceCalculation, fullCostBreakeven, businessExpenses, onOpenBusinessAdmin,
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

  const loadTimelineFinancialEntries = useCallback(async (
    fromDate: string, toDate: string,
  ): Promise<readonly TimelineFinancialEvent[]> => {
    if (!businessExpenses) return [];
    const [fuelPurchases, expenseEntries] = await Promise.all([
      businessExpenses.listFuelPurchases(), businessExpenses.listExpenseEntries(),
    ]);
    const fuelEvents: TimelineFinancialEvent[] = fuelPurchases
      .filter(record => record.data.businessDate >= fromDate && record.data.businessDate < toDate)
      .map(record => ({
        id: "fuel:" + record.data.id, sourceId: record.data.id, revision: record.revision,
        category: "fuel", businessDate: record.data.businessDate, occurredAt: record.data.occurredAt,
        title: "Fuel purchase",
        description: "Odometer " + record.data.odometerKm.toLocaleString("en-IN") + " km · " +
          (record.data.pricePaisePerKg / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " per kg",
        amountPaise: record.data.amountPaise,
      }));
    const expenseEvents: TimelineFinancialEvent[] = expenseEntries.flatMap(record => {
      const data = record.data;
      if (data.businessDate < fromDate || data.businessDate >= toDate) return [];
      const category = (data.tripFinancialComponent ?? data.category ?? "").toLowerCase();
      if (!/toll|parking|combined/.test(category)) return [];
      const label = category === "combined" ? "Tolls/Park" : /parking/.test(category) ? "Parking" : "Toll";
      return [{
        id: "expense:" + data.id, sourceId: data.id, revision: record.revision,
        category: "tolls_parking" as const, businessDate: data.businessDate, occurredAt: record.createdAt,
        title: data.effect === "reversal" ? label + " reversal" : label,
        description: data.description?.trim() || label + " expense",
        amountPaise: data.amountPaise, reversal: data.effect === "reversal",
        ...(data.reference ? { detail: "Reference " + data.reference } : {}),
      }];
    });
    return Object.freeze([...fuelEvents, ...expenseEvents].sort((a, b) =>
      a.occurredAt.localeCompare(b.occurredAt) || a.id.localeCompare(b.id)));
  }, [businessExpenses]);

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
  const loadTimelineDailySummary = useCallback(async (date: string): Promise<TimelineDailyFinancialSummary> => {
    const read = await loadDaily(date);
    const daily = read.performanceDaily;
    return {
      earned: daily && read.revenueAvailable
        ? { status: "available", amountPaise: daily.grossRevenuePaise }
        : { status: read.performanceError ? "unavailable" : "incomplete" },
      outflow: daily?.complete
        ? { status: "available", amountPaise: daily.totalCostPaise }
        : { status: read.performanceError ? "unavailable" : "incomplete" },
    };
  }, [loadDaily]);
  const renderTimelineEndOfDaySummary = useCallback((shiftEnd: TimelineShiftEndRef) =>
    <EndOfDaySummary shiftEnd={shiftEnd} loadDaily={loadDaily} alwaysVisible />, [loadDaily]);

  const timelineContext: TimelineScreenContext = {
    loadTimeline: workspace.loadTimeline,
    loadFinancialEntries: loadTimelineFinancialEntries,
    loadDailySummary: loadTimelineDailySummary,
    renderEndOfDaySummary: renderTimelineEndOfDaySummary,
  };
  const performanceContext: PerformanceScreenContextV1 = {
    loadPeriod: (from, to) => performanceController.loadPeriod(from, to),
    ...(workspace.loadShiftDuration ? { loadShiftDuration: workspace.loadShiftDuration } : {}),
    ...(onOpenBusinessAdmin ? { onOpenBusinessAdmin } : {}),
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
