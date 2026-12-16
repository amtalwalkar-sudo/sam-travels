import type { DriverStateProjection, DriverEvent, DriverIntent } from "../domain/index";
import type { GpsFix } from "../../../core/src/types";

export interface DriverWorkflowRepository {
  getSnapshot(): Promise<DriverStateProjection>;
  queueIntent(intent: DriverIntent, continuationId?: string): Promise<DriverIntent>;
  getIntent(eventId: string): Promise<DriverIntent | undefined>;
  reactivateIntent(eventId: string): Promise<DriverIntent>;
  listPending(): Promise<DriverIntent[]>;
  completeIntent(eventId: string, gps: GpsFix, now?: string): Promise<DriverStateProjection>;
  markNeedsAttention(eventId: string, reason: string): Promise<void>;
  listEvents(): Promise<DriverEvent[]>;
  listUndeliveredEvents(): Promise<DriverEvent[]>;
  markEventDelivered(eventId: string): Promise<void>;
  subscribe(listener: (snapshot: DriverStateProjection) => void): () => void;
}
