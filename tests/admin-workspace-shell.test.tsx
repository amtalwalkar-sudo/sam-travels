import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { AdminWorkspaceShell } from "../apps/web/src/ui/AdminWorkspaceShell";

const sections = [
  { id: "vehicle", label: "Vehicle", summary: "MH01", content: createElement("p", null, "Vehicle records") },
  { id: "driver", label: "Driver", content: createElement("p", null, "Driver records") },
  { id: "compliance", label: "Compliance", content: createElement("p", null, "Compliance records") },
  { id: "costs", label: "Costs & EMI", content: createElement("p", null, "Finance records") },
];

describe("replaceable Business workspace shell", () => {
  it("renders exactly four grouped section contributions without depending on their implementation", () => {
    const markup = renderToStaticMarkup(createElement(AdminWorkspaceShell, { sections }));
    for (const section of sections) expect(markup).toContain(section.label);
    expect(markup).toContain('aria-label="Business sections"');
    expect(markup).toContain("Vehicle");
    expect(markup).toContain("Costs &amp; EMI");
    expect(sections).toHaveLength(4);
    expect(markup).toContain("<h2>Business</h2>");
    expect(markup).toContain('class="admin-replacement-summary">MH01</span>');
    expect(markup).toContain('aria-label="Vehicle" aria-describedby="admin-section-summary-vehicle"');
    expect(markup).not.toContain("Admin identity");
  });

  it("preserves the single-expanded-section interaction contract", () => {
    const markup = renderToStaticMarkup(createElement(AdminWorkspaceShell, {
      sections, initialExpandedSection: "costs",
    }));
    expect((markup.match(/aria-expanded="true"/g) ?? [])).toHaveLength(1);
    expect(markup).toContain('aria-controls="admin-section-panel-costs"');
    expect(markup).toContain('role="region" aria-labelledby="admin-section-trigger-costs"');
    expect(markup).toContain("Finance records");
    expect(markup).not.toContain("Vehicle records");
  });

  it("supports a fully collapsed initial presentation", () => {
    const markup = renderToStaticMarkup(createElement(AdminWorkspaceShell, {
      sections, initialExpandedSection: null,
    }));
    expect((markup.match(/aria-expanded="true"/g) ?? [])).toHaveLength(0);
    expect(markup).not.toContain("Finance records");
  });

  it("presents Driver and Vehicle as domain-owned profiles without manual assignment UI", async () => {
    const driver = await readFile("apps/web/src/ui/AdminDriverSection.tsx", "utf8");
    const vehicle = await readFile("apps/web/src/ui/AdminVehicleSection.tsx", "utf8");
    expect(driver).toContain("Driver profile, licence and contact details belong to the Driver");
    expect(driver).toContain("used automatically for Work");
    expect(driver).not.toContain("Assignment history");
    expect(driver).not.toContain("Retry automatic Work setup");
    expect(vehicle).toContain("vehicle-specific records belong to this Vehicle");
    expect(vehicle).toContain("no vehicle selection is needed");
    expect(driver).toContain("!formOpen && !operatingDriver");
    expect(driver).toContain("driver.data.lifecycleState === \"active\"");
    expect(driver).not.toContain("?? drivers[0]");
    expect(driver).toContain("Edit driver");
    expect(driver).not.toContain("drivers.map(driver =>");
    expect(vehicle).toContain("!formOpen && !operatingVehicle");
    expect(vehicle).toContain("Edit vehicle");
    expect(vehicle).toContain("autoStartOnEmpty");
    expect(driver).toContain("autoStartOnEmpty");
    const loanForm = await readFile("apps/web/src/ui/LoanDetailsForm.tsx", "utf8");
    expect(loanForm).toContain("autoStartOnEmpty && vehicleActive && draftsLoaded && drafts.length === 0");
    expect(vehicle).not.toContain("vehicles.map(vehicle =>");
  });

  it("supports real source-backed row summaries and direct first-time forms", async () => {
    const workspace = await readFile("apps/web/src/ui/AdminWorkspacePresentation.tsx", "utf8");
    const vehicle = await readFile("apps/web/src/ui/AdminVehicleSection.tsx", "utf8");
    const driver = await readFile("apps/web/src/ui/AdminDriverSection.tsx", "utf8");
    const compliance = await readFile("apps/web/src/ui/AdminComplianceSection.tsx", "utf8");
    const finance = await readFile("apps/web/src/ui/AdminFinanceSection.tsx", "utf8");
    const preBusiness = await readFile("apps/web/src/ui/PreBusinessCostSection.tsx", "utf8");
    expect(workspace).toContain("summary: vehicleSummary");
    expect(workspace).toContain("summary: driverSummary");
    expect(workspace).toContain("summary: complianceSummary");
    expect(workspace).toContain("summary: costsSummary");
    expect(workspace).toContain("<PreBusinessCostSection />");
    expect(vehicle).toContain("autoStartOnEmpty && !loading && !loadFailed");
    expect(driver).toContain("autoStartOnEmpty && loaded && drivers.length === 0");
    expect(compliance).toContain("autoStartOnEmpty&&loaded&&vehicleId&&records.length===0");
    expect(finance).toContain("onSummaryChange?.(loanRecords.length");
    expect(preBusiness).toContain("PRE_BUSINESS_COST_FORM_V1");
    expect(preBusiness).toContain("Add pre-business cost");
  });

  it("does not render a person identity or Admin setup panel", () => {
    const markup = renderToStaticMarkup(createElement(AdminWorkspaceShell, { sections }));
    expect(markup).not.toContain("identity-panel");
    expect(markup).not.toContain("Admin identity");
    expect(markup).toContain('aria-label="Business sections"');
  });
});
