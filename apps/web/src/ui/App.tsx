import { useEffect, useMemo, useState, type ComponentType } from "react";
import type { FullCostBreakevenService, PerformanceCalculationServiceV1 } from "../../../../packages/application/src";
import type { AtomicRecordBatchRepository, RuntimeRegistry, RecordRepository } from "../../../../packages/core/src";
import { BackupPanel } from "./BackupPanel";
import { getPlatformRecordSource } from "../native-store";
import { createTripFinancialFormRuntimeV1 } from "../../../../packages/application/src/trip-financial-form-runtime";
import { cancellationFeeObligationId } from "../../../../packages/application/src/trip-financial-service";
import { TripFinancialCorrectionServiceV1 } from "../../../../packages/application/src/trip-financial-correction-service";
import { getPersonIdentityService } from "../person-identity-runtime";
import { getDriverPersonLink, resolveDriverRecordAuthor } from "../person-identity-adapters";
import { TripFinancialFormRuntimeProvider } from "./trip-financial-form-context";
import { DeviceReadinessPrompt } from "./DeviceReadinessPrompt";
import { useDriverWorkspace } from "./use-driver-workspace";
import { WorkApplicationRuntimeV1 } from "../work-application-runtime";
import type { TimelineEnrichmentQueue } from "../../../../packages/features/timeline";
import { WorkApplicationRuntimeProvider } from "./work-application-runtime-context";
import { useAdminMaintenanceServices } from "./admin-services-context";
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
  timelineEnrichment: Pick<TimelineEnrichmentQueue, "enqueue">;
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
  runtimeRegistry, platformRepository, fullCostBreakeven, performanceCalculation, timelineEnrichment,
}: AppProps) {
  const { maintenance, recordSource } = useAdminMaintenanceServices();
  const workRuntime = useMemo(() => new WorkApplicationRuntimeV1({
    runtime: runtimeRegistry,
    records: platformRepository,
    maintenance,
    source: recordSource,
    timelineEnrichment,
  }), [runtimeRegistry, platformRepository, maintenance, recordSource, timelineEnrichment]);

  return <WorkApplicationRuntimeProvider value={workRuntime}>
    <AppWorkspaceContent {...{
      runtimeRegistry, platformRepository, fullCostBreakeven, performanceCalculation,
    }} />
  </WorkApplicationRuntimeProvider>;
}

function AppWorkspaceContent({
  ShellRenderer = ApplicationShell, runtimeRegistry, platformRepository,
  fullCostBreakeven, performanceCalculation,
}: Omit<AppProps, "timelineEnrichment">) {
  const [activeScreen, setActiveScreen] = useState<PrimaryScreen>(() => screenFromLocation());
  useEffect(() => {
    const restore = () => setActiveScreen(screenFromLocation());
    window.addEventListener("hashchange", restore);
    window.addEventListener("popstate", restore);
    return () => { window.removeEventListener("hashchange", restore); window.removeEventListener("popstate", restore); };
  }, []);
  useEffect(() => {
    let live = true;
    const synchronizeActorRole = async () => {
      try {
        const identity = getPersonIdentityService();
        if (activeScreen === "Drive") {
          const selected = await platformRepository.get<{ schemaVersion: number; driverId: string }>("work:selected-driver");
          if (!live || !selected || selected.deletedAt || !selected.data.driverId) return;
          const link = await getDriverPersonLink(platformRepository, selected.data.driverId);
          if (live && link) await identity.activate(link.personId, "driver");
          return;
        }
        if (activeScreen === "Admin" || activeScreen === "Performance") {
          const people = await identity.listPeople();
          const admins = people.filter(person => person.status === "active" && person.roles.includes("admin"));
          if (live && admins.length === 1) await identity.activate(admins[0].personId, "admin");
        }
      } catch (error) {
        console.error("Automatic screen actor-role synchronization failed", error);
      }
    };
    void synchronizeActorRole();
    return () => { live = false; };
  }, [activeScreen, platformRepository]);

  const navigate = (screen: PrimaryScreen) => {
    const nextHash = `#${screen.toLowerCase()}`;
    if (window.location.hash !== nextHash) window.history.pushState({ screen }, "", nextHash);
    setActiveScreen(screen);
  };
  const workspace = useDriverWorkspace(runtimeRegistry, platformRepository);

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
