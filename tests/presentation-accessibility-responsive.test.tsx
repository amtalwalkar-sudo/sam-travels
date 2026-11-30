import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { ApplicationShell } from "../apps/web/src/ui/ApplicationShell";
import { primaryShellDefinition } from "../apps/web/src/ui/primary-shell-definition";
import { defineApplicationShell } from "../packages/presentation/src/shell-contracts";

describe("application shell accessibility and responsive contract", () => {
  it("exposes named navigation, current destination, and an expandable settings control", () => {
    const markup = renderToStaticMarkup(createElement(ApplicationShell, {
      shellDefinition: primaryShellDefinition,
      activeScreen: "Drive",
      onNavigate: () => undefined,
      settingsContent: createElement("p", null, "Settings content"),
      children: createElement("section", null, "Drive content"),
    }));
    expect(markup).toContain('<nav class="bottom-navigation" aria-label="Primary navigation">');
    expect(markup).toContain('aria-current="page"');
    expect(markup).toContain('aria-label="Settings"');
    expect(markup).toContain('aria-expanded="false"');
    expect(markup).toContain('aria-controls="application-settings"');
    expect((markup.match(/class="bottom-navigation-item/g) ?? []).length).toBe(4);
  });

  it("renders application-registered destinations without owning their identity", () => {
    const alternateDefinition = defineApplicationShell({
      id: "sam-travels.replacement-shell-fixture", version: 1, initialScreen: "Overview",
      navigation: [{ screen: "Overview", label: "Overview", icon: "overview" }, { screen: "Records", label: "Records", icon: "records" }] as const,
    });
    const markup = renderToStaticMarkup(createElement(ApplicationShell, {
      shellDefinition: alternateDefinition, activeScreen: "Overview", onNavigate: () => undefined,
      settingsContent: createElement("p", null, "Settings"), children: createElement("p", null, "Overview content"),
    }));
    expect(markup).toContain(">Overview</span>");
    expect(markup).toContain(">Records</span>");
    expect(markup).toContain('aria-current="page"');
    expect(markup).not.toContain(">Drive</span>");
  });

  it("keeps the shell renderer free of feature implementations and destination registration", async () => {
    const source = await readFile("apps/web/src/ui/ApplicationShell.tsx", "utf8");
    expect(source).not.toContain("packages/features/");
    expect(source).not.toContain("primaryShellDefinition");
  });

  it("retains narrow-viewport, safe-area, focus-visible and touch-target rules", async () => {
    const css = await readFile("apps/web/src/ui/styles.css", "utf8");
    expect(css).toMatch(/@media\s*\(max-width:\s*380px\)/);
    expect(css).toContain("env(safe-area-inset-bottom)");
    expect(css).toContain(".bottom-navigation-item:focus-visible");
    expect(css).toMatch(/\.bottom-navigation-item\{[^}]*min-height:\s*(54|58)px/s);
    expect(css).toContain("100dvh");
  });

  it("loads the shared visual tokens and preserves expanded shell layouts", async () => {
    const [shellCss, tokensCss, timelineCss] = await Promise.all([
      readFile("apps/web/src/ui/styles.css", "utf8"),
      readFile("apps/web/src/ui/presentation-tokens.css", "utf8"),
      readFile("packages/features/timeline/presentation/timeline.css", "utf8"),
    ]);
    expect(shellCss.startsWith('@import "./presentation-tokens.css";')).toBe(true);
    expect(tokensCss).toContain("--st-brand:");
    expect(tokensCss).toContain("--st-control-height:");
    expect(tokensCss).toContain("--st-focus-ring:");
    expect(tokensCss).toContain("--st-on-dark-canvas:");
    expect(tokensCss).toContain("--st-focus-ring-on-dark:");
    expect(timelineCss).toContain("var(--st-on-dark-");
    expect(timelineCss).toContain("font-family:var(--st-font-sans)");
    expect(timelineCss).toContain("min-height:var(--st-control-height)");
    expect(shellCss).toContain("@media(min-width:900px)");
    expect(shellCss).toContain(".screen-scroll{padding-right:clamp(24px,4vw,44px)");
  });

  it("keeps Admin form actions reachable and consistently sized", async () => {
    const css = await readFile("apps/web/src/ui/AdminFormControls.css", "utf8");
    expect(css).toContain(".loan-form-actions{position:sticky");
    expect(css).toContain("env(safe-area-inset-bottom)");
    expect(css).toContain("min-height:var(--st-action-height,52px)");
    expect(css).toContain('.admin-capability-form>button[type="submit"]');
  });

  it("provides one shared sticky action footer for driver and Admin forms", async () => {
    const [tokensCss, fuelForm, driverForms] = await Promise.all([
      readFile("apps/web/src/ui/presentation-tokens.css", "utf8"),
      readFile("apps/web/src/ui/FuelEntryPanel.tsx", "utf8"),
      readFile("packages/features/work/presentation/DriverWorkflowPanel.tsx", "utf8"),
    ]);
    expect(tokensCss).toContain(".form-action-footer{");
    expect(tokensCss).toContain("bottom:calc(8px + env(safe-area-inset-bottom))");
    expect(fuelForm).toContain('className="form-action-footer"');
    expect(driverForms).toContain('className="form-action-footer"');
  });
  it("does not clip sticky Admin form footers inside expandable sections", async () => {
    const css = await readFile("apps/web/src/ui/AdminWorkspaceShell.css", "utf8");
    expect(css).toContain(".admin-replacement-section{min-width:0;overflow:visible");
  });
});
