import type { GpsFix } from "./types";

/** Generic persisted operational-event envelope shared by downstream projections. */
export type OperationalEventV1 = Readonly<{
  eventId: string;
  command: Readonly<{
    eventType: string;
    transitionAt: string;
    workflowVersion?: number;
    [key: string]: any;
  }>;
  gps: GpsFix;
  committedAt: string;
  revision: number;
}>;
