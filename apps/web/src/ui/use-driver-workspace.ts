import { useEffect, useState } from "react";
import type { AtomicRecordRepository, RecordRepository } from "../../../../packages/core/src";
import type { RuntimeRegistry } from "../../../../packages/core/src";
import type { OperatingConfigurationServiceV1 } from "../../../../packages/application/src";
import { resolveDriverOperatingReadiness } from "../driver-operating-readiness";
import type { DriverStateProjection, DriverTransitionCommand } from "../../../../packages/features/work-shift";
import { createDriverCommand, createDriverCommandV2, DriverWorkflowService, isDriverWorkflowBlockedByForms, isDriverShiftEndBlockedByForms, isOperationalBoundaryPending, nextOperationalBoundaryAt } from "../../../../packages/features/work";
import { useWorkApplicationRuntime } from "./work-application-runtime-context";
import { useCancellationFeeWorkspace } from "./use-cancellation-fee-workspace";
import { useCompletedTripFinancialsWorkspace } from "./use-completed-trip-financials-workspace";

import { useTripFinancialFormRuntime } from "./trip-financial-form-context";
import { buildTripHistoryWithBackfills, type TripHistoryRecord } from "../../../../packages/features/logbook";
import { assertHistoricalTripBackfillV1, type HistoricalTripBackfillV1 } from "../../../../packages/domain/src/historical-trip-backfill";
import { HISTORICAL_TRIP_BACKFILL_PREFIX } from "../../../../packages/application/src/historical-trip-backfill-service";
import { recordBrowserDiagnostic } from "../diagnostics";
import type { LocationEvidenceRecordV1 } from "../../../../packages/domain/src/location-evidence";
import { useDriverTimeline } from "./use-driver-timeline";
import { useDriverOdometerDrafts } from "./use-driver-odometer-drafts";


export function useDriverWorkspace(runtime: RuntimeRegistry, platformRepository: RecordRepository & AtomicRecordRepository) {
  const workRuntime = useWorkApplicationRuntime();
  if (!workRuntime.usesRegistry(runtime)) throw new Error("work_application_runtime_registry_mismatch");
  const tripFinancialForms = useTripFinancialFormRuntime();
  const [now, setNow] = useState(Date.now());
  const repo = platformRepository;
  const [ready, setReady] = useState(false);
  const [error] = useState("");
  const [driver, setDriver] = useState<DriverStateProjection | null>(null);
  const [workflow, setWorkflow] = useState<DriverWorkflowService | null>(null);
  const [pending, setPending] = useState<{ command: DriverTransitionCommand; status: string; reason?: string }[]>([]);
  const [gpsEvidencePending, setGpsEvidencePending] = useState(0);
  const [gpsEvidenceFailed, setGpsEvidenceFailed] = useState(0);
  const [gpsEvidenceFailures, setGpsEvidenceFailures] = useState<Array<{ eventId: string; reason?: string; transitionAt: string; policyVersion: "location-evidence.v1" | "gps-event-fix-v2" }>>([]);
  const [driverBusy, setDriverBusy] = useState(false);
  const [driverMessage, setDriverMessage] = useState("Restoring driver state…");
  const [hasWorkDriverSelection, setHasWorkDriverSelection] = useState(false);
  const [workspaceRefreshKey, setWorkspaceRefreshKey] = useState(0);
  const [tripHistory, setTripHistory] = useState<TripHistoryRecord[]>([]);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const timeline = useDriverTimeline(repo, workflow);
  const odometerWorkspace = useDriverOdometerDrafts(platformRepository, driver, setDriverMessage);

  useEffect(() => { setReady(true); }, []);

  useEffect(() => {
    let live = true;
    let unsubscribe: (() => void) | undefined;

    workRuntime.initialize()
      .then(async ({ repository, service, restored }) => {
        if (!live) {
          workRuntime.dispose(repository);
          return;
        }

        setHasWorkDriverSelection(false);
        const refreshWorkSelection = () => {
          const resolveConfiguration = (): ReturnType<OperatingConfigurationServiceV1["getForReadOnly"]> =>
            workRuntime.getOperatingConfigurationForReadiness();
          void resolveDriverOperatingReadiness(resolveConfiguration).then(result => {
            if (!live) return;
            setHasWorkDriverSelection(result.ready);
            if (!result.ready) {
              setDriverMessage("Operating setup not ready · " + result.reason);
            } else {
              setDriverMessage(current => current.startsWith("Operating setup not ready")
                ? "Driver state is up to date"
                : current);
            }
          });
        };
        window.addEventListener("work-operating-configuration-ready", refreshWorkSelection);
        window.addEventListener("work-operating-configuration-failed", refreshWorkSelection);
        setWorkflow(service);
        const refreshTripHistory = async () => {
          const [events, records] = await Promise.all([
            service.events(), platformRepository.list<HistoricalTripBackfillV1>(),
          ]);
          if (!live) return;
          const enqueued = await timeline.enqueueEvents(events);
          if (enqueued > 0) {
            window.dispatchEvent(new Event("timeline-enrichment-queue-updated"));
            window.dispatchEvent(new Event("timeline-enrichment-updated"));
          }
          const backfills = records.filter(record =>
            record.id.startsWith(HISTORICAL_TRIP_BACKFILL_PREFIX) && !record.deletedAt,
          ).map(record => {
            assertHistoricalTripBackfillV1(record.data);
            return record.data;
          });
          setTripHistory(buildTripHistoryWithBackfills(events, backfills));
        };
        void refreshTripHistory();
        const refreshBackfills = () => { void refreshTripHistory(); };
        window.addEventListener("historical-trip-backfill-updated", refreshBackfills);
        setDriver(restored.snapshot);
        const pendingItems = restored.pending;
        setPending(pendingItems);
        const initialEvidence = await service.evidence();
        setGpsEvidencePending(initialEvidence.filter(item => item.status === "pending").length);
        const initialFailures = failedDriverEvidence(initialEvidence, pendingItems);
        setGpsEvidenceFailed(initialFailures.length);
        setGpsEvidenceFailures(initialFailures);
        setDriverMessage(
          pendingItems.length
            ? pendingItems.length + " action(s) awaiting location/recovery"
            : "Driver state is up to date",
        );
        refreshWorkSelection();

        const refreshWorkflowStatus = () => {
          void Promise.all([service.pending(), service.evidence()]).then(([items, evidence]) => {
            if (!live) return;
            setPending(items);
            const acquiring = items.some(item => item.status === "pending_location");
            const attention = items.find(item => item.status === "needs_attention");
            const pendingCount = evidence.filter(item => item.status === "pending").length;
            const failedItems = failedDriverEvidence(evidence, items);
            setGpsEvidencePending(pendingCount);
            setGpsEvidenceFailed(failedItems.length);
            setGpsEvidenceFailures(failedItems);
            setDriverMessage(current => {
              if (acquiring) return "Action recorded · GPS verification continuing in the background";
              if (attention) return attention.reason === "gps_recovery_window_expired"
                ? "Action recorded · GPS evidence window expired"
                : "Action retained · " + (attention.reason ?? "location needs attention");
              if (pendingCount > 0) return "Recorded securely · GPS evidence pending in background";
              if (failedItems.length > 0) return "Recorded securely · GPS evidence unavailable";
              if (/GPS verification|Retry queued|Retrying the original pending action|GPS evidence retry/.test(current)) {
                return "Action remains recorded · GPS evidence verified";
              }
              return current;
            });
          });
        };
        const unsubscribeState = service.subscribe((snapshot) => {
          if (live) {
            setDriver(snapshot);
            void refreshTripHistory();
            // Native Room invalidation can represent financial/form record changes even when
            // the driver workflow revision is unchanged. Refresh record-backed workspaces too.
            setWorkspaceRefreshKey(current => current + 1);
            refreshWorkflowStatus();
          }
        });
        const unsubscribeStatus = service.subscribeStatus(refreshWorkflowStatus);
        void service.snapshot().then(snapshot => { if (live) setDriver(snapshot); });
        refreshWorkflowStatus();
        const resumeWorkflow = () => {
          if (document.visibilityState === "hidden") return;
          void workRuntime.resume(service).then(state => {
            if (!live) return;
            setDriver(state.snapshot);
            setPending(state.pending);
            void service.evidence().then(evidence => {
              if (!live) return;
              setGpsEvidencePending(evidence.filter(item => item.status === "pending").length);
              const failedItems = failedDriverEvidence(evidence, state.pending);
              setGpsEvidenceFailed(failedItems.length);
              setGpsEvidenceFailures(failedItems);
            });
          });
        };
        window.addEventListener("focus", resumeWorkflow);
        document.addEventListener("visibilitychange", resumeWorkflow);

        unsubscribe = () => {
          unsubscribeState();
          unsubscribeStatus();
          window.removeEventListener("historical-trip-backfill-updated", refreshBackfills);
          window.removeEventListener("work-operating-configuration-ready", refreshWorkSelection);
          window.removeEventListener("work-operating-configuration-failed", refreshWorkSelection);
          window.removeEventListener("focus", resumeWorkflow);
          document.removeEventListener("visibilitychange", resumeWorkflow);
          workRuntime.dispose(repository);
        };
      })
      .catch((cause) => {
        if (live) {
          void recordBrowserDiagnostic({ subsystem: "workflow", operation: "workflow_startup", failureCategory: "workflow", recoveryResult: "retry_required" });
          setDriverMessage(cause instanceof Error ? cause.message : "Driver workflow unavailable");
        }
      });

    return () => {
      live = false;
      unsubscribe?.();
    };
  }, [workRuntime, platformRepository, timeline.enqueueEvents]);

  async function retry(eventId: string) {
    if (!workflow || driverBusy) return;
    setDriverBusy(true);
    setDriverMessage("Retrying GPS evidence in the background…");
    try {
      const result = await workflow.retryBackground(eventId);
      setDriver(result.snapshot);
      if (result.status === "recorded" && (eventType === "shift_start" || eventType === "shift_end" || eventType === "shift_rotate")) {
        await odometerWorkspace.clearOdometerDraftAfter(eventType, result.snapshot.shiftId).catch(cause => {
          setDriverMessage(cause instanceof Error ? "Shift saved; odometer draft cleanup will retry · " + cause.message : "Shift saved; odometer draft cleanup will retry");
        });
      }
      const items = await workflow.pending();
      setPending(items);
      const evidence = await workflow.evidence();
      setGpsEvidencePending(evidence.filter(item => item.status === "pending").length);
      const failedItems = failedDriverEvidence(evidence, items);
      setGpsEvidenceFailed(failedItems.length);
      setGpsEvidenceFailures(failedItems);
      const actionItem = items.find(item => item.command.eventId === eventId);
      const stillPending = actionItem?.status === "pending_location";
      const retriedEvidence = evidence.find(item => item.subjectType === "driver_event" && item.subjectId === eventId);
      setDriverMessage(
        retriedEvidence?.status === "pending"
          ? "Action remains recorded · GPS evidence retry running in the background"
          : retriedEvidence?.status === "verified"
            ? "Action remains recorded · GPS evidence verified"
            : retriedEvidence?.status === "failed"
              ? "Action remains recorded · GPS evidence could not be verified"
              : result.status === "recorded" || (!stillPending && !actionItem)
                ? "Recovered action recorded"
                : (result.reason ?? actionItem?.reason) === "gps_recovery_window_expired"
                  ? "GPS evidence window expired · reissue the action when ready"
                  : actionItem?.status === "needs_attention"
                    ? "Action retained · " + (actionItem.reason ?? "location needs attention")
                    : "Retry queued · GPS is being checked in the background",
      );
    } catch (cause) {
      void recordBrowserDiagnostic({ subsystem: "recovery", operation: "retry_pending_action", failureCategory: "recovery", recoveryResult: "retry_failed" });
      setDriverMessage(cause instanceof Error ? cause.message : "Unable to retry pending action");
    } finally {
      setDriverBusy(false);
    }
  }

  async function dispatch(eventType: DriverTransitionCommand["eventType"], odometerKm?: number): Promise<boolean> {
    if (!workflow || !driver || driverBusy) return false;
    setDriverBusy(true);
    setDriverMessage("Action received · saving pending intent");
    try {
      let odometer: DriverTransitionCommand["odometer"];
      if (eventType === "shift_start") {
        if (!Number.isSafeInteger(odometerKm) || (odometerKm as number) < 0) throw new Error("shift_start_odometer_required");
        const previous = driver.lastConfirmedOdometerKm;
        odometer = { schemaVersion: 1, readingKm: odometerKm as number,
          ...(previous === undefined ? {} : { previousConfirmedKm: previous, personalKm: (odometerKm as number) - previous }) };
      } else if ((eventType === "shift_end" || eventType === "shift_rotate") && driver.shiftStartOdometerKm !== undefined) {
        if (!Number.isSafeInteger(odometerKm) || (odometerKm as number) < 0) throw new Error("shift_end_odometer_required");
        if ((odometerKm as number) < driver.shiftStartOdometerKm) throw new Error("shift_end_odometer_below_shift_start");
        odometer = { schemaVersion: 1, readingKm: odometerKm as number, businessKm: (odometerKm as number) - driver.shiftStartOdometerKm };
      }
      const rotation = eventType === "shift_rotate" && driver.shiftId && driver.shiftStartedAt && driver.shiftStartOdometerKm !== undefined
        ? {schemaVersion:1 as const,outgoingShiftId:driver.shiftId,outgoingShiftStartedAt:driver.shiftStartedAt,outgoingStartOdometerKm:driver.shiftStartOdometerKm,boundaryAt:nextOperationalBoundaryAt(driver.shiftStartedAt)}
        : undefined;
      if(eventType==="shift_rotate"&&!rotation)throw new Error("shift_rotation_context_missing");
      const command = eventType === "shift_end" && driver.shiftStartOdometerKm === undefined
        ? createDriverCommand(driver, eventType, "pwa", crypto.randomUUID())
        : createDriverCommandV2(driver, eventType, "pwa", crypto.randomUUID(), undefined, odometer, rotation);
      const result = await workflow.dispatchBackground(command);
      setDriver(result.snapshot);
      if (eventType === "shift_start" || eventType === "shift_end" || eventType === "shift_rotate") {
        await odometerWorkspace.clearOdometerDraftAfter(eventType, result.snapshot.shiftId).catch(cause => {
          setDriverMessage(cause instanceof Error
            ? "Shift saved; odometer draft cleanup will retry · " + cause.message
            : "Shift saved; odometer draft cleanup will retry");
        });
      }
      const items = await workflow.pending();
      setPending(items);
      const evidence = await workflow.evidence();
      setGpsEvidencePending(evidence.filter(item => item.status === "pending").length);
      const failedItems = failedDriverEvidence(evidence, items);
      setGpsEvidenceFailed(failedItems.length);
      setGpsEvidenceFailures(failedItems);
      const actionItem = items.find(item => item.command.eventId === command.eventId);
      const stillPending = actionItem?.status === "pending_location";
      setDriverMessage(
        result.status === "recorded" || (!stillPending && !actionItem)
          ? "Recorded securely on this device"
          : actionItem?.status === "needs_attention"
            ? "Action retained · " + (actionItem.reason ?? "location needs attention")
            : "Action saved · GPS verification continuing in the background",
      );
      return result.status === "recorded";
    } catch (cause) {
      void recordBrowserDiagnostic({ subsystem: "workflow", operation: "dispatch_transition", failureCategory: "workflow", recoveryResult: "operation_failed" });
      setDriverMessage(cause instanceof Error ? cause.message : "Unable to queue action");
      return false;
    } finally {
      setDriverBusy(false);
    }
  }

  const elapsed = (start?: string) => {
    if (!start) return "00:00:00";
    const seconds = Math.max(0, Math.floor((now - Date.parse(start)) / 1000));
    const hours = Math.floor(seconds / 3600).toString().padStart(2, "0");
    const minutes = Math.floor((seconds % 3600) / 60).toString().padStart(2, "0");
    const secs = (seconds % 60).toString().padStart(2, "0");
    return hours + ":" + minutes + ":" + secs;
  };

  const localClock = new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(now);
  const shiftOn = driver?.state !== undefined && driver.state !== "idle" && driver.state !== "needs_attention";
  const tripOn = driver?.state === "going_to_pickup" || driver?.state === "trip_active" || driver?.state === "approach_active";
  const boundaryAt = driver?.shiftStartedAt ? nextOperationalBoundaryAt(driver.shiftStartedAt) : undefined;
  const cancellationFees = useCancellationFeeWorkspace(tripFinancialForms, workspaceRefreshKey, setDriverMessage);
  const completedTripFinancials = useCompletedTripFinancialsWorkspace(tripFinancialForms, workspaceRefreshKey, setDriverMessage);
  // Do not surface a deferred 04:00 odometer prompt until required post-trip
  // financial work has been durably submitted and both obligation reads are current.
  const pendingBoundary = !!driver?.shiftContext && driver.state === "shift_active" &&
    isOperationalBoundaryPending(driver.shiftStartedAt, now) &&
    cancellationFees.obligationsReady && completedTripFinancials.obligationsReady &&
    cancellationFees.pendingCancellationFees.length === 0 &&
    completedTripFinancials.pendingCompletedTripFinancials.length === 0 &&
    !cancellationFees.cancellationFeeBusy && !completedTripFinancials.completedTripFinancialBusy;
  const pendingBlocksWorkflow = isDriverWorkflowBlockedByForms({
    cancellationFeesReady: cancellationFees.obligationsReady,
    completedTripFinancialsReady: completedTripFinancials.obligationsReady,
    pendingCancellationFees: cancellationFees.pendingCancellationFees.length,
    pendingCompletedTripFinancials: completedTripFinancials.pendingCompletedTripFinancials.length,
    cancellationFeeBusy: cancellationFees.cancellationFeeBusy,
    completedTripFinancialBusy: completedTripFinancials.completedTripFinancialBusy,
    pendingDriverIntents: pending.filter(item => item.reason !== "gps_recovery_window_expired").length,
    pendingBoundary,
  });
  const pendingBlocksShiftEnd = isDriverShiftEndBlockedByForms({
    cancellationFeesReady: cancellationFees.obligationsReady,
    completedTripFinancialsReady: completedTripFinancials.obligationsReady,
    pendingCancellationFees: cancellationFees.pendingCancellationFees.length,
    pendingCompletedTripFinancials: completedTripFinancials.pendingCompletedTripFinancials.length,
    cancellationFeeBusy: cancellationFees.cancellationFeeBusy,
    completedTripFinancialBusy: completedTripFinancials.completedTripFinancialBusy,
    pendingDriverIntents: pending.filter(item => item.reason !== "gps_recovery_window_expired").length,
    pendingBoundary: false,
  });


  const loadTimeline = timeline.loadTimeline;


  return {
    repo, error, ready, driver, tripHistory, pending, gpsEvidencePending, gpsEvidenceFailed, gpsEvidenceFailures, pendingBlocksWorkflow, pendingBlocksShiftEnd, pendingBoundary, boundaryAt, driverBusy, driverMessage,
    ...cancellationFees,
    ...completedTripFinancials,
    ...odometerWorkspace,
    shiftOn, tripOn, localClock, elapsed,
    actions: { retry, dispatch,
      updateOdometerDraft: odometerWorkspace.updateOdometerDraft,
      updateCancellationFeeDraft: cancellationFees.updateCancellationFeeDraft,
      submitCancellationFee: cancellationFees.submitCancellationFee,
      updateCompletedTripFinancialDraft: completedTripFinancials.updateCompletedTripFinancialDraft,
      submitCompletedTripFinancials: completedTripFinancials.submitCompletedTripFinancials },
    hasWorkDriverSelection, loadTimeline,
  };
}

function failedDriverEvidence(
  evidence: readonly LocationEvidenceRecordV1[],
  pending: readonly { command: DriverTransitionCommand }[],
): Array<{ eventId: string; reason?: string; transitionAt: string; policyVersion: "location-evidence.v1" | "gps-event-fix-v2" }> {
  const pendingIds = new Set(pending.map(item => item.command.eventId));
  return evidence.filter(item => item.subjectType === "driver_event" && item.status === "failed" &&
    !pendingIds.has(item.subjectId)).map(item => ({
      eventId: item.subjectId, reason: item.reason, transitionAt: item.transitionAt, policyVersion: item.policyVersion,
    }));
}
