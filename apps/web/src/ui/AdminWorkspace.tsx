import { useState } from "react";
import { AdminWorkspaceShell } from "./AdminWorkspaceShell";
import { BusinessSetupSection } from "./AdminBusinessSetupSection";
import { VehicleSection } from "./AdminVehicleSection";
import { BusinessStartDateCostAllocationPanel } from "./BusinessStartDateCostAllocationPanel";
import { DriverSection } from "./AdminDriverSection";
import { ComplianceSection } from "./AdminComplianceSection";
import { MaintenanceSection } from "./AdminMaintenance";
import { AdminFinanceSection } from "./AdminFinanceSection";
import { PreBusinessCostSection } from "./PreBusinessCostSection";
import { TrafficChallanSection } from "./AdminTrafficChallanSection";
import { AdminPerformanceSettingsSection } from "./AdminPerformanceSettingsSection";
import { AdminHistoricalTripBackfillSection } from "./AdminHistoricalTripBackfillSection";
import { TripFinancialCorrectionSection } from "./TripFinancialCorrectionSection";

export function AdminWorkspace() {
  const [vehicleSummary, setVehicleSummary] = useState("");
  const [driverSummary, setDriverSummary] = useState("");
  const [complianceSummary, setComplianceSummary] = useState("");
  const [costsSummary, setCostsSummary] = useState("");

  // Four presentation rows compose existing capability-owned sections.
  // Work, Performance and global Settings retain their existing owners/routes.
  const sections = [
    { id: "vehicle", label: "Vehicle", summary: vehicleSummary, content: <>
      <BusinessSetupSection />
      <VehicleSection autoStartOnEmpty onSummaryChange={setVehicleSummary} />
      <BusinessStartDateCostAllocationPanel />
      <MaintenanceSection />
    </> },
    { id: "driver", label: "Driver", summary: driverSummary, content: <>
      <DriverSection autoStartOnEmpty onSummaryChange={setDriverSummary} />
      <AdminHistoricalTripBackfillSection />
      <TripFinancialCorrectionSection />
      <AdminPerformanceSettingsSection />
    </> },
    { id: "compliance", label: "Compliance", summary: complianceSummary, content: <>
      <ComplianceSection autoStartOnEmpty onSummaryChange={setComplianceSummary} />
      <TrafficChallanSection />
    </> },
    { id: "costs", label: "Costs & EMI", summary: costsSummary, content: <>
      <AdminFinanceSection onSummaryChange={setCostsSummary} />
      <PreBusinessCostSection />
    </> },
  ];
  return <AdminWorkspaceShell sections={sections} initialExpandedSection={null} />;
}
