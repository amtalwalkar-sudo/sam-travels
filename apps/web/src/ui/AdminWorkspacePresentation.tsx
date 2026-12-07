import { useEffect, useState } from "react";
import { useAdminVehicleServices, useAdminDriverServices, useAdminComplianceServices, useAdminWorkspaceServices } from "./admin-services-context";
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

export function AdminWorkspacePresentation() {
  const [vehicleSummary, setVehicleSummary] = useState("");
  const [driverSummary, setDriverSummary] = useState("");
  const [complianceSummary, setComplianceSummary] = useState("");
  const [costsSummary, setCostsSummary] = useState("");
  const vehicleServices = useAdminVehicleServices();
  const driverServices = useAdminDriverServices();
  const complianceServices = useAdminComplianceServices();
  const workspaceServices = useAdminWorkspaceServices();

  // Load source-backed header values even while all four rows are collapsed.
  useEffect(() => {
    let current = true;
    void Promise.all([
      vehicleServices.vehicles.list().catch(() => []),
      driverServices.driverRecords.list().catch(() => []),
      driverServices.workDriverSelection.getSelectedDriver().catch(() => undefined),
      complianceServices.complianceAnalysis.getOverview().catch(() => undefined),
      workspaceServices.financeLoans.list().catch(() => []),
    ]).then(([vehicles, drivers, selectedDriver, complianceOverview, loans]) => {
      if (!current) return;
      const vehicle = vehicles.find(item => item.data.lifecycleState === "active") ?? vehicles[0];
      const driver = drivers.find(item => item.data.driverId === selectedDriver?.driverId && item.data.lifecycleState === "active")
        ?? drivers.find(item => item.data.lifecycleState === "active");
      setVehicleSummary(vehicle?.data.registrationNumber ?? "");
      setDriverSummary(driver?.data.name ?? "");
      setComplianceSummary(complianceOverview?.records.length ? `${complianceOverview.records.length} ${complianceOverview.records.length === 1 ? "record" : "records"}` : "");
      setCostsSummary(loans.length ? `${loans.length} loan${loans.length === 1 ? "" : "s"}` : "");
    });
    return () => { current = false; };
  }, [vehicleServices, driverServices, complianceServices, workspaceServices]);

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
