import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

function source(path: string): string {
  return readFileSync(new URL(path, import.meta.url), "utf8");
}

describe("Admin presentation dependency boundaries", () => {
  it("keeps the replacement shell independent of application and persistence internals", () => {
    const shell = source("../apps/web/src/ui/AdminWorkspaceShell.tsx");
    for (const forbidden of ["packages/application", "packages/core", "packages/storage", "useAdminServices(", "Repository", "localStorage", "indexedDB"]) {
      expect(shell).not.toContain(forbidden);
    }
  });

  it("keeps the floating Fuel entry launcher off the Business/Admin form surface", () => {
    const app = source("../apps/web/src/ui/App.tsx");
    expect(app).toContain('{activeScreen !== "Admin" && <FuelEntryPanel />}');
  });

  it("keeps the Admin workspace as a composition-only shell", () => {
    const workspace = source("../apps/web/src/ui/AdminWorkspace.tsx");
    for (const forbidden of ["AdminPresentationServices", "financeLoans", "financeLoanPrepayments", "useAdminWorkspaceServices", "AtomicRecordRepository"]) {
      expect(workspace).not.toContain(forbidden);
    }
    expect(workspace).toContain("AdminWorkspacePresentation");
    const presentation = source("../apps/web/src/ui/AdminWorkspacePresentation.tsx");
    for (const section of ["AdminBusinessSetupSection", "AdminVehicleSection", "AdminDriverSection",
      "AdminComplianceSection", "AdminFinanceSection", "AdminMaintenance", "PreBusinessCostSection"]) {
      expect(presentation).toContain(section);
    }
  });

  it("keeps independently owned Admin section modules and expense forms separate", () => {
    expect(source("../apps/web/src/ui/AdminBusinessSetupSection.tsx")).toContain("useAdminBusinessSetupServices");
    expect(source("../apps/web/src/ui/AdminVehicleSection.tsx")).toContain("useAdminVehicleServices");
    expect(source("../apps/web/src/ui/AdminDriverSection.tsx")).toContain("useAdminDriverServices");
    expect(source("../apps/web/src/ui/AdminComplianceSection.tsx")).toContain("useAdminComplianceServices");
    expect(source("../apps/web/src/ui/AdminFinanceSection.tsx")).toContain("useAdminWorkspaceServices");
    expect(source("../apps/web/src/ui/AdminPlatformFeeSection.tsx")).toContain("PLATFORM_FEE_FORM_V1");
    expect(source("../apps/web/src/ui/AdminMiscBusinessExpenseSection.tsx")).toContain("MISC_BUSINESS_EXPENSE_FORM_V1");
    expect(source("../apps/web/src/ui/AdminTrafficChallanSection.tsx")).toContain("TRAFFIC_CHALLAN_FORM_V1");
  });

  it("removes the obsolete Person Identity panel and adapter from the active workspace", () => {
    const workspace = source("../apps/web/src/ui/AdminWorkspace.tsx");
    const context = source("../apps/web/src/ui/admin-services-context.tsx");
    expect(workspace).not.toContain("PersonIdentityPanel");
    expect(context).not.toContain("useAdminIdentityAdapter");
    expect(context).not.toContain("identityAdapter");
  });

  it("keeps Maintenance correction service construction outside React presentation", () => {
    const correction = source("../apps/web/src/ui/MaintenanceExpenseCorrection.tsx");
    const section = source("../apps/web/src/ui/AdminMaintenance.tsx");
    for (const forbidden of ["AtomicRecordBatchRepository", "new HistoricalCorrectionService", "getPersonIdentityService", "createMaintenanceExpenseCorrectionService"]) {
      expect(correction).not.toContain(forbidden);
      expect(section).not.toContain(forbidden);
    }
    expect(section).toContain("useAdminMaintenanceCorrectionAdapter");
  });

  it("prevents Admin section components from using the broad service-container hook", () => {
    const files = [
      "AdminComplianceOverview.tsx", "AdminMaintenance.tsx",
      "LoanDetailsForm.tsx", "LoanPaymentsPanel.tsx", "useLoanFormDrafts.ts",
    ];
    for (const file of files) {
      expect(source("../apps/web/src/ui/" + file)).not.toContain("useAdminServices(");
    }
  });
  it("keeps person identity out of startup and the active business workspace", () => {
    const main = source("../apps/web/src/main.tsx");
    const workspace = source("../apps/web/src/ui/AdminWorkspace.tsx");
    const context = source("../apps/web/src/ui/admin-services-context.tsx");
    expect(main).not.toContain("initializePersonIdentityRuntime");
    expect(main).not.toContain("getPersonIdentityService");
    expect(workspace).not.toContain("PersonIdentityPanel");
    expect(context).not.toContain("useAdminIdentityAdapter");
    expect(context).not.toContain("identityAdapter");
  });

});

  it("exposes only owner-specific section adapters, not a shared broad services hook", () => {
    const context = source("../apps/web/src/ui/admin-services-context.tsx");
    expect(context).not.toContain("export function useAdminServices(");
    for (const hook of [
      "useAdminBusinessSetupServices", "useAdminVehicleServices", "useAdminDriverServices",
      "useAdminComplianceServices", "useAdminMaintenanceServices", "useAdminFinanceServices",
      "useAdminFormRuntime", "useAdminMaintenanceCorrectionAdapter",
    ]) expect(context).toContain(hook);
    const sectionConsumers = [
      ["AdminBusinessSetupSection.tsx", "useAdminBusinessSetupServices"],
      ["AdminVehicleSection.tsx", "useAdminVehicleServices"],
      ["AdminDriverSection.tsx", "useAdminDriverServices"],
      ["AdminComplianceSection.tsx", "useAdminComplianceServices"],
      ["AdminFinanceSection.tsx", "useAdminWorkspaceServices"],
      ["AdminMaintenance.tsx", "useAdminMaintenanceServices"],
      ["AdminPlatformFeeSection.tsx", "ExpenseEntryForm"],
      ["AdminMiscBusinessExpenseSection.tsx", "ExpenseEntryForm"],
      ["AdminTrafficChallanSection.tsx", "ExpenseEntryForm"],
    ] as const;
    for (const [file, hook] of sectionConsumers) {
      expect(source("../apps/web/src/ui/" + file)).toContain(hook);
    }
  });
