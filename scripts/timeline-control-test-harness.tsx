import React from "react";
import { createRoot } from "react-dom/client";
import { buildTimelineProjection } from "../packages/domain/src/timeline";
import { TimelineScreen, type TimelineScreenContext } from "../packages/features/timeline";

declare global {
  interface Window {
    __timelineCalls: number;
    __timelineMode: "normal" | "defer";
    __timelineReject?: (error: Error) => void;
    __timelineResolve?: () => void;
  }
}
window.__timelineCalls = 0;
window.__timelineMode = "normal";
const model = { events: [], projection: buildTimelineProjection({ events: [], asOf: "2026-12-03T10:00:00.000Z" }) };
const context: TimelineScreenContext = {
  loadTimeline: async () => {
    window.__timelineCalls += 1;
    if (window.__timelineMode !== "defer") return { model, locations: Promise.resolve({}) };
    return await new Promise((resolve, reject) => {
      window.__timelineResolve = () => resolve({ model, locations: Promise.resolve({}) });
      window.__timelineReject = reject;
    });
  },
};
createRoot(document.getElementById("root")!).render(<TimelineScreen context={context} />);
