import { useEffect, useMemo, useState, type ComponentType } from "react";
import type { FullCostBreakevenService, PerformanceCalculationServiceV1 } from "../../../../packages/application/src";
import type { AtomicRecordBatchRepository, RuntimeRegistry, PolicyRepository, RecordRepository } from "../../../../packages/core/src";
import { BackupPanel } from "./BackupPanel";
import { getPlatformRecordSource } from "../native-store";
import { createTripFinancialFormRuntimeV1 } from "../../../../packages/application/src/trip-financial-form-runtime";
import { cancellationFeeObligationId } from "../../../../packages/application/src/trip-financial-service";
import { TripFinancialCorrectionServiceV1 } from "../../../../packages/application/src/trip-financial-correction-service";
import { getPersonIdentityService } from "../person-identity-runtime";
import { resolveDriverRecordAuthor } from "../person-identity-adapters";
import { TripFinancialFormRuntimeProvider } from "./trip-financial-form-context";
import { DeviceReadinessPrompt } from "./DeviceReadinessPrompt";
import { useDriverWorkspace } from "./use-driver-workspace";
import { WorkApplicationRuntimeV1 } from "../work-application-runtime";
import { WorkApplicationRuntimeProvider } from "./work-application-runtime-context";
import { useAdminMaintenanceServices } from "./admin-services-context";
import { FuelEntryPanel } from "./FuelEntryPanel";
import { ApplicationShell, type ApplicationShellProps } from "./ApplicationShell";
import { primaryShellDefinition, type PrimaryScreen } from "./primary-shell-definition";
import { PrimaryScreenComposition } from "./PrimaryScreenComposition";

export type AppProps = Readonly<{
  ShellRenderer?: ComponentType<ApplicationShellProps<PrimaryScreen>>;
  runtimeRegistry: RuntimeRegistry;
  platformRepository: RecordRepository & PolicyRepository & AtomicRecordBatchRepository;
  fullCostBreakeven: Pick<FullCostBreakevenService, "calculate">;
  performanceCalculation: Pick<PerformanceCalculationServiceV1, "calculate">;
}>;

/** Application composition owns shared services, dependency injection, and replaceable shell selection. */
export function App(props: AppProps) {
  const tripFinancialForms = useMemo(() => {
    const corrections = new TripFinancialCorrectionServiceV1(
      props.platformRepository, getPersonIdentityService(), getPlatformRecordSource(),
    );
    return createTripFinancialFormRuntimeV1(
    props.platformRepository, getPlatformRecordSource(), async (tripId: string) => {
      const obligation = await props.platformRepository.get(cancellationFeeObligationId(tripId));
      const driverId = (obligation?.data as { tripContext?: { driverId?: string } } | undefined)?.tripContext?.driverId;
      if (typeof driverId !== "string" || !driverId.trim()) throw new Error("trip_financial_driver_context_missing");
      return resolveDriverRecordAuthor(props.platformRepository, driverId);
    }, corrections,
  );
  }, [props.platformRepository]);
  return <TripFinancialFormRuntimeProvider value={tripFinancialForms}>
    <AppWorkspace {...props} />
  </TripFinancialFormRuntimeProvider>;
}

function AppWorkspace({
  runtimeRegistry, platformRepository, fullCostBreakeven, performanceCalculation,
}: AppProps) {
  const { maintenance, recordSource } = useAdminMaintenanceServices();
  const workRuntime = useMemo(() => new WorkApplicationRuntimeV1({
    runtime: runtimeRegistry,
    records: platformRepository,
    maintenance,
    source: recordSource,
  }), [runtimeRegistry, platformRepository, maintenance, recordSource]);

  return <WorkApplicationRuntimeProvider value={workRuntime}>
    <AppWorkspaceContent {...{
      runtimeRegistry, platformRepository, fullCostBreakeven, performanceCalculation,
    }} />
  </WorkApplicationRuntimeProvider>;
}

function AppWorkspaceContent({
  ShellRenderer = ApplicationShell, runtimeRegistry, platformRepository,
  fullCostBreakeven, performanceCalculation,
}: AppProps) {
  const [activeScreen, setActiveScreen] = useState<PrimaryScreen>(primaryShellDefinition.initialScreen);
  const [adminInitialExpandedSection, setAdminInitialExpandedSection] = useState("finance");
  const openDriverSetup = () => {
    setAdminInitialExpandedSection("driver");
    setActiveScreen("Admin");
  };
  useEffect(() => {
    const returnToDriveAfterConfiguration = () => setActiveScreen("Drive");
    window.addEventListener("work-operating-configuration-updated", returnToDriveAfterConfiguration);
    return () => window.removeEventListener("work-operating-configuration-updated", returnToDriveAfterConfiguration);
  }, []);
  const workspace = useDriverWorkspace(runtimeRegistry, platformRepository);
  const { repo, enabled } = workspace;
  const { toggleNetwork } = workspace.actions;

  return (
    <>
      <ShellRenderer shellDefinition={primaryShellDefinition} activeScreen={activeScreen} onNavigate={setActiveScreen}
        settingsContent={<>
          <button className={enabled ? "network enabled" : "network"} onClick={toggleNetwork} disabled={!repo} aria-pressed={enabled}>
            <i />Internet {enabled ? "On" : "Off"}
          </button>
          <p>Connection is optional. Your workspace remains local-first.</p>
          <BackupPanel />
        </>}>
        <PrimaryScreenComposition activeScreen={activeScreen} runtimeRegistry={runtimeRegistry} workspace={workspace}
          onConfigureOperatingPair={openDriverSetup} adminInitialExpandedSection={adminInitialExpandedSection}
          fullCostBreakeven={fullCostBreakeven}
          performanceCalculation={performanceCalculation} />
        <FuelEntryPanel />
      </ShellRenderer>
      <DeviceReadinessPrompt />
    </>
  );
}
