import { useEffect, useState } from "react";
import { getDriverSwipeAction } from "./driver-swipe-action";
import { SwipeActionBar } from "./SwipeActionBar";
import { driverPresentationCssVars } from "./driver-presentation";
import type { DriverStateProjection, DriverTransitionCommand } from "../../../core/src/commands";

type CompletedTripFinancialDraft = {
  fare: string;
  toll: string;
  tollPayer: string;
  parking: string;
  parkingPayer: string;
};

export type DriverWorkflowWorkspace = Readonly<{
  driver: DriverStateProjection | null;
  pending: ReadonlyArray<{ command: DriverTransitionCommand; status: string; reason?: string }>;
  pendingBlocksWorkflow: boolean;
  pendingBoundary: boolean;
  boundaryAt?: string;
  driverBusy: boolean;
  driverMessage: string;
  shiftOn: boolean;
  hasWorkDriverSelection: boolean;
  pendingCancellationFees: ReadonlyArray<{ id: string; data: { tripId: string } }>;
  cancellationFeeDrafts: Readonly<Record<string, string>>;
  cancellationFeeBusy: boolean;
  pendingCompletedTripFinancials: ReadonlyArray<{ id: string; data: { tripId: string } }>;
  completedTripFinancialDrafts: Readonly<Record<string, CompletedTripFinancialDraft>>;
  completedTripFinancialBusy: boolean;
  completedTripFinancialSummaries: Readonly<Record<string, {
    customerChargePaise: number;
    driverExpensesPaise: number;
    netTripEarningsBeforeFuelPaise: number;
  }>>;
  actions: Readonly<{
    retry: (eventId: string) => Promise<void>;
    dispatch: (eventType: DriverTransitionCommand["eventType"], odometerKm?: number) => Promise<void>;
    updateCancellationFeeDraft: (tripId: string, value: string) => Promise<void>;
    submitCancellationFee: (tripId: string) => Promise<void>;
    updateCompletedTripFinancialDraft: (tripId: string, field: "fare" | "toll" | "tollPayer" | "parking" | "parkingPayer", raw: string) => Promise<void>;
    submitCompletedTripFinancials: (tripId: string) => Promise<void>;
  }>;
}>;

export type DriverWorkflowPanelProps = Readonly<{
  workspace: DriverWorkflowWorkspace;
  onConfigureOperatingPair: () => void;
}>;

