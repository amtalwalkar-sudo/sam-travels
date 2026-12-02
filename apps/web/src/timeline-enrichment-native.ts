import { Capacitor, registerPlugin } from "@capacitor/core";

type TimelineEnrichmentNativeApi = {
  schedule(): Promise<void>;
  captureFuelLocation(options: { eventId: string }): Promise<void>;
  addListener(event: "enrichmentChanged", listener: () => void): Promise<{ remove(): Promise<void> }>;
};
const NativeTimelineEnrichment = registerPlugin<TimelineEnrichmentNativeApi>("TimelineEnrichment");

/** Android WorkManager owns deferred execution; browser PWA drains on online/resume events. */
export function isNativeTimelineEnrichmentPlatform(): boolean {
  return Capacitor.isNativePlatform();
}

export function scheduleNativeTimelineEnrichment(): Promise<void> {
  return isNativeTimelineEnrichmentPlatform() ? NativeTimelineEnrichment.schedule() : Promise.resolve();
}

export function listenForNativeTimelineEnrichment(listener: () => void) {
  return Capacitor.isNativePlatform()
    ? NativeTimelineEnrichment.addListener("enrichmentChanged", listener)
    : Promise.resolve(undefined);
}

/** Enqueue native WorkManager GPS acquisition for an already committed Fuel purchase. */
export function captureNativeFuelLocation(eventId: string): Promise<void> {
  return isNativeTimelineEnrichmentPlatform()
    ? NativeTimelineEnrichment.captureFuelLocation({ eventId })
    : Promise.resolve();
}
