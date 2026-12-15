import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { parseTripFinancialRupeesToPaise, type CancellationFeeObligation } from "../../../../packages/application/src/trip-financial-service";
import type { TripFinancialFormRuntimeV1 } from "../../../../packages/application/src/trip-financial-form-runtime";
import { TRIP_FINANCIAL_CONTINUATION_CREATED_EVENT } from "../../../../packages/application/src/trip-financial-continuation-recovery";
import { enqueueSerialWork } from "../../../../packages/application/src/serial-work-queue";

export function useCancellationFeeWorkspace(
  tripFinancialForms: TripFinancialFormRuntimeV1,
  refreshKey: number | undefined,
  setDriverMessage: Dispatch<SetStateAction<string>>,
) {
  const [pendingCancellationFees, setPendingCancellationFees] = useState<Array<{id:string;data:CancellationFeeObligation}>>([]);
  const [cancellationFeeDrafts, setCancellationFeeDrafts] = useState<Record<string,string>>({});
  const [cancellationFeeBusy, setCancellationFeeBusy] = useState(false);
  const [loadedKey, setLoadedKey] = useState<number | undefined>(undefined);
  const [refreshing, setRefreshing] = useState(false);
  const draftQueue = useRef(new Map<string,Promise<void>>());
  const draftRevisions = useRef(new Map<string,number>());
    const refresh = useCallback(async () => {
    setLoadedKey(undefined);
    setRefreshing(true);
    try {
    const obligations = await tripFinancialForms.listPendingCancellationFees();
    const drafts: Record<string,string> = {};
    for (const obligation of obligations) {
      const tripId = obligation.data.tripId;
      const copy = await tripFinancialForms.openCancellationFeeDraftCopy(tripId);
      draftRevisions.current.set(tripId, copy.revision);
      const amount = copy.values.cancellationFeePaise;
      drafts[tripId] = typeof amount === "number" && Number.isSafeInteger(amount) && amount >= 0
        ? (amount / 100).toFixed(2).replace(/\\.?0+$/, "")
        : "";
    }
    setPendingCancellationFees(obligations.map(row => ({id:row.id,data:row.data})));
    setCancellationFeeDrafts(drafts);
    setLoadedKey(refreshKey);
    } finally {
      setRefreshing(false);
    }
  }, [tripFinancialForms, refreshKey]);

  useEffect(() => {
    void refresh().catch(cause => setDriverMessage(cause instanceof Error ? cause.message : "Unable to restore cancellation-fee forms"));
  }, [refresh, refreshKey, setDriverMessage]);

  useEffect(() => {
    const resume = () => { if (document.visibilityState !== "hidden") void refresh(); };
    window.addEventListener("focus", resume);
    document.addEventListener("visibilitychange", resume);
    return () => {
      window.removeEventListener("focus", resume);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [refresh]);

  async function updateCancellationFeeDraft(tripId: string, value: string) {
    setCancellationFeeDrafts(current => ({...current,[tripId]:value}));
    const amount = value === "" ? "" : parseTripFinancialRupeesToPaise(value);
    if (value !== "" && amount === null) return;
    try {
      await enqueueSerialWork(draftQueue.current, tripId, async () => {
        const revision = await tripFinancialForms.updateCancellationFeeDraft(
          tripId, amount, draftRevisions.current.get(tripId) ?? 0,
        );
        draftRevisions.current.set(tripId, revision);
      });
    } catch (cause) {
      if (cause instanceof Error && cause.message === "form_copy_revision_conflict") {
        await refresh().catch(() => undefined);
        setDriverMessage("Draft changed in the other app; the latest saved version has been restored.");
      } else {
        setDriverMessage(cause instanceof Error
          ? "Draft not saved · " + cause.message + ". Your edit is still on screen; edit again to retry."
          : "Draft not saved. Your edit is still on screen; edit again to retry.");
      }
    }
  }

  async function submitCancellationFee(tripId: string) {
    if (cancellationFeeBusy) return;
    const amount = parseTripFinancialRupeesToPaise(cancellationFeeDrafts[tripId] ?? "");
    if (amount === null) {
      setDriverMessage("Enter a valid cancellation fee; ₹0 is allowed");
      return;
    }
    setCancellationFeeBusy(true);
    setDriverMessage("Saving cancellation fee…");
    try {
      await draftQueue.current.get(tripId);
      await tripFinancialForms.submitCancellationFeeDraft(tripId, amount, draftRevisions.current.get(tripId) ?? 0);
      window.dispatchEvent(new Event(TRIP_FINANCIAL_CONTINUATION_CREATED_EVENT));
      await refresh();
      setDriverMessage("Cancellation fee saved securely");
    } catch (cause) {
      setDriverMessage(cause instanceof Error ? cause.message : "Cancellation fee not saved");
    } finally {
      setCancellationFeeBusy(false);
    }
  }

  return {
    pendingCancellationFees,
    cancellationFeeDrafts,
    obligationsReady: !refreshing && loadedKey === refreshKey,
    cancellationFeeBusy,
    refreshCancellationFees: refresh,
    updateCancellationFeeDraft,
    submitCancellationFee,
  };
}
