import { NetworkGateway, type PolicyRepository, type RecordRepository } from "../../../packages/core/src";
import { GeoapifyProxyReverseGeocoder, TimelineEnrichmentQueue } from "../../../packages/features/timeline";

/** Shared durable queue for Fuel Entry locality enrichment, using the platform record store. */
export function createBusinessExpenseEnrichmentQueue(repository: RecordRepository & PolicyRepository): TimelineEnrichmentQueue {
  return new TimelineEnrichmentQueue(
    repository, new NetworkGateway(repository), new GeoapifyProxyReverseGeocoder(),
  );
}

/**
 * Drains durable location enrichment on meaningful lifecycle/connectivity events.
 * Persisted retry deadlines use one one-shot timer; there is no periodic connectivity
 * polling. Native Android uses the network-constrained WorkManager equivalent.
 */
export function startAutomaticBusinessExpenseLocationEnrichment(
  queue: TimelineEnrichmentQueue,
): () => void {
  if (typeof window === "undefined" || typeof document === "undefined") return () => undefined;
  let running = false;
  let rerunRequested = false;
  let retryTimer: number | undefined;
  let stopped = false;
  const clearRetry = () => {
    if (retryTimer !== undefined) window.clearTimeout(retryTimer);
    retryTimer = undefined;
  };
  const scheduleNextRetry = async () => {
    clearRetry();
    if (stopped || document.visibilityState === "hidden") return;
    const nextWakeAt = await queue.nextWakeAt();
    if (stopped || nextWakeAt === undefined) return;
    retryTimer = window.setTimeout(() => {
      retryTimer = undefined;
      void drain();
    }, Math.max(0, Math.min(nextWakeAt - Date.now(), 2_147_000_000)));
  };
  const drain = async () => {
    if (stopped || document.visibilityState === "hidden" || !navigator.onLine) return;
    if (running) { rerunRequested = true; return; }
    running = true;
    try { await queue.drainDueRetries(); }
    catch { /* Durable queue state owns retry/recovery; never surface this to the driver. */ }
    finally {
      running = false;
      if (rerunRequested) { rerunRequested = false; queueMicrotask(() => { void drain(); }); }
      else void scheduleNextRetry();
    }
  };
  const wake = () => {
    if (document.visibilityState === "hidden" || !navigator.onLine) { clearRetry(); return; }
    void drain();
  };
  const onVisibilityChange = () => {
    if (document.visibilityState === "visible") wake();
    else clearRetry();
  };
  window.addEventListener("online", wake);
  window.addEventListener("focus", wake);
  window.addEventListener("pageshow", wake);
  document.addEventListener("visibilitychange", onVisibilityChange);
  window.addEventListener("timeline-enrichment-queue-updated", wake);
  wake();
  return () => {
    stopped = true; clearRetry();
    window.removeEventListener("online", wake);
    window.removeEventListener("focus", wake);
    window.removeEventListener("pageshow", wake);
    document.removeEventListener("visibilitychange", onVisibilityChange);
    window.removeEventListener("timeline-enrichment-queue-updated", wake);
  };
}
