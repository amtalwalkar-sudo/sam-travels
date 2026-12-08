import {describe,expect,it} from "vitest";
import type {DriverEvent} from "../packages/domain/src/driver-workflow";
import {eventEvidenceLabel,eventKind,eventTitle,locationLabel} from "../packages/features/timeline/presentation/TimelineScreen";

const makeEvent=(eventType:string,gps?:DriverEvent["gps"])=>({
 eventId:"event-1",
 command:{eventType,transitionAt:"2026-12-08T04:01:00+05:30",odometer:{readingKm:45200}},
 committedAt:"2026-12-08T04:01:01+05:30",
 revision:2,
 ...(gps?{gps,evidenceStatus:"verified" as const}:{})
}) as unknown as DriverEvent;

describe("Timeline driver-event GPS applicability",()=>{
 it("shows 04:00 rotation as a shift event with GPS not required",()=>{
  const event=makeEvent("shift_rotate");
  expect(eventTitle(event)).toBe("04:00 shift rotation");
  expect(eventKind(event)).toBe("shift");
  expect(locationLabel(event)).toBe("GPS not required for this shift rotation");
  expect(eventEvidenceLabel(event,false,true)).toBe("GPS evidence not required for this event");
 });
 it("keeps GPS-required event absence distinct from not-applicable",()=>{
  const event=makeEvent("shift_start");
  expect(locationLabel(event)).toBe("Location not available");
  expect(eventEvidenceLabel(event,false,false)).toBe("Checking GPS evidence…");
  expect(eventEvidenceLabel(event,false,true)).toBe("GPS evidence not available");
 });
 it("continues to display legacy GPS evidence attached to an older rotation",()=>{
  const event=makeEvent("shift_rotate",{latitude:19.076,longitude:72.8777,horizontalAccuracyM:8,fixAt:"2026-12-08T04:01:00+05:30",provider:"legacy"});
  expect(locationLabel(event)).toBe("Location captured · name not available");
  expect(eventEvidenceLabel(event,false,true)).toBe("GPS evidence is attached to this event");
 });
});
