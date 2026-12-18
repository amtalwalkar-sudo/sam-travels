import type { getApplicationBusinessSettingsService } from "./business-settings-runtime";
import type { SharedFormRuntime } from "./shared-form-runtime";
import type { getApplicationVehicleService } from "./vehicle-runtime";
import type { getApplicationDriverRecordsService } from "./driver-records-runtime";
import type { getApplicationDriverAssignmentService } from "./driver-assignment-runtime";
import type { getApplicationComplianceService } from "./compliance-runtime";
import type { getApplicationComplianceAnalysisService } from "./compliance-analysis-runtime";
import type { getApplicationMaintenanceService } from "./maintenance-runtime";
import type { getApplicationFinanceLoanService } from "./finance-loan-runtime";
import type { getApplicationFinanceLoanPaymentService } from "./finance-loan-payment-runtime";
import type { getApplicationFinanceLoanPrepaymentService } from "./finance-loan-prepayment-runtime";
import type { getApplicationFinanceLoanSettlementService } from "./finance-loan-settlement-runtime";
import type { getApplicationRecordSource } from "./platform-context";
import type { BusinessStartDateCostAllocationService } from "./business-start-date-cost-allocation-service";
import type { getApplicationBusinessExpensesService } from "./business-expenses-runtime";
import type { PerformanceAdminSettingsServiceV1 } from "./performance-admin-settings-service";
import type { PerformanceCalculationServiceV1 } from "./performance-calculation-service";
import type { WorkDriverSelectionService } from "./work-driver-selection-service";
import type { OperatingConfigurationServiceV1 } from "./operating-configuration-service";

/**
 * Explicit application-service dependencies supplied by the composition root
 * to the Admin presentation. UI components never locate global services.
 */
export type AdminPresentationServices = Readonly<{
  formRuntime: SharedFormRuntime;
  operatingConfiguration: OperatingConfigurationServiceV1;
  businessSettings: ReturnType<typeof getApplicationBusinessSettingsService>;
  costAllocation: BusinessStartDateCostAllocationService;
  vehicles: ReturnType<typeof getApplicationVehicleService>;
  driverRecords: ReturnType<typeof getApplicationDriverRecordsService>;
  driverAssignments: ReturnType<typeof getApplicationDriverAssignmentService>;
  workDriverSelection: WorkDriverSelectionService;
  compliance: ReturnType<typeof getApplicationComplianceService>;
  complianceAnalysis: ReturnType<typeof getApplicationComplianceAnalysisService>;
  maintenance: ReturnType<typeof getApplicationMaintenanceService>;
  financeLoans: ReturnType<typeof getApplicationFinanceLoanService>;
  financeLoanPayments: ReturnType<typeof getApplicationFinanceLoanPaymentService>;
  financeLoanPrepayments: ReturnType<typeof getApplicationFinanceLoanPrepaymentService>;
  financeLoanSettlements: ReturnType<typeof getApplicationFinanceLoanSettlementService>;
  recordSource: ReturnType<typeof getApplicationRecordSource>;
  businessExpenses: ReturnType<typeof getApplicationBusinessExpensesService>;
  performanceSettings: PerformanceAdminSettingsServiceV1;
  performanceCalculation: PerformanceCalculationServiceV1;
  /** Retry GPS evidence for an existing Fuel purchase without resubmitting it. */
  retryFuelLocationCapture?: (purchaseId: string) => Promise<boolean>;
  getFuelLocationCaptureStatus?: (purchaseId: string) => Promise<string>;
}>;
