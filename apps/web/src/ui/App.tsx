import { useEffect, useState, type ComponentType } from "react";
import type { FullCostBreakevenService, PerformanceCalculationServiceV1 } from "../../../../packages/application/src";
import type { AtomicRecordBatchRepository, RuntimeRegistry, RecordRepository } from "../../../../packages/core/src";
import { BackupPanel } from "./BackupPanel";
import type { TripFinancialFormRuntimeV1 } from "../../../../packages/application/src/trip-financial-form-runtime";
import { TripFinancialFormRuntimeProvider } from "./trip-financial-form-context";
import { DeviceReadinessPrompt } from "./DeviceReadinessPrompt";
import { useDriverWorkspace } from "./use-driver-workspace";
import type { WorkApplicationRuntimeV1 } from "../work-application-runtime";
import type { TimelineEnrichmentQueue } from "../../../../packages/features/timeline";
import { WorkApplicationRuntimeProvider } from "./work-application-runtime-context";
import { FuelEntryPanel } from "./FuelEntryPanel";
import { ApplicationShell, primaryShellDefinition, type ApplicationShellProps, type PrimaryScreen } from "./ApplicationShell";
import { PrimaryScreenComposition } from "./PrimaryScreenComposition";

export function resolvePrimaryScreen(hash: string): PrimaryScreen {
  const requested = hash.replace(/^#/, "").toLowerCase();
  const match = primaryShellDefinition.navigation.find(item => item.screen.toLowerCase() === requested);
  return match?.screen ?? primaryShellDefinition.initialScreen;
}

function screenFromLocation(): PrimaryScreen {
  return resolvePrimaryScreen(window.location.hash);
}

export type AppProps = Readonly<{
  ShellRenderer?: ComponentType<ApplicationShellProps>;
  runtimeRegistry: RuntimeRegistry;
  platformRepository: RecordRepository & AtomicRecordBatchRepository;
  fullCostBreakeven: Pick<FullCostBreakevenService, "calculate">;
  performanceCalculation: Pick<PerformanceCalculationServiceV1, "calculate">;
  timelineEnrichment: Pick<TimelineEnrichmentQueue, "enqueue" | "locations">;
  tripFinancialForms: TripFinancialFormRuntimeV1;
  workRuntime: WorkApplicationRuntimeV1;
}>;

/** Application presentation receives all application runtimes from the outer composition root. */
export function App({ tripFinancialForms, workRuntime, ...props }: AppProps) {
  return <TripFinancialFormRuntimeProvider value={tripFinancialForms}>
    <WorkApplicationRuntimeProvider value={workRuntime}>
      <AppWorkspaceContent {...props} />
    </WorkApplicationRuntimeProvider>
  </TripFinancialFormRuntimeProvider>;
}

function AppWorkspaceContent({
  ShellRenderer = ApplicationShell, runtimeRegistry, platformRepository,
  fullCostBreakeven, performanceCalculation, timelineEnrichment,
}: Omit<AppProps, "tripFinancialForms" | "workRuntime">) {
  const [activeScreen, setActiveScreen] = useState<PrimaryScreen>(() => screenFromLocation());
  useEffect(() => {
    const restore = () => setActiveScreen(screenFromLocation());
    window.addEventListener("hashchange", restore);
    window.addEventListener("popstate", restore);
    return () => { window.removeEventListener("hashchange", restore); window.removeEventListener("popstate", restore); };
  }, []);
  const navigate = (screen: PrimaryScreen) => {
    const nextHash = `#${screen.toLowerCase()}`;
    if (window.location.hash !== nextHash) window.history.pushState({ screen }, "", nextHash);
    setActiveScreen(screen);
  };
  const workspace = useDriverWorkspace(runtimeRegistry, platformRepository, timelineEnrichment);

  return (
    <>
      <ShellRenderer shellDefinition={primaryShellDefinition} activeScreen={activeScreen} onNavigate={navigate}
        settingsContent={<BackupPanel />}>
        <PrimaryScreenComposition activeScreen={activeScreen} runtimeRegistry={runtimeRegistry} workspace={workspace}
          fullCostBreakeven={fullCostBreakeven}
          performanceCalculation={performanceCalculation} />
        <FuelEntryPanel />
      </ShellRenderer>
      <DeviceReadinessPrompt />
    </>
  );
}
