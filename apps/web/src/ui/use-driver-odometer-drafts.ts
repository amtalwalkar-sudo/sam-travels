import { useCallback, useEffect, useRef, useState } from "react";
import type { AtomicRecordRepository } from "../../../../packages/core/src/repositories";
import type { DriverStateProjection } from "../../../../packages/core/src/commands";
import {
  DriverOdometerDraftRepositoryV1, EMPTY_DRIVER_ODOMETER_DRAFT,
  type DriverOdometerDraftV1,
} from "../../../../packages/application/src/driver-odometer-draft-repository";

type OdometerField = "shiftStart" | "shiftEnd" | "boundary";

export function useDriverOdometerDrafts(
  records: AtomicRecordRepository,
  driver: DriverStateProjection | null,
) {
  const repository = useRef<DriverOdometerDraftRepositoryV1 | null>(null);
  if (!repository.current) repository.current = new DriverOdometerDraftRepositoryV1(records);
  const [draft, setDraft] = useState<DriverOdometerDraftV1>(EMPTY_DRIVER_ODOMETER_DRAFT);
  const [ready, setReady] = useState(false);
  const writes = useRef<Promise<unknown>>(Promise.resolve());
  const activeDriver = driver;

  const refresh = useCallback(async () => {
    const state = !activeDriver || activeDriver.state === "idle"
      ? "idle"
      : activeDriver.state === "shift_active"
        ? "active"
        : "other";
    const next = await repository.current!.reconcile(state, activeDriver?.shiftId);
    setDraft(next);
    setReady(true);
  }, [activeDriver?.state, activeDriver?.shiftId]);

  useEffect(() => {
    let live = true;
    setReady(false);
    void refresh().then(() => { if (!live) return; }).catch(() => {
      if (live) setReady(false);
    });
    const resume = () => {
      if (document.visibilityState !== "hidden") void refresh().catch(() => setReady(false));
    };
    window.addEventListener("focus", resume);
    document.addEventListener("visibilitychange", resume);
    return () => {
      live = false;
      window.removeEventListener("focus", resume);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [refresh]);

  const update = useCallback((field: OdometerField, value: string) => {
    setDraft(current => ({ ...current, [field]: value }));
    const operation = writes.current.catch(() => undefined).then(async () => {
      const next = await repository.current!.update({ [field]: value });
      setDraft(next);
    });
    writes.current = operation;
    return operation.then(() => undefined);
  }, []);

  const clearAfter = useCallback(async (
    eventType: "shift_start" | "shift_end" | "shift_rotate",
    nextShiftId?: string,
  ) => {
    await writes.current;
    const next = await repository.current!.clearAfter(eventType, nextShiftId);
    setDraft(next);
  }, []);

  return {
    odometerDrafts: draft,
    odometerDraftsReady: ready,
    updateOdometerDraft: update,
    clearOdometerDraftAfter: clearAfter,
  };
}
