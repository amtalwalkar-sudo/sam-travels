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
import { initializePersonIdentityRuntime, getPersonIdentityService } from "./person-identity-runtime";
import { createAdminPresentationAdapters } from "./admin-presentation-adapters";
import { WorkDriverSelectionService } from "../../../packages/application/src/work-driver-selection-service";
import { createAdminFormRuntimeV1 } from "./admin-form-runtime";
import { getDriverPersonLink, saveDriverPersonLink } from "./person-identity-adapters";
import { App } from "./ui/App";
import { ApplicationErrorBoundary } from "./ui/ApplicationErrorBoundary";
import { AdminServicesProvider } from "./ui/admin-services-context";
import "./ui/styles.css";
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
  const identityService = await initializePersonIdentityRuntime(repository, getPlatformRecordSource());
  const currentAuthor = async () => {
    const actor = await getPersonIdentityService().currentActor();
    return { personId: actor.actorId, role: actor.role };
  };
  FeatureRecordService.setAuthorResolver(currentAuthor);
  initializeApplicationBusinessSettingsService(repository, assertBusinessSettingsRecordV1);
  const driverRecords = initializeApplicationDriverRecordsService(repository, assertDriverRecordV1);
  const vehicles = initializeApplicationVehicleService(repository, assertVehicleRecordV1);
  const workDriverSelection = new WorkDriverSelectionService(repository, undefined, undefined, currentAuthor);
  const adminAdapters = createAdminPresentationAdapters({ identity: identityService, records: repository, source: getPlatformRecordSource(), driverRecords, operatingConfiguration });
  const historicalCorrections = createBusinessExpenseHistoricalCorrections(
    repository, getApplicationRecordSource(), getPersonIdentityService(),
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
  const ensureSingleOperatorSetup = async (): Promise<void> => {
    const [activeDrivers, activeVehicles] = await Promise.all([
      driverRecords.list(), vehicles.list(),
    ]);
    const soleDrivers = activeDrivers.filter(row => row.data.lifecycleState === "active");
    const soleVehicles = activeVehicles.filter(row => row.data.lifecycleState === "active");
    if (soleDrivers.length === 1 && soleVehicles.length === 1) {
      const driver = soleDrivers[0];
      const vehicle = soleVehicles[0];
      const people = await identityService.listPeople();
      const existingLink = await getDriverPersonLink(repository, driver.data.driverId);
      let operator = existingLink
        ? people.find(person => person.personId === existingLink.personId)
        : undefined;
      if (existingLink && !operator) throw new Error("single_operator_linked_person_missing");
      if (!operator) {
        const activeAdmins = people.filter(person => person.status === "active" && person.roles.includes("admin"));
        if (activeAdmins.length > 1) {
          const matchingAdmins = activeAdmins.filter(person => person.displayName.trim().toLocaleLowerCase() === driver.data.name.trim().toLocaleLowerCase());
          if (matchingAdmins.length !== 1) throw new Error("single_operator_admin_identity_ambiguous");
          operator = matchingAdmins[0];
        } else {
          operator = activeAdmins[0] ?? undefined;
        }
        if (!operator) {
          const personId = ("operator-" + driver.data.driverId).replace(/[^A-Za-z0-9_-]/g, "-").slice(0, 128);
          operator = people.find(person => person.personId === personId);
          if (!operator) {
            operator = await identityService.registerPerson({
              schemaVersion: 1, personId, displayName: driver.data.name,
              roles: ["driver", "admin"], status: "active",
            });
          }
        }
      }
      if (operator.status !== "active") throw new Error("single_operator_identity_inactive");
      const roles = [...new Set([...operator.roles, "driver" as const, "admin" as const])];
      if (roles.length !== operator.roles.length) {
        operator = await identityService.updatePerson({ ...operator, roles });
      }
      if (!existingLink) {
        await saveDriverPersonLink(repository, getApplicationRecordSource(), driver.data.driverId, operator.personId);
      }
      await identityService.activate(operator.personId, "admin");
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
    }
  };
  await ensureSingleOperatorSetup().catch(error => console.error("Automatic operating setup recovery failed", error));
  window.addEventListener("work-operating-configuration-updated", event => {
    const complete = (event as CustomEvent<{ complete?: (error?: unknown) => void }>).detail?.complete;
    void ensureSingleOperatorSetup().then(
      () => {
        window.dispatchEvent(new Event("work-operating-configuration-ready"));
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
    repository, financeLoans, assertFinanceLoanPrepaymentStateV1, createLoanPrepaymentRevisionV1, undefined, currentAuthor, operatingConfiguration,
  );
  initializeApplicationFinanceLoanPaymentService(repository, financeLoans, undefined, financePrepayments, currentAuthor, operatingConfiguration);
  initializeApplicationFinanceLoanSettlementService(repository, financeLoans, financePrepayments, undefined, currentAuthor, operatingConfiguration);
  initializeApplicationComplianceService(repository, assertComplianceRecordV1, vehicles, undefined, operatingConfiguration);
  const complianceReviewEvents = new ComplianceOverlapReviewService(repository, {
    currentActor: async () => {
      const actor = await getPersonIdentityService().currentActor();
      return { actorId: actor.actorId, role: actor.role };
    },
  }, getApplicationRecordSource());
  initializeApplicationComplianceAnalysisService(
    getApplicationComplianceService(), complianceReviewEvents, getPersonIdentityService(), {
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
    repository, getPersonIdentityService(), getApplicationRecordSource(),
  );
  const tripFinancials = new TripFinancialService(
    repository, getApplicationRecordSource(), undefined, currentAuthor, tripFinancialCorrections,
  );
  const historicalTripBackfills = new HistoricalTripBackfillServiceV1(repository, {
    currentActor: async () => {
      const actor = await getPersonIdentityService().currentActor();
      return { role: actor.role, actorId: actor.actorId };
    },
  }, getApplicationRecordSource());
  const historicalTripBackfillCorrections = new HistoricalTripBackfillCorrectionServiceV1(
    repository, getPersonIdentityService(), getApplicationRecordSource(),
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
        <AdminServicesProvider services={adminServices} identityAdapter={adminAdapters.identity} maintenanceCorrections={adminAdapters.maintenance} complianceCorrections={adminAdapters.compliance} historicalTripBackfills={historicalTripBackfills}>
          <App runtimeRegistry={runtimeRegistry} platformRepository={repository} fullCostBreakeven={fullCostBreakeven} performanceCalculation={performanceCalculation} timelineEnrichment={businessExpenseEnrichmentQueue} />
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