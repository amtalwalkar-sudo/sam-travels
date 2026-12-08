import { describe, expect, it } from "vitest";
import { createDriverCommand, DriverWorkflowService, EMPTY_DRIVER_STATE, isWithinGpsRecoveryWindow, type DriverWorkflowRepository } from "../packages/features/work-shift";
import { vi } from "vitest";

describe("driver GPS recovery window", () => {
  const transition = Date.parse("2026-11-04T10:00:00.000Z");

  it("allows reconciliation while the original event-time evidence window is open", () => {
    expect(isWithinGpsRecoveryWindow(new Date(transition).toISOString(), transition + 29_999)).toBe(true);
  });

  it("rejects delayed recovery rather than attaching a later fix to an old gesture", () => {
    expect(isWithinGpsRecoveryWindow(new Date(transition).toISOString(), transition + 30_001)).toBe(false);
  });

  it("rejects malformed transition timestamps", () => {
    expect(isWithinGpsRecoveryWindow("invalid", transition)).toBe(false);
  });
  it("records an expired queued action and fails only its out-of-window GPS evidence", async () => {
    const transitionAt = "2026-11-04T10:00:00.000Z";
    const command = createDriverCommand(EMPTY_DRIVER_STATE, "shift_start", "pwa", "expired-reconcile", transitionAt);
    const pending: Array<{ command: typeof command; status: "pending_location" | "recorded"; createdAt: string; updatedAt: string; reason?: string }> = [
      { command, status: "pending_location", createdAt: transitionAt, updatedAt: transitionAt },
    ];
    let evidenceStatus: "pending" | "failed" = "pending";
    const completeIntent = vi.fn(async () => {
      pending[0] = { ...pending[0], status: "recorded" };
      return EMPTY_DRIVER_STATE;
    });
    const markGpsEvidenceFailed = vi.fn(async () => { evidenceStatus = "failed"; });
    const markNeedsAttention = vi.fn(async () => undefined);
    const repository = {
      listPending: async () => pending.filter(item => item.status !== "recorded"),
      listPendingGpsEvidence: async () => evidenceStatus === "pending" ? [{
        subjectType: "driver_event", subjectId: command.eventId, status: "pending",
        transitionAt, policyVersion: "location-evidence.v1",
      }] : [],
      getIntent: async () => pending[0],
      completeIntent,
      markGpsEvidenceFailed,
      markNeedsAttention,
      getSnapshot: async () => EMPTY_DRIVER_STATE,
    } as unknown as DriverWorkflowRepository;
    const service = new DriverWorkflowService(repository, { capture: async () => { throw new Error("not_used"); } });
    const now = Date.parse(transitionAt) + 31_000;

    await service.reconcilePending(now);
    await service.reconcilePending(now + 1_000);

    expect(completeIntent).toHaveBeenCalledTimes(1);
    expect(markGpsEvidenceFailed).toHaveBeenCalledTimes(1);
    expect(markGpsEvidenceFailed).toHaveBeenCalledWith(command.eventId, "gps_recovery_window_expired");
    expect(markNeedsAttention).not.toHaveBeenCalled();
    expect(pending[0]).toMatchObject({ status: "recorded" });
  });

});
