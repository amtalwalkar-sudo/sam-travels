import React from "react";
import { createRoot } from "react-dom/client";
import type { AdminPresentationServices } from "../packages/application/src";
import { AdminServicesProvider } from "../apps/web/src/ui/admin-services-context";
import { FuelEntryPanel } from "../apps/web/src/ui/FuelEntryPanel";

declare global { interface Window { __fuelSubmitAttempts: number; __fuelDurableCommits: number; } }
window.__fuelSubmitAttempts = 0;
window.__fuelDurableCommits = 0;
const vehicle = { id: "vehicle:fuel-a15", revision: 1, data: {
  lifecycleState: "active", registrationNumber: "MH-A15-TEST", make: "Tata", model: "Tiago",
} };
let draftSequence = 0;
const formRuntime = {
  listDrafts: async () => [],
  open: async () => ({ instanceId: "fuel-a15-" + (++draftSequence), status: "editing", values: {}, revision: 1, updatedAt: "2026-12-03T00:00:00.000Z" }),
  update: async (_definition: unknown, copy: any, field: string, value: unknown) => ({
    ...copy, values: { ...copy.values, [field]: value }, revision: copy.revision + 1,
  }),
  submit: async () => {
    window.__fuelSubmitAttempts += 1;
    await new Promise(resolve => setTimeout(resolve, 400));
    if (window.__fuelSubmitAttempts === 1) throw new Error("Controlled Fuel persistence failure");
    window.__fuelDurableCommits += 1;
    return { committed: true };
  },
};
const services = {
  formRuntime,
  vehicles: { list: async () => [vehicle] },
  operatingConfiguration: {
    getVehicleForReadOnly: async () => ({ vehicleId: vehicle.id, vehicleRevision: vehicle.revision }),
    get: async () => ({ vehicleId: vehicle.id, vehicleRevision: vehicle.revision }),
    assertCurrent: async () => undefined,
  },
  businessExpenses: {
    listFuelPurchases: async () => [],
    listFuelReadModels: async () => ({ fuelPurchases: [], fuelCostRates: [], dailyExpenseOutputs: [] }),
  },
  retryFuelLocationCapture: async () => undefined,
  getFuelLocationCaptureStatus: async () => null,
  businessSettings: {}, costAllocation: {}, driverRecords: {}, driverAssignments: {}, workDriverSelection: {},
  recordSource: {}, compliance: {}, complianceAnalysis: {}, maintenance: {}, financeLoans: {},
  financeLoanPayments: {}, financeLoanPrepayments: {}, financeLoanSettlements: {}, performanceSettings: {}, performanceCalculation: {},
} as unknown as AdminPresentationServices;
createRoot(document.getElementById("root")!).render(<AdminServicesProvider services={services} identityAdapter={{} as any}
  maintenanceCorrections={{} as any} complianceCorrections={{} as any}>
  <FuelEntryPanel />
</AdminServicesProvider>);
