import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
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
  setDriverMessage: Dispatch<SetStateAction<string>>,
) {
  const repository = useRef<DriverOdometerDraftRepositoryV1 | null>(null);
  if (!repository.current) repository.current = new DriverOdometerDraftRepositoryV1(records);
  const [draft, setDraft] = useState<DriverOdometerDraftV1>(EMPTY_DRIVER_ODOMETER_DRAFT);
  const [ready, setReady] = useState(false);
  const writes = useRef<Promise<unknown>>(Promise.resolve());


  const refresh = useCallback(async () => {
    await writes.current.catch(() => undefined);
    const next = driver
      ? await repository.current!.reconcile(driver.shiftId ? "active" : "idle", driver.shiftId)
      : await repository.current!.read();
    setDraft(next);
    setReady(true);
  }, [driver?.state, driver?.shiftId]);

  useEffect(() => {
    let live = true;
    setReady(false);
    void refresh().catch(cause => {
      if (live) {
        setReady(false);
        setDriverMessage(cause instanceof Error ? "Odometer draft restore failed · " + cause.message : "Odometer draft restore failed");
      }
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
  }, [refresh, setDriverMessage]);

  const update = useCallback((field: OdometerField, value: string) => {
    setDraft(current => ({ ...current, [field]: value }));
    const operation = writes.current.catch(() => undefined).then(async () => {
      const next = await repository.current!.update({ [field]: value });
      setDraft(next);
      setReady(true);
    }).catch(async error => {
      setReady(false);
      const stored = await repository.current!.read().catch(() => EMPTY_DRIVER_ODOMETER_DRAFT);
      setDraft(stored);
      setDriverMessage(error instanceof Error ? "Odometer draft not saved · " + error.message : "Odometer draft not saved");
    });
    writes.current = operation;
    return operation.then(() => undefined);
  }, [setDriverMessage]);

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
