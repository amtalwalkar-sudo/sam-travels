import React from "react";
import { createRoot } from "react-dom/client";
import { PLATFORM_FEE_FORM_V1, type AdminPresentationServices } from "../packages/application/src";
import { AdminServicesProvider } from "../apps/web/src/ui/admin-services-context";
import { ExpenseEntryForm } from "../apps/web/src/ui/AdminExpenseEntryForm";

declare global {
  interface Window { __adminSaveAttempts: number; __adminDurableCommits: number; }
}
window.__adminSaveAttempts = 0;
window.__adminDurableCommits = 0;

const initialValues = {
  businessDate: "2026-12-03",
  vehicleId: "vehicle:acceptance",
  amountRupees: 125,
  reference: "A15-ADMIN-RETRY",
  description: "Controlled acceptance record",
};
const runtime = {
  listDrafts: async () => [],
  open: async () => ({ id: "admin-a15-platform-fee", status: "editing", values: initialValues, updatedAt: "2026-12-03T00:00:00.000Z" }),
  update: async (_definition: unknown, copy: any, field: string, value: unknown) => ({
    ...copy, values: { ...copy.values, [field]: value }, updatedAt: new Date().toISOString(),
  }),
  save: async () => {
    window.__adminSaveAttempts += 1;
    await new Promise(resolve => setTimeout(resolve, 350));
    if (window.__adminSaveAttempts === 1) throw new Error("Controlled Admin persistence failure");
    window.__adminDurableCommits += 1;
    return { committed: true };
  },
};
const services = {
  formRuntime: runtime,
  operatingConfiguration: { getVehicleForReadOnly: async () => ({ vehicleId: "vehicle:acceptance" }) },
  vehicles: {}, businessSettings: {}, costAllocation: {}, driverRecords: {}, driverAssignments: {},
  workDriverSelection: {}, recordSource: {}, compliance: {}, complianceAnalysis: {}, maintenance: {},
  financeLoans: {}, financeLoanPayments: {}, financeLoanPrepayments: {}, financeLoanSettlements: {},
  businessExpenses: {}, retryFuelLocationCapture: async () => undefined, getFuelLocationCaptureStatus: async () => null,
  performanceSettings: {}, performanceCalculation: {},
} as unknown as AdminPresentationServices;
const root = createRoot(document.getElementById("root")!);
root.render(<AdminServicesProvider services={services} identityAdapter={{} as any}
  maintenanceCorrections={{} as any} complianceCorrections={{} as any}>
  <ExpenseEntryForm definition={PLATFORM_FEE_FORM_V1} heading="Platform Fee" description="Controlled persistence acceptance." />
</AdminServicesProvider>);
