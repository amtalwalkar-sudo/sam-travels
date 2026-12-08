import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { PeriodNavigation, TimelineEventCard, TimelineEventDetail, TimelineShiftSection, TimelineScreenShell, TimelineShiftDetail } from "../packages/features/timeline";

describe("Timeline presentation component contracts", () => {
  it("renders the compact 04:00 operational-day switcher", () => {
    const html = renderToStaticMarkup(createElement(PeriodNavigation, {
      selectedDate: "2026-11-12", today: "2026-11-15",
      onDateChange: vi.fn(), onMove: vi.fn(), onToday: vi.fn(),
    }));
    expect(html).toContain("OPERATIONAL DAY");
    expect(html).toContain("2026-11-12");
    expect(html).toContain("Previous operational day");
    expect(html).toContain("Next operational day");
    expect(html).toContain("Today");
  });

  it("renders an event as a controlled leaf with a stable event identity", () => {
    const html = renderToStaticMarkup(createElement(TimelineEventCard, {
      event: {
        id: "ride-42", time: "09:30 AM", title: "Ride completed",
        description: "Ride duration · 24m 10s", location: "Bandra West", kind: "ride", summary: createElement("button", null, "End-of-Day Summary"),
      },
      onOpen: vi.fn(),
    }));
    expect(html).toContain("ride-42");
    expect(html).toContain("Ride completed");
    expect(html).toContain("View details");
    expect(html).toContain("End-of-Day Summary");
  });

  it("keeps the event detail layer read-only and renders only supplied evidence", () => {
    const html = renderToStaticMarkup(createElement(TimelineEventDetail, {
      event: {
        title: "Ride completed", category: "RIDE", status: "Completed",
        time: "09:30 AM", duration: "24m 10s", location: "Bandra West",
        evidence: "GPS evidence is attached to this event", fare: "Not available",
      },
      onClose: vi.fn(),
    }));
    expect(html).toContain('role="dialog"');
    expect(html).toContain("GPS evidence is attached to this event");
    expect(html).not.toMatch(/<input|<select|Delete|Edit record/i);
  });

  it("composes shift sections from independent event renderers and an optional summary slot", () => {
    const html = renderToStaticMarkup(createElement(TimelineShiftSection, {
      id: "logical-shift-2026-11-12", title: "Shift · 2026-11-12", status: "ENDED",
      events: [{
        id: "shift-start", time: "08:00 AM", title: "Shift started",
        description: "Recorded driver action", location: "Andheri", kind: "shift",
      }],
      onOpenEvent: vi.fn(),
      summary: createElement("p", null, "Shift summary"),
    }));
    expect(html).toContain("Shift · 2026-11-12");
    expect(html).toContain("Shift summary");
    expect(html).toContain("Shift started");
  });
  it("does not claim the day is empty when Fuel or Tolls/Park sources are unavailable", () => {
    const html = renderToStaticMarkup(createElement(TimelineScreenShell, {
      selectedDate: "2026-11-12", today: "2026-11-15",
      selectedPeriodLabel: "12 Nov 2026 · 04:00–04:00",
      earnedLabel: "Unavailable", outflowLabel: "Incomplete", filter: "fuel",
      loading: false, hasLoadedModel: true, error: "",
      financialError: "Fuel and Tolls/Park records are temporarily unavailable.",
      integrityIssues: [], events: [], selectedEvent: null, selectedShift: null,
      onDateChange: vi.fn(), onMove: vi.fn(), onToday: vi.fn(), onFilterChange: vi.fn(),
      onRefresh: vi.fn(), onOpenEvent: vi.fn(), onCloseEvent: vi.fn(), onCloseShift: vi.fn(),
    }));
    expect(html).toContain("temporarily unavailable");
    expect(html).not.toContain("No Fuel entries recorded");
  });

  it("renders the screen shell from a presentation-only fixture without an application runtime", () => {
    const html = renderToStaticMarkup(createElement(TimelineScreenShell, {
      selectedDate: "2026-11-12",
      today: "2026-11-15",
      selectedPeriodLabel: "12 Nov 2026 · 04:00–04:00",
      earnedLabel: "₹1,200.00",
      outflowLabel: "₹450.00",
      filter: "all",
      loading: false,
      hasLoadedModel: true,
      error: "",
      financialError: "",
      integrityIssues: [],
      events: [],
      selectedEvent: null,
      selectedShift: null,
      onDateChange: vi.fn(), onMove: vi.fn(), onToday: vi.fn(),
      onFilterChange: vi.fn(), onRefresh: vi.fn(), onOpenEvent: vi.fn(),
      onCloseEvent: vi.fn(), onCloseShift: vi.fn(),
    }));
    expect(html).toContain('aria-label="Timeline history"');
    expect(html).toContain("12 Nov 2026");
    expect(html).toContain("Earned");
    expect(html).toContain("Outflow");
    expect(html).toContain("Tolls/Park");
    expect(html).toContain("No activity recorded for this operational day.");
    expect(html).toContain("Timeline is read-only");
    expect(html).not.toContain("Allow location names");
    expect(html).not.toContain("location-consent");
  });

  it("renders shift metric detail without changing or normalizing source value states", () => {
    const html = renderToStaticMarkup(createElement(TimelineShiftDetail, {
      shift: {
        title: "Shift · 2026-11-12",
        status: "Read-only summary",
        rows: [
          { label: "Shift duration", value: "04:12:00", status: "available" },
          { label: "Business distance", value: "In progress", status: "pending" },
          { label: "Fare", value: "Not available", status: "unavailable" },
          { label: "Pickup time", value: "Needs review", status: "invalid" },
        ],
      },
      onClose: vi.fn(),
    }));
    expect(html).toContain("Business distance");
    expect(html).toContain("pending");
    expect(html).toContain("Not available");
    expect(html).toContain("invalid");
    expect(html).toContain('role="dialog"');
  });

});