import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { AdminWorkspaceShell } from "../apps/web/src/ui/AdminWorkspaceShell";

const sections = [
  { id: "business-setup", label: "Business setup", content: createElement("p", null, "Business settings") },
  { id: "vehicle", label: "Vehicle", content: createElement("p", null, "Vehicle records") },
  { id: "driver", label: "Driver", content: createElement("p", null, "Driver records") },
  { id: "compliance", label: "Compliance", content: createElement("p", null, "Compliance records") },
  { id: "finance", label: "Finance", content: createElement("p", null, "Finance records") },
  { id: "maintenance", label: "Maintenance", content: createElement("p", null, "Maintenance records") },
];

describe("replaceable Business workspace shell", () => {
  it("renders the six section contributions without depending on their implementation", () => {
    const markup = renderToStaticMarkup(createElement(AdminWorkspaceShell, { sections }));
    for (const section of sections) expect(markup).toContain(`>${section.label}</span>`);
    expect(markup).toContain('aria-label="Business sections"');
    expect(markup).toContain("Business-wide records and corrections belong to the business, not a person.");
    expect(markup).toContain("Vehicle records belong to the Vehicle; driving records belong to the Driver.");
    expect(markup).toContain("<h2>Business</h2>");
    expect(markup).not.toContain("Admin identity");
  });

  it("preserves the single-expanded-section interaction contract", () => {
    const markup = renderToStaticMarkup(createElement(AdminWorkspaceShell, {
      sections, initialExpandedSection: "finance",
    }));
    expect((markup.match(/aria-expanded="true"/g) ?? [])).toHaveLength(1);
    expect(markup).toContain('aria-controls="admin-section-panel-finance"');
    expect(markup).toContain('role="region" aria-labelledby="admin-section-trigger-finance"');
    expect(markup).toContain("Finance records");
    expect(markup).not.toContain("Business settings");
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
    expect(vehicle).not.toContain("vehicles.map(vehicle =>");
  });

  it("does not render a person identity or Admin setup panel", () => {
    const markup = renderToStaticMarkup(createElement(AdminWorkspaceShell, { sections }));
    expect(markup).not.toContain("identity-panel");
    expect(markup).not.toContain("Admin identity");
    expect(markup).toContain('aria-label="Business sections"');
  });
});
