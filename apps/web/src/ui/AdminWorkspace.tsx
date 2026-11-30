import { AdminWorkspaceShell } from "./AdminWorkspaceShell";
import { BusinessSetupSection } from "./AdminBusinessSetupSection";
import { VehicleSection } from "./AdminVehicleSection";
import { BusinessStartDateCostAllocationPanel } from "./BusinessStartDateCostAllocationPanel";
import { DriverSection } from "./AdminDriverSection";
import { ComplianceSection } from "./AdminComplianceSection";
import { MaintenanceSection } from "./AdminMaintenance";
import { AdminFinanceSection } from "./AdminFinanceSection";
import { useAdminIdentityAdapter } from "./admin-services-context";
import { PersonIdentityPanel } from "./PersonIdentityPanel";
import { TrafficChallanSection } from "./AdminTrafficChallanSection";
import { AdminPerformanceSettingsSection } from "./AdminPerformanceSettingsSection";
import { AdminHistoricalTripBackfillSection } from "./AdminHistoricalTripBackfillSection";
import { TripFinancialCorrectionSection } from "./TripFinancialCorrectionSection";

export function AdminWorkspace({ initialExpandedSection = "finance" }: { initialExpandedSection?: string }) {
  const identityAdapter = useAdminIdentityAdapter();
  const sections = [
    { id: "business-setup", label: "Business setup", content: <><BusinessSetupSection /><BusinessStartDateCostAllocationPanel /></> },
    { id: "vehicle", label: "Vehicle", content: <VehicleSection /> },
    { id: "driver", label: "Driver", content: <><DriverSection /><AdminHistoricalTripBackfillSection /><TripFinancialCorrectionSection /></> },
    { id: "compliance", label: "Compliance", content: <><ComplianceSection /><TrafficChallanSection /></> },
    { id: "finance", label: "Finance", content: <><AdminFinanceSection /><AdminPerformanceSettingsSection /></> },
    { id: "maintenance", label: "Maintenance", content: <MaintenanceSection /> },
  ];
  return <AdminWorkspaceShell identityPanel={<PersonIdentityPanel adapter={identityAdapter} />}
    sections={sections} initialExpandedSection={initialExpandedSection} />;
}
