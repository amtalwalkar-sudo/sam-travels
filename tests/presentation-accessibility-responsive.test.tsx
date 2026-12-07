import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { ApplicationShell, primaryShellDefinition } from "../apps/web/src/ui/ApplicationShell";

describe("application shell accessibility and responsive contract", () => {
  it("exposes named navigation, current destination, an expandable settings control, and the global status slot", () => {
    const markup = renderToStaticMarkup(createElement(ApplicationShell, {
      shellDefinition: primaryShellDefinition,
      activeScreen: "Drive",
      onNavigate: () => undefined,
      settingsContent: createElement("p", null, "Settings content"),
      globalStatusContent: createElement("p", null, "Workspace recovering"),
      children: createElement("section", null, "Drive content"),
    }));
    expect(markup).toContain('<nav class="bottom-navigation" aria-label="Primary navigation">');
    expect(markup).toContain('aria-current="page"');
    expect(markup).toContain('aria-label="Settings"');
    expect(markup).toContain('aria-expanded="false"');
    expect(markup).toContain('aria-controls="application-settings"');
    expect(markup).toContain('class="shell-global-status" role="status" aria-live="polite"');
    expect(markup).toContain("Workspace recovering");
    expect((markup.match(/class="bottom-navigation-item/g) ?? []).length).toBe(4);
  });

  it("retains narrow-viewport, safe-area, focus-visible and touch-target rules", async () => {
    const [baseCss, themeCss] = await Promise.all([
      readFile("apps/web/src/ui/styles.css", "utf8"),
      readFile("apps/web/src/ui/shell-theme.css", "utf8"),
    ]);
    const css = baseCss + "\n" + themeCss;
    expect(css).toMatch(/@media\s*\(max-width:\s*380px\)/);
    expect(css).toContain("env(safe-area-inset-bottom)");
    expect(css).toContain(".bottom-navigation-item:focus-visible");
    expect(css).toMatch(/\.bottom-navigation-item\{[^}]*min-height:\s*(54|58)px/s);
    expect(css).toContain("100dvh");
    expect(css).toContain("--app-safe-area-top");
    expect(css).toContain("--app-safe-area-bottom");
  });

  it("provides a wide-screen navigation rail without changing the four destinations", async () => {
    const themeCss = await readFile("apps/web/src/ui/shell-theme.css", "utf8");
    expect(themeCss).toMatch(/@media\s*\(min-width:\s*760px\)/);
    expect(themeCss).toContain("grid-template-columns: var(--app-sidebar-width) minmax(0, 1fr)");
    expect(themeCss).toContain("flex-direction: column");
    expect(primaryShellDefinition.navigation.map(item => item.screen)).toEqual([
      "Drive", "Timeline", "Performance", "Admin",
    ]);
    expect(primaryShellDefinition.navigation.map(item => item.label)).toEqual([
      "Drive", "Timeline", "Performance", "Business",
    ]);
  });
});
