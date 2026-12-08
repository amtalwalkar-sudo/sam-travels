import type { ReactNode } from "react";
import type { BreakevenPeriodResultV1 } from "../../../domain/src/full-cost-breakeven";
import type { PerformanceDailyResultV1 } from "../../../domain/src/performance-calculation-v1";
import type { DriverWorkflowWorkspace } from "./DriverWorkflowPanel";

export type DriveScreenWorkspaceV1 = Readonly<DriverWorkflowWorkspace & {
  ready: boolean;
  error: string;
}>;

export type DriveDailyReadModelV1 = Readonly<{
  performanceDaily?: PerformanceDailyResultV1;
  revenueAvailable: boolean;
  performanceError?: string;
  breakeven?: BreakevenPeriodResultV1;
  breakevenError?: string;
}>;

export type DriveScreenContextV1 = Readonly<{
  workspace: DriveScreenWorkspaceV1;
  loadDaily?: (date: string) => Promise<DriveDailyReadModelV1>;
  extensions?: ReactNode;
}>;
