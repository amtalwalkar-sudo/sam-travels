import { describe, expect, it } from "vitest";
import sourceLinks from "../contracts/trip-financial-source-link-v1.json";
import type { DriverEvent } from "../packages/domain/src/driver-workflow";
import { classifyTripFinancialSourceLinkV1 } from "../packages/domain/src/trip-financial-source-validation";

describe("shared trip financial source-link v1 conformance", () => {
  it("reconciles completed/cancelled financial facts and preserves unresolved legacy facts", () => {
    for (const row of sourceLinks.cases) {
      const events = row.events.map(event => ({
        eventId: event.eventId,
        revision: event.revision,
        committedAt: event.committedAt,
        command: {
          schemaVersion: 1,
          commandId: event.eventId,
          eventId: event.eventId,
          eventType: event.command.eventType,
          originSurface: "pwa",
          transitionAt: event.command.transitionAt,
          expectedPriorState: "shift_active",
          expectedRevision: Math.max(0, event.revision - 1),
          idempotencyKey: event.eventId,
          workflowVersion: 2,
          ...(event.command.tripContext ? { tripContext: event.command.tripContext } : {}),
        },
        gps: {
          latitude: 19.076, longitude: 72.8777, horizontalAccuracyM: 8,
          fixAt: event.command.transitionAt, provider: "fixture",
        },
      })) as DriverEvent[];
      const data = {
        schemaVersion: 1,
        tripId: row.tripId,
        kind: row.kind,
        ...(row.kind === "completed_ride_financials"
          ? { endRideEventId: row.terminalEventId }
          : { cancellationEventId: row.terminalEventId }),
        ...(row.tripContext ? { tripContext: row.tripContext } : {}),
      };
      expect(classifyTripFinancialSourceLinkV1({
        id: "work:trip-financial-obligation:" + row.tripId,
        data,
      }, events), row.id).toBe(row.expected);
    }
  });
});
