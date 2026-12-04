import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ApplicationShell, primaryShellDefinition } from "../apps/web/src/ui/ApplicationShell";
import { resolvePrimaryScreen } from "../apps/web/src/ui/App";

describe("primary screen URL restoration", () => {
  it("restores supported screens from the URL hash", () => {
    expect(resolvePrimaryScreen("#timeline")).toBe("Timeline");
    expect(resolvePrimaryScreen("#performance")).toBe("Performance");
    expect(resolvePrimaryScreen("#admin")).toBe("Admin");
    expect(resolvePrimaryScreen("#drive")).toBe("Drive");
  });
  it("falls back safely for empty or unknown hashes", () => {
    expect(resolvePrimaryScreen("")).toBe("Drive");
    expect(resolvePrimaryScreen("#unknown")).toBe("Drive");
  });
});

describe("business navigation presentation", () => {
  it("uses Business rather than an Admin identity label", () => {
    const markup = renderToStaticMarkup(createElement(ApplicationShell, {
      shellDefinition: primaryShellDefinition,
      activeScreen: "Admin",
      onNavigate: () => undefined,
      settingsContent: createElement("p", null, "Settings"),
      children: createElement("p", null, "Business content"),
    }));
    expect(markup).toContain(">Business</span>");
    expect(markup).not.toContain(">Admin</span>");
  });
});
