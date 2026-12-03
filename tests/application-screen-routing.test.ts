import { describe, expect, it } from "vitest";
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
