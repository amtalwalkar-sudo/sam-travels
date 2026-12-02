import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { startAutomaticBusinessExpenseLocationEnrichment } from "../apps/web/src/business-expense-enrichment-runtime";

type Listener = (event: Event) => void;
function eventTarget() {
  const listeners = new Map<string, Set<Listener>>();
  return {
    addEventListener(type: string, listener: Listener) {
      const bucket = listeners.get(type) ?? new Set<Listener>();
      bucket.add(listener);
      listeners.set(type, bucket);
    },
    removeEventListener(type: string, listener: Listener) {
      listeners.get(type)?.delete(listener);
    },
    dispatchEvent(event: Event) {
      listeners.get(event.type)?.forEach(listener => listener(event));
      return true;
    },
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("PWA Timeline enrichment scheduling contract", () => {
  it("wakes on connectivity return and schedules only the persisted one-shot retry deadline", async () => {
    const target = eventTarget();
    const scheduled: Array<{ callback: () => void; delay: number }> = [];
    const fakeWindow = Object.assign(target, {
      setTimeout: vi.fn((callback: () => void, delay: number) => {
        scheduled.push({ callback, delay });
        return scheduled.length;
      }),
      clearTimeout: vi.fn(),
      setInterval: vi.fn(),
    });
    const fakeDocument = Object.assign(eventTarget(), { visibilityState: "visible" });
    const fakeNavigator = { onLine: false };
    vi.stubGlobal("window", fakeWindow);
    vi.stubGlobal("document", fakeDocument);
    vi.stubGlobal("navigator", fakeNavigator);

    const now = Date.now();
    const queue = {
      drainDueRetries: vi.fn(async () => Object.freeze({})),
      nextWakeAt: vi.fn(async () => now + 30_000),
    };
    const stop = startAutomaticBusinessExpenseLocationEnrichment(queue as never);
    try {
      expect(queue.drainDueRetries).not.toHaveBeenCalled();
      fakeNavigator.onLine = true;
      fakeWindow.dispatchEvent(new Event("online"));
      await vi.waitFor(() => expect(queue.drainDueRetries).toHaveBeenCalledTimes(1));
      await vi.waitFor(() => expect(queue.nextWakeAt).toHaveBeenCalledTimes(1));

      expect(fakeWindow.setInterval).not.toHaveBeenCalled();
      expect(fakeWindow.setTimeout).toHaveBeenCalledTimes(1);
      expect(scheduled).toHaveLength(1);
      expect(scheduled[0].delay).toBeGreaterThan(29_000);
      expect(scheduled[0].delay).toBeLessThanOrEqual(30_000);
      expect(queue.drainDueRetries).toHaveBeenCalledTimes(1);
    } finally {
      stop();
    }
  });

  it("guards the enrichment runtime against recurring timers and reachability polling", () => {
    const runtimePaths = [
      "../apps/web/src/main.tsx",
      "../apps/web/src/driver-workflow.ts",
      "../apps/web/src/timeline-enrichment-native.ts",
      "../apps/web/src/work-application-runtime.ts",
      "../apps/web/src/backup-runtime.ts",
      "../apps/web/src/maintenance-expense-correction-runtime.ts",
      "../apps/web/src/person-identity-runtime.ts",
      "../apps/web/src/business-expense-enrichment-runtime.ts",
      "../apps/web/src/business-expense-form-submission.ts",
      "../apps/web/src/admin-form-runtime.ts",
      "../apps/web/src/backup-service.ts",
      "../apps/web/src/feature-extension-upgrade.ts",
      "../apps/web/src/room-feature-extension-upgrade.ts",
      "../apps/web/src/native-store.ts",
      "../apps/web/src/business-expense-corrections.ts",
      "../apps/web/src/compliance-historical-correction.ts",
      "../apps/web/src/admin-identity-presentation-adapter.ts",
      "../apps/web/src/person-identity-adapters.ts",
      "../apps/web/src/register-browser-backup-participants.ts",
      "../apps/web/src/platform/device-readiness.ts",
    ];
    const sources = runtimePaths.map(path => readFileSync(new URL(path, import.meta.url), "utf8"));
    for (const source of sources) {
      expect(source).not.toMatch(/\bsetInterval\s*\(/);
      expect(source).not.toMatch(/\bfetch\s*\(/);
      expect(source).not.toMatch(/XMLHttpRequest/);
    }
    const enrichmentRuntime = sources[7];
    expect(enrichmentRuntime).toContain('window.addEventListener("online", wake)');
    expect(enrichmentRuntime).toContain("queue.nextWakeAt()");
    expect(enrichmentRuntime).toContain("window.setTimeout");
  });
});
