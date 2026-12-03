import { describe, expect, it, vi } from "vitest";
import { createDeviceReadinessResumeHandler, refreshDeviceReadiness } from "../apps/web/src/ui/device-readiness-prompt-behavior";

describe("Device Readiness return from Android Settings", () => {
  it("rechecks when the WebView regains focus or visibility", () => {
    const refresh = vi.fn().mockResolvedValue(undefined);
    const handler = createDeviceReadinessResumeHandler(refresh, () => "visible");
    handler(); // window focus
    handler(); // document visibilitychange
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it("does not run a readiness check while the WebView remains hidden", () => {
    const refresh = vi.fn().mockResolvedValue(undefined);
    const handler = createDeviceReadinessResumeHandler(refresh, () => "hidden");
    handler();
    expect(refresh).not.toHaveBeenCalled();
  });
});

describe("Device Readiness refresh feedback lifecycle", () => {
  it("settles a failed check with visible retry guidance, then clears it after a successful retry", async () => {
    let checking = true;
    let message = "";
    let applied: { ready: boolean } | undefined;

    await refreshDeviceReadiness(
      async () => { throw new Error("native_status_unavailable"); },
      (status) => { applied = status; },
      () => { message = "Phone settings could not be checked. Tap Phone settings to retry."; },
      () => { checking = false; },
    );

    expect(checking).toBe(false);
    expect(message).toContain("Tap Phone settings to retry");
    expect(applied).toBeUndefined();

    checking = true;
    await refreshDeviceReadiness(
      async () => ({ ready: true }),
      (status) => { applied = status; message = ""; },
      () => { message = "Phone settings could not be checked. Tap Phone settings to retry."; },
      () => { checking = false; },
    );

    expect(checking).toBe(false);
    expect(applied).toEqual({ ready: true });
    expect(message).toBe("");
  });

  it("always clears the pending state when applying a successful result throws", async () => {
    let finished = false;
    await refreshDeviceReadiness(
      async () => ({ ready: true }),
      () => { throw new Error("render_projection_failed"); },
      () => {},
      () => { finished = true; },
    );
    expect(finished).toBe(true);
  });
});
