import { NetworkGateway, type PolicyRepository, type RecordRepository } from "../../../packages/core/src";
import { GeoapifyProxyReverseGeocoder, TimelineEnrichmentQueue } from "../../../packages/features/timeline";

/** Shared durable queue for Fuel Entry locality enrichment, using the platform record store. */
export function createBusinessExpenseEnrichmentQueue(repository: RecordRepository & PolicyRepository): TimelineEnrichmentQueue {
  return new TimelineEnrichmentQueue(
    repository, new NetworkGateway(repository), new GeoapifyProxyReverseGeocoder(),
  );
}


/**
 * Drains durable Fuel GPS locality work independently from GPS capture.
 * Runs on startup and whenever connectivity, app visibility, or a new fix
 * makes queued reverse-geocoding work eligible. Failures remain durable in
 * TimelineEnrichmentQueue and never affect the Fuel purchase.
 */
export function startAutomaticBusinessExpenseLocationEnrichment(
  queue: TimelineEnrichmentQueue,
): () => void {
  if (typeof window === "undefined" || typeof document === "undefined") return () => undefined;
  let running = false;
  let rerunRequested = false;
  const drain = async () => {
    if (running) {
      rerunRequested = true;
      return;
    }
    running = true;
    try {
      await queue.drainDueRetries();
    } catch {
      // Durable queue state owns retry/recovery; never surface this to the driver.
    } finally {
      running = false;
      if (rerunRequested) {
        rerunRequested = false;
        queueMicrotask(() => { void drain(); });
      }
    }
  };
  const wake = () => { void drain(); };
  window.addEventListener("online", wake);
  window.addEventListener("focus", wake);
  document.addEventListener("visibilitychange", wake);
  window.addEventListener("timeline-enrichment-queue-updated", wake);
  const interval = window.setInterval(wake, 60_000);
  void drain();
  return () => {
    window.removeEventListener("online", wake);
    window.removeEventListener("focus", wake);
    document.removeEventListener("visibilitychange", wake);
    window.removeEventListener("timeline-enrichment-queue-updated", wake);
    window.clearInterval(interval);
  };
}