export function DriverWorkflowPanel({ workspace, onConfigureOperatingPair }: DriverWorkflowPanelProps) {
  const [shiftStartOdometer, setShiftStartOdometer] = useState("");
  const [shiftEndOdometer, setShiftEndOdometer] = useState("");
  const [boundaryOdometer, setBoundaryOdometer] = useState("");
  useEffect(() => {
    setShiftStartOdometer("");
    setShiftEndOdometer("");
    setBoundaryOdometer("");
  }, [workspace.driver?.state, workspace.driver?.lastConfirmedOdometerKm, workspace.driver?.shiftStartOdometerKm]);
  const {
    driver, pending, pendingBlocksWorkflow, pendingBoundary, boundaryAt, driverBusy,
    driverMessage, shiftOn, hasWorkDriverSelection,
    pendingCancellationFees, cancellationFeeDrafts, cancellationFeeBusy,
    pendingCompletedTripFinancials, completedTripFinancialDrafts, completedTripFinancialBusy, completedTripFinancialSummaries,
  } = workspace;
  const { retry, dispatch, updateCancellationFeeDraft, submitCancellationFee,
    updateCompletedTripFinancialDraft, submitCompletedTripFinancials } = workspace.actions;
  const swipeAction = getDriverSwipeAction(driver?.state);

  return (
<section className="driver-card work-driver-card" style={driverPresentationCssVars}>
        <div className="driver-head">
          <div><small>YOUR CURRENT STATUS</small><h2>{!driver ? "Restoring your work" : driver.state.replaceAll("_", " ").replace(/\b\w/g, (c) => c.toUpperCase())}</h2></div>
        </div>
        <p className="driver-message" aria-live="polite">{driverMessage}</p>
        <div className="driver-odometer-summary">
          <small>LATEST CONFIRMED ODOMETER</small>
          <strong>{driver?.lastConfirmedOdometerKm === undefined ? "Not available yet" : driver.lastConfirmedOdometerKm.toLocaleString("en-IN") + " km"}</strong>
        </div>
        {!shiftOn && !hasWorkDriverSelection && <section className="driver-setup-guidance" aria-label="Shift start readiness"><strong>Start shift unavailable</strong><p>No Work driver is selected. Configure the one active Driver with the one active Vehicle in Admin. The app will return here and reload the saved selection.</p><button type="button" className="secondary-action" onClick={onConfigureOperatingPair}>Configure driver and vehicle</button></section>}
        <div className="driver-actions driver-actions-stateful">
          {!shiftOn && <>
            <label className="driver-selection">Shift-start odometer (km)
              <input type="number" min={driver?.lastConfirmedOdometerKm ?? 0} step="1" inputMode="numeric"
                value={shiftStartOdometer || (driver?.lastConfirmedOdometerKm === undefined ? "" : String(driver.lastConfirmedOdometerKm))}
                onChange={event => setShiftStartOdometer(event.target.value)} disabled={driverBusy} />
            </label>
            {driver?.lastConfirmedOdometerKm !== undefined && shiftStartOdometer !== "" &&
              <small className="driver-note">Personal kilometres: {Math.max(0, Number(shiftStartOdometer) - driver.lastConfirmedOdometerKm)} km</small>}
            {driver?.lastConfirmedOdometerKm === undefined && <small className="driver-note">First shift: personal kilometres are not available.</small>}
            {(() => {
              const rawReading = shiftStartOdometer || (driver?.lastConfirmedOdometerKm === undefined ? "" : String(driver.lastConfirmedOdometerKm));
              const reading = Number(rawReading);
              const reasons = [
                !driver ? "Work/Shift state is still restoring." : "",
                !hasWorkDriverSelection ? "No driver is selected for Work." : "",
                driverBusy ? "Another Work action is currently saving." : "",
                pendingBlocksWorkflow ? "A pending action, recovery, or 04:00 boundary must be resolved first." : "",
                rawReading === "" ? "Enter a shift-start odometer; there is no previous confirmed reading." : "",
                rawReading !== "" && !Number.isSafeInteger(reading) ? "The odometer must be a whole number." : "",
                rawReading !== "" && Number.isSafeInteger(reading) && reading < 0 ? "The odometer cannot be negative." : "",
                rawReading !== "" && Number.isSafeInteger(reading) && reading < (driver?.lastConfirmedOdometerKm ?? 0)
                  ? "The reading is below the latest confirmed odometer (" + driver?.lastConfirmedOdometerKm + " km)." : "",
              ].filter(Boolean);
              return <>
                {reasons.length > 0 && <p className="driver-note" role="status">Start shift unavailable: {reasons.join(" ")}</p>}
                <button className="primary-action" disabled={reasons.length > 0}
                  onClick={() => dispatch("shift_start", reading)}>Start shift</button>
              </>;
            })()}
          </>}
          {driver?.state === "shift_active" && <>
            {pendingBoundary && <div className="pending-list" role="alert">
              <strong>04:00 operational-day boundary reached</strong>
              <p>Confirm the vehicle odometer to close the outgoing shift and continue with the same Driver and Vehicle.</p>
              <label className="driver-selection">Boundary odometer (km)
                <input type="number" min={driver.shiftStartOdometerKm ?? 0} step="1" inputMode="numeric" value={boundaryOdometer || String(driver.lastConfirmedOdometerKm ?? driver.shiftStartOdometerKm ?? "")} onChange={event=>setBoundaryOdometer(event.target.value)} disabled={driverBusy}/>
              </label>
              <button className="primary-action" disabled={driverBusy || !Number.isSafeInteger(Number(boundaryOdometer || driver.lastConfirmedOdometerKm || driver.shiftStartOdometerKm)) || Number(boundaryOdometer || driver.lastConfirmedOdometerKm || driver.shiftStartOdometerKm) < (driver.shiftStartOdometerKm ?? 0)} onClick={()=>dispatch("shift_rotate",Number(boundaryOdometer || driver.lastConfirmedOdometerKm || driver.shiftStartOdometerKm))}>Confirm odometer and rotate shift</button>
              <small className="driver-note">Boundary: {boundaryAt ? new Date(boundaryAt).toLocaleString("en-IN",{timeZone:"Asia/Kolkata"}) : "Pending"}</small>
            </div>}
            {!pendingBoundary && swipeAction && <SwipeActionBar label={swipeAction.label} disabled={!driver?.shiftContext || driverBusy || pendingBlocksWorkflow} onConfirm={() => dispatch(swipeAction.eventType)} />}
            {!pendingBoundary && driver?.shiftStartOdometerKm !== undefined ? <>
              <label className="driver-selection">Shift-end odometer (km)
                <input type="number" min={driver.shiftStartOdometerKm} step="1" inputMode="numeric"
            value={shiftEndOdometer || String(driver.shiftStartOdometerKm)}
            onChange={event => setShiftEndOdometer(event.target.value)} disabled={driverBusy} />
              </label>
              <small className="driver-note">Business kilometres: {Math.max(0, Number(shiftEndOdometer || driver.shiftStartOdometerKm) - driver.shiftStartOdometerKm)} km</small>
              <button className="secondary-action" disabled={driverBusy || pendingBlocksWorkflow ||
                !Number.isSafeInteger(Number(shiftEndOdometer || driver.shiftStartOdometerKm)) ||
                Number(shiftEndOdometer || driver.shiftStartOdometerKm) < driver.shiftStartOdometerKm}
                onClick={() => dispatch("shift_end", Number(shiftEndOdometer || driver.shiftStartOdometerKm))}>End shift</button>
            </> : !pendingBoundary && <button className="secondary-action" disabled={driverBusy || pendingBlocksWorkflow}
              onClick={() => dispatch("shift_end")}>End legacy shift</button>}
            {!driver?.shiftContext && <small className="driver-note">This shift uses legacy v1 history. End it and start a new shift to create v2 trips with a fixed Driver and Vehicle snapshot.</small>}
          </>}
          {driver?.state === "going_to_pickup" && <>
            {swipeAction && <SwipeActionBar label={swipeAction.label} disabled={driverBusy || pendingBlocksWorkflow} onConfirm={() => dispatch(swipeAction.eventType)} />}
            <button className="cancel-trip-action" disabled={driverBusy || pendingBlocksWorkflow} onClick={() => dispatch("cancel_ride")}>Cancel trip</button>
          </>}
          {driver?.state === "trip_active" && swipeAction && <SwipeActionBar label={swipeAction.label} disabled={driverBusy || pendingBlocksWorkflow} onConfirm={() => dispatch(swipeAction.eventType)} />}
        </div>
        {pendingCancellationFees.length > 0 && <div className="pending-list driver-form-list" aria-live="polite">
          <strong>Cancellation fee required</strong>
          <p>Save the fee for each cancelled trip before starting another Work action or ending the shift. Enter ₹0 when no fee applies.</p>
          {pendingCancellationFees.map(obligation => {
            const tripId = obligation.data.tripId;
            return <div className="pending-row" key={obligation.id}>
              <label>
                Cancellation fee (₹)
                <input
            type="number"
            min="0"
            step="0.01"
            inputMode="decimal"
            value={cancellationFeeDrafts[tripId] ?? ""}
            onChange={event => void updateCancellationFeeDraft(tripId, event.target.value)}
            disabled={cancellationFeeBusy}
            aria-label="Cancellation fee in rupees"
                />
              </label>
              <div className="form-action-footer"><button
                className="primary-action"
                disabled={cancellationFeeBusy || (cancellationFeeDrafts[tripId] ?? "") === ""}
                onClick={() => void submitCancellationFee(tripId)}
              >Save cancellation fee</button></div>
            </div>;
          })}
        </div>}
        {pendingCompletedTripFinancials.length > 0 && <div className="pending-list" aria-live="polite">
          <strong>Fare and trip financials required</strong>
          <p>Enter Fare to complete this ride's financial entry. ₹0 is valid. Toll and Parking are optional; choose a payer separately for each amount entered.</p>
          {pendingCompletedTripFinancials.map(obligation => {
            const tripId=obligation.data.tripId;
            const draft=completedTripFinancialDrafts[tripId]??{fare:"",toll:"",tollPayer:"",parking:"",parkingPayer:""};
            const summary=completedTripFinancialSummaries[tripId];
            return <div className="pending-row" key={obligation.id}>
              <label>Fare (₹)
                <input type="number" min="0" step="0.01" inputMode="decimal" value={draft.fare}
            onChange={event=>void updateCompletedTripFinancialDraft(tripId,"fare",event.target.value)}
            disabled={completedTripFinancialBusy} aria-label="Fare in rupees" />
              </label>
              <details>
                <summary>Add Toll (optional)</summary>
                <label>Toll (₹)
            <input type="number" min="0" step="0.01" inputMode="decimal" value={draft.toll}
              onChange={event=>void updateCompletedTripFinancialDraft(tripId,"toll",event.target.value)}
              disabled={completedTripFinancialBusy} aria-label="Toll in rupees" />
                </label>
                <label>Toll paid by
            <select value={draft.tollPayer} onChange={event=>void updateCompletedTripFinancialDraft(tripId,"tollPayer",event.target.value)}
              disabled={completedTripFinancialBusy}>
              <option value="">Select payer</option><option value="driver">Driver</option><option value="customer">Customer</option>
            </select>
                </label>
              </details>
              <details>
                <summary>Add Parking (optional)</summary>
                <label>Parking (₹)
            <input type="number" min="0" step="0.01" inputMode="decimal" value={draft.parking}
              onChange={event=>void updateCompletedTripFinancialDraft(tripId,"parking",event.target.value)}
              disabled={completedTripFinancialBusy} aria-label="Parking in rupees" />
                </label>
                <label>Parking paid by
            <select value={draft.parkingPayer} onChange={event=>void updateCompletedTripFinancialDraft(tripId,"parkingPayer",event.target.value)}
              disabled={completedTripFinancialBusy}>
              <option value="">Select payer</option><option value="driver">Driver</option><option value="customer">Customer</option>
            </select>
                </label>
              </details>
              {summary && <small>Customer charge ₹{(summary.customerChargePaise/100).toFixed(2)} · Driver expenses ₹{(summary.driverExpensesPaise/100).toFixed(2)} · Net trip earnings before fuel ₹{(summary.netTripEarningsBeforeFuelPaise/100).toFixed(2)}</small>}
              <div className="form-action-footer"><button className="primary-action" disabled={completedTripFinancialBusy||draft.fare===""}
                onClick={()=>void submitCompletedTripFinancials(tripId)}>Submit trip financials</button></div>
            </div>;
          })}
        </div>}
        {pending.length > 0 && <div className="pending-list">
          <strong>Pending recovery</strong>
          {pending.map((item) => <div className="pending-row" key={item.command.eventId}>
            <span>{item.command.eventType.replaceAll("_", " ")} · {item.status.replaceAll("_", " ")}{item.reason === "gps_recovery_window_expired" ? " · GPS window expired" : ""}</span>
            {item.reason === "gps_recovery_window_expired"
              ? <small className="pending-expired">Reissue as a new action when ready</small>
              : item.status === "pending_location"
                ? <small>GPS check running in the background</small>
                : <button disabled={driverBusy} onClick={() => retry(item.command.eventId)}>Retry GPS</button>}
          </div>)}
        </div>}
      </section>
  );
}
