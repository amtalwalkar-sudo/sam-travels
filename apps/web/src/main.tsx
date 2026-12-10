import React from "react";
import { createRoot } from "react-dom/client";
import {
  initializeApplicationRuntimeRegistry, getApplicationBusinessSettingsService, getApplicationVehicleService, getApplicationDriverRecordsService,
  getApplicationDriverAssignmentService, getApplicationComplianceService, getApplicationComplianceAnalysisService, initializeApplicationComplianceAnalysisService,
  getApplicationMaintenanceService, getApplicationFinanceLoanService, getApplicationFinanceLoanPaymentService, getApplicationFinanceLoanPrepaymentService,
  getApplicationFinanceLoanSettlementService, getApplicationRecordSource, initializeApplicationFeatureLifecycle, initializeApplicationBusinessSettingsService,
  initializeApplicationVehicleService, initializeApplicationDriverRecordsService, initializeApplicationDriverAssignmentService, initializeApplicationComplianceService,
  initializeApplicationMaintenanceService, initializeApplicationFinanceLoanService, initializeApplicationFinanceLoanPaymentService, initializeApplicationFinanceLoanPrepaymentService,
  initializeApplicationFinanceLoanSettlementService, getApplicationBusinessExpensesService, initializeApplicationBusinessExpensesService, initializeApplicationRecordSource,
  FeatureRecordService, 
  
  
  
  PerformanceAdminSettingsServiceV1, createPerformanceCalculationServiceV1, BusinessStartDateCostAllocationService, FullCostBreakevenService,
  TripFinancialService, TripFinancialCorrectionServiceV1, HistoricalTripBackfillServiceV1, HistoricalTripBackfillCorrectionServiceV1, OperatingConfigurationServiceV1
} from "../../../packages/application/src";
import { assertBusinessSettingsRecordV1 } from "../../../packages/features/business-settings";
import { assertBusinessExpenseRecordV1, assertFuelPurchaseV1, assertBusinessExpenseEntryV1, calculateDailyBusinessExpenses, calculateFuelIntervals, calculateFuelCostRateHistory } from "../../../packages/features/business-expenses";
import { assertVehicleRecordV1 } from "../../../packages/features/vehicle";
import { assertDriverRecordV1 } from "../../../packages/features/driver-records";
import { assertComplianceRecordV1, analyzeComplianceCoverage, calculateDailyComplianceCost, resolveComplianceOverlapReview, ComplianceOverlapReviewService } from "../../../packages/features/compliance";
import {
  assertMaintenanceRecordV1, calculateMaintenanceVisitTotal, maintenanceBusinessDateFromInstant
} from "../../../packages/features/maintenance";
import {
  assertFinanceLoanRecordV1, createLoanScheduleVersion, loanCalculationInputsChanged, assertFinanceLoanPrepaymentStateV1,
  createLoanPrepaymentRevisionV1
} from "../../../packages/features/finance";
import { DISCOVERED_FEATURE_EXTENSIONS } from "./generated-feature-catalog";
import { createPlatformRepository, getPlatformRecordSource } from "./native-store";
import { registerBrowserBackupParticipants } from "./register-browser-backup-participants";
import { createBusinessExpenseFormSubmissionHandler, getFuelLocationCaptureStatusForPurchase, retryFuelLocationCaptureForPurchase, startAutomaticFuelLocationRetries } from "./business-expense-form-submission";
import { createBusinessExpenseEnrichmentQueue, startAutomaticBusinessExpenseLocationEnrichment } from "./business-expense-enrichment-runtime";
import { isNativeTimelineEnrichmentPlatform } from "./timeline-enrichment-native";
import { createBusinessExpenseHistoricalCorrections } from "./business-expense-corrections";
import { createAdminPresentationAdapters } from "./admin-presentation-adapters";
import { WorkDriverSelectionService } from "../../../packages/application/src/work-driver-selection-service";
import { createAdminFormRuntimeV1 } from "./admin-form-runtime";
import { App } from "./ui/App";
import { resolveDriverOperatingReadiness, resolveSingleOperatorPair } from "./driver-operating-readiness";
import { ApplicationErrorBoundary } from "./ui/ApplicationErrorBoundary";
import { AdminServicesProvider } from "./ui/admin-services-context";
import "./ui/styles.css";
import "./ui/shell-theme.css";
// Initialize contracts, backup validators, and platform services before lifecycle/UI.
async function bootstrap(): Promise<void> {
  const runtimeRegistry = initializeApplicationRuntimeRegistry({ extensions: [...DISCOVERED_FEATURE_EXTENSIONS] });
  initializeApplicationRecordSource(getPlatformRecordSource());
  registerBrowserBackupParticipants();
  const repository = await createPlatformRepository();
  const operatingConfiguration = new OperatingConfigurationServiceV1(repository);
  const performanceAdminSettings = new PerformanceAdminSettingsServiceV1(repository);
  const businessExpenseEnrichmentQueue = createBusinessExpenseEnrichmentQueue(repository);
  await businessExpenseEnrichmentQueue.recoverInterruptedFuelLocationCaptures(isNativeTimelineEnrichmentPlatform());
  const businessCorrectionActor = { currentActor: async () => ({ role: "business" as const, actorId: "business" }) };
  // Business-wide records are deliberately unassigned; operational records carry their car/driver IDs in domain data.
  FeatureRecordService.setAuthorResolver(undefined);
  initializeApplicationBusinessSettingsService(repository, assertBusinessSettingsRecordV1);
  const driverRecords = initializeApplicationDriverRecordsService(repository, assertDriverRecordV1);
  const vehicles = initializeApplicationVehicleService(repository, assertVehicleRecordV1);
  const workDriverSelection = new WorkDriverSelectionService(repository);
  const adminAdapters = createAdminPresentationAdapters({ correctionActorProvider: businessCorrectionActor, records: repository, source: getPlatformRecordSource(), driverRecords, operatingConfiguration });
  const historicalCorrections = createBusinessExpenseHistoricalCorrections(
    repository, getApplicationRecordSource(), businessCorrectionActor,
  );
  initializeApplicationBusinessExpensesService(repository, {
    validateRecord: assertBusinessExpenseRecordV1,
    validateFuelPurchase: assertFuelPurchaseV1,
    validateExpenseEntry: assertBusinessExpenseEntryV1,
    calculateDailyExpenses: calculateDailyBusinessExpenses,
    calculateFuelIntervals,
    calculateFuelCostRateHistory,
  }, vehicles, undefined, historicalCorrections, operatingConfiguration);
  startAutomaticFuelLocationRetries(getApplicationBusinessExpensesService(), businessExpenseEnrichmentQueue);
  startAutomaticBusinessExpenseLocationEnrichment(businessExpenseEnrichmentQueue);
  initializeApplicationDriverAssignmentService(repository, driverRecords, vehicles);
  // Single-car/single-driver operation needs no person identity, Admin role, or driver-person link.
  // Retain only the legacy vehicle assignment snapshot and Work's automatic sole-driver context.
  const ensureSingleOperatorSetup = async () => {
    const [allDrivers, allVehicles] = await Promise.all([driverRecords.list(), vehicles.list()]);
    const pair = resolveSingleOperatorPair(allDrivers, allVehicles);
    if (!pair.ready) return pair;
    const { driver, vehicle } = pair;
    const assignments = getApplicationDriverAssignmentService();
    const history = await assignments.getHistory(driver.data.driverId);
    const currentAssignment = history?.data.assignments.find(item => !item.unassignedAt);
    if (!currentAssignment || currentAssignment.vehicleId !== vehicle.id) {
      await assignments.assign({
        driverId: driver.data.driverId, vehicleId: vehicle.id,
        assignmentId: crypto.randomUUID(), assignedAt: new Date().toISOString(),
        source: getApplicationRecordSource(),
      });
    }
    const selected = await workDriverSelection.getSelectedDriver();
    if (selected?.driverId !== driver.data.driverId) {
      await workDriverSelection.selectDriver(driver.data.driverId, getApplicationRecordSource());
    }
    // Readiness is not established until the complete Driver–Vehicle–assignment
    // configuration resolves through the same authoritative contract used by commands.
    return resolveDriverOperatingReadiness(() => operatingConfiguration.getForReadOnly());
  };
  const initialOperatingReadiness = await ensureSingleOperatorSetup().catch(error => {
    console.error("Automatic operating setup recovery failed", error);
    return {
      ready: false as const,
      reason: error instanceof Error && error.message.trim()
        ? error.message
        : "operating_configuration_unavailable",
    };
  });
  // Publish the first startup result as well as later setup edits. The Work UI
  // independently re-reads the authoritative contract when it mounts, so this
  // event is informative and never substitutes for command-side validation.
  window.dispatchEvent(new Event(initialOperatingReadiness.ready
    ? "work-operating-configuration-ready"
    : "work-operating-configuration-failed"));
  if (!initialOperatingReadiness.ready) {
    console.warn("Operating setup is not ready", initialOperatingReadiness.reason);
  }
  window.addEventListener("work-operating-configuration-updated", event => {
    const complete = (event as CustomEvent<{ complete?: (error?: unknown) => void }>).detail?.complete;
    void ensureSingleOperatorSetup().then(
      result => {
        window.dispatchEvent(new Event(result.ready
          ? "work-operating-configuration-ready"
          : "work-operating-configuration-failed"));
        if (!result.ready) console.warn("Operating setup is not ready", result.reason);
        // Saving a Driver or Vehicle is successful even while its counterpart is
        // still missing. Readiness remains fail-closed, but the setup form can close
        // and refresh so the owner can complete the pair.
        complete?.();
      },
      error => {
        console.error("Automatic operating setup recovery failed", error);
        window.dispatchEvent(new Event("work-operating-configuration-failed"));
        complete?.(error);
      },
    );
  });
  const handleBusinessExpenseSubmission = createBusinessExpenseFormSubmissionHandler(
    getApplicationBusinessExpensesService(), getApplicationRecordSource(), businessExpenseEnrichmentQueue,
  );
  const financeLoans = initializeApplicationFinanceLoanService(repository, vehicles, assertFinanceLoanRecordV1, createLoanScheduleVersion, loanCalculationInputsChanged, undefined, operatingConfiguration);
  const financePrepayments = initializeApplicationFinanceLoanPrepaymentService(
    repository, financeLoans, assertFinanceLoanPrepaymentStateV1, createLoanPrepaymentRevisionV1, undefined, undefined, operatingConfiguration,
  );
  initializeApplicationFinanceLoanPaymentService(repository, financeLoans, undefined, financePrepayments, undefined, operatingConfiguration);
  initializeApplicationFinanceLoanSettlementService(repository, financeLoans, financePrepayments, undefined, undefined, operatingConfiguration);
  initializeApplicationComplianceService(repository, assertComplianceRecordV1, vehicles, undefined, operatingConfiguration);
  const complianceReviewEvents = new ComplianceOverlapReviewService(repository, businessCorrectionActor, getApplicationRecordSource());
  initializeApplicationComplianceAnalysisService(
    getApplicationComplianceService(), complianceReviewEvents, undefined, {
      analyzeCoverage: analyzeComplianceCoverage,
      resolveOverlap: resolveComplianceOverlapReview,
      calculateDailyCost: calculateDailyComplianceCost,
      validateProjectedComplianceData: assertComplianceRecordV1,
    },
    adminAdapters.compliance,
  );
  initializeApplicationMaintenanceService(
    repository, assertMaintenanceRecordV1, vehicles,
    calculateMaintenanceVisitTotal, maintenanceBusinessDateFromInstant, undefined, operatingConfiguration,
  );
  initializeApplicationFeatureLifecycle(repository);
  const formRuntime = createAdminFormRuntimeV1({
    repository,
    recordSource: getApplicationRecordSource(),
    performanceAdminSettings,
    handleBusinessExpenseSubmission,
  });
  const costAllocation = new BusinessStartDateCostAllocationService(
    getApplicationBusinessSettingsService(), getApplicationComplianceAnalysisService(),
    getApplicationFinanceLoanService(), getApplicationFinanceLoanPrepaymentService(),
    getApplicationFinanceLoanPaymentService(), undefined, repository, getApplicationRecordSource(),
  );
  const tripFinancialCorrections = new TripFinancialCorrectionServiceV1(
    repository, businessCorrectionActor, getApplicationRecordSource(),
  );
  const tripFinancials = new TripFinancialService(
    repository, getApplicationRecordSource(), undefined, undefined, tripFinancialCorrections,
  );
  const historicalTripBackfills = new HistoricalTripBackfillServiceV1(repository, businessCorrectionActor, getApplicationRecordSource());
  const historicalTripBackfillCorrections = new HistoricalTripBackfillCorrectionServiceV1(
    repository, businessCorrectionActor, getApplicationRecordSource(),
  );
  const fullCostBreakeven = new FullCostBreakevenService(
    getApplicationVehicleService(), getApplicationMaintenanceService(),
    getApplicationBusinessExpensesService(), costAllocation, tripFinancials, repository, operatingConfiguration,
    historicalTripBackfills, historicalTripBackfillCorrections,
  );
  const performanceCalculation = createPerformanceCalculationServiceV1({
    businessSettings: getApplicationBusinessSettingsService(),
    adminSettings: performanceAdminSettings,
    fullCost: fullCostBreakeven,
    allocation: costAllocation,
    tripFinancials,
    historicalTripBackfills,
    historicalTripBackfillCorrections,
    recordRepository: repository,
  });
  const adminServices = Object.freeze({
    formRuntime,
    operatingConfiguration,
    businessSettings: getApplicationBusinessSettingsService(),
    costAllocation,
    vehicles: getApplicationVehicleService(),
    driverRecords: getApplicationDriverRecordsService(),
    driverAssignments: getApplicationDriverAssignmentService(),
    workDriverSelection,
    compliance: getApplicationComplianceService(),
    complianceAnalysis: getApplicationComplianceAnalysisService(),
    maintenance: getApplicationMaintenanceService(),
    financeLoans: getApplicationFinanceLoanService(),
    financeLoanPayments: getApplicationFinanceLoanPaymentService(),
    financeLoanPrepayments: getApplicationFinanceLoanPrepaymentService(),
    financeLoanSettlements: getApplicationFinanceLoanSettlementService(),
    businessExpenses: getApplicationBusinessExpensesService(),
    performanceSettings: performanceAdminSettings,
    performanceCalculation,
    retryFuelLocationCapture: (purchaseId: string) => retryFuelLocationCaptureForPurchase(purchaseId, businessExpenseEnrichmentQueue),
    getFuelLocationCaptureStatus: (purchaseId: string) => getFuelLocationCaptureStatusForPurchase(purchaseId, businessExpenseEnrichmentQueue),
    recordSource: getApplicationRecordSource(),
  });
  createRoot(document.getElementById("root")!).render(
    <React.StrictMode>
      <ApplicationErrorBoundary>
        <AdminServicesProvider services={adminServices} maintenanceCorrections={adminAdapters.maintenance} complianceCorrections={adminAdapters.compliance} historicalTripBackfills={historicalTripBackfills}>
          <App runtimeRegistry={runtimeRegistry} platformRepository={repository} fullCostBreakeven={fullCostBreakeven} performanceCalculation={performanceCalculation} timelineEnrichment={businessExpenseEnrichmentQueue} operatingConfiguration={operatingConfiguration} />
        </AdminServicesProvider>
      </ApplicationErrorBoundary>
    </React.StrictMode>,
  );
}
void bootstrap().catch((error: unknown) => {
  console.error("Sam Travels application bootstrap failed", error);
  const root = document.getElementById("root");
  if (!root) return;
  const panel = document.createElement("main");
  panel.className = "application-startup-failure";
  panel.setAttribute("role", "alert");
  const heading = document.createElement("h1");
  heading.textContent = "Sam Travels could not start";
  const detail = document.createElement("p");
  const reason = error instanceof Error ? error.message : String(error);
  detail.textContent = "The local workspace could not be initialized. " + reason;
  const retry = document.createElement("button");
  retry.type = "button";
  retry.textContent = "Retry";
  retry.addEventListener("click", () => window.location.reload());
  panel.append(heading, detail, retry);
  root.replaceChildren(panel);
});
if ("serviceWorker" in navigator && import.meta.env.PROD) {
  window.addEventListener("load", () => {
    void navigator.serviceWorker.register("/sw.js")
      .catch(error => console.warn("PWA shell caching is unavailable", error));
  }, { once: true });
}