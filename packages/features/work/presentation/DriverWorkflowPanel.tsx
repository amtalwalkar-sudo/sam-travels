import { getDriverSwipeAction } from "./driver-swipe-action";
import { SwipeActionBar } from "./SwipeActionBar";
import { driverPresentationCssVars } from "./driver-presentation";
import type { DriverStateProjection, DriverTransitionCommand } from "../../../core/src/commands";
import { GPS_RECOVERY_WINDOW_MS } from "../../../domain/src/driver-workflow";

type DriverOdometerDraft = Readonly<{ shiftStart: string; shiftEnd: string; boundary: string }>;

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
  gpsEvidencePending: number;
  gpsEvidenceFailed: number;
  gpsEvidenceFailures: ReadonlyArray<{ eventId: string; reason?: string; transitionAt: string; policyVersion: "location-evidence.v1" | "gps-event-fix-v2" }>;
  pendingBlocksWorkflow: boolean;
  pendingBlocksShiftEnd: boolean;
  pendingBoundary: boolean;
  boundaryAt?: string;
  driverBusy: boolean;
  driverMessage: string;
  shiftOn: boolean;
  hasWorkDriverSelection: boolean;
  odometerDrafts: DriverOdometerDraft;
  odometerDraftsReady: boolean;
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
    dispatch: (eventType: DriverTransitionCommand["eventType"], odometerKm?: number) => Promise<boolean>;
    updateOdometerDraft: (field: "shiftStart" | "shiftEnd" | "boundary", value: string) => Promise<void>;
    updateCancellationFeeDraft: (tripId: string, value: string) => Promise<void>;
    submitCancellationFee: (tripId: string) => Promise<void>;
    updateCompletedTripFinancialDraft: (tripId: string, field: "fare" | "toll" | "tollPayer" | "parking" | "parkingPayer", raw: string) => Promise<void>;
    submitCompletedTripFinancials: (tripId: string) => Promise<void>;
  }>;
}>;

export type DriverWorkflowPanelProps = Readonly<{
  workspace: DriverWorkflowWorkspace;
}>;

export function DriverWorkflowPanel({ workspace }: DriverWorkflowPanelProps) {
  const {
    driver, pending, gpsEvidencePending, gpsEvidenceFailed, gpsEvidenceFailures = [], pendingBlocksWorkflow, pendingBlocksShiftEnd, pendingBoundary, boundaryAt, driverBusy,
    driverMessage, shiftOn, hasWorkDriverSelection,
    odometerDrafts = { shiftStart: "", shiftEnd: "", boundary: "" }, odometerDraftsReady = false,
    pendingCancellationFees, cancellationFeeDrafts, cancellationFeeBusy,
    pendingCompletedTripFinancials, completedTripFinancialDrafts, completedTripFinancialBusy, completedTripFinancialSummaries,
  } = workspace;
  const { retry, dispatch, updateOdometerDraft, updateCancellationFeeDraft, submitCancellationFee,
    updateCompletedTripFinancialDraft, submitCompletedTripFinancials } = workspace.actions;
  const swipeAction = getDriverSwipeAction(driver?.state);
  // A failed evidence sidecar and its retained workflow intent can describe
  // the same event. Async status refreshes can briefly publish one side before
  // the other, so derive ownership from the authoritative pending IDs as well
  // as the failure list. Pending recovery owns the retry while an intent exists.
  const pendingEventIds = new Set(pending.map(item => item.command.eventId));
  const visibleGpsEvidenceFailures = gpsEvidenceFailures.filter(
    failure => !pendingEventIds.has(failure.eventId),
  );
  // Also collapse duplicate snapshots of the same intent during recovery.
  const pendingRecovery = [...new Map(
    pending.map(item => [item.command.eventId, item]),
  ).values()].filter(item =>
    !visibleGpsEvidenceFailures.some(failure => failure.eventId === item.command.eventId)
  );

  return (
<section className="driver-card work-driver-card" style={driverPresentationCssVars}>
        <div className="driver-head">
          <div><small>YOUR CURRENT STATUS</small><h2>{!driver ? "Restoring your work" : driver.state.replaceAll("_", " ").replace(/\b\w/g, (c) => c.toUpperCase())}</h2></div>
        </div>
        <p className="driver-message" aria-live="polite">{driverMessage}</p>
        {gpsEvidencePending > 0 && <small className="driver-note" aria-live="polite">
          {gpsEvidencePending} GPS evidence capture(s) pending in the background. You can continue with the next driver action.
        </small>}
        {gpsEvidenceFailed > 0 && <small className="driver-note" role="status">
          {gpsEvidenceFailed} GPS evidence capture(s) could not be verified. The related driver actions remain recorded.
        </small>}
        {visibleGpsEvidenceFailures.map(item => {
          const retryAllowed = Number.isFinite(Date.parse(item.transitionAt)) &&
            Math.abs(Date.now() - Date.parse(item.transitionAt)) <= (item.policyVersion === "gps-event-fix-v2" ? GPS_RECOVERY_WINDOW_MS : 30_000);
          return <div className="pending-row" key={item.eventId}>
            <span>GPS evidence · {item.reason ?? "location unavailable"}</span>
            {retryAllowed
              ? <button disabled={driverBusy} onClick={() => retry(item.eventId)}>Retry GPS</button>
              : <small className="pending-expired">The GPS evidence window expired. The action remains recorded.</small>}
          </div>;
        })}
        <div className="driver-odometer-summary">
          <small>LATEST CONFIRMED ODOMETER</small>
          <strong>{driver?.lastConfirmedOdometerKm === undefined ? "Not available yet" : driver.lastConfirmedOdometerKm.toLocaleString("en-IN") + " km"}</strong>
        </div>
        {!shiftOn && !hasWorkDriverSelection && <p className="driver-note" role="alert">Operating setup is incomplete. Add the business’s single Driver and Vehicle in Business → Driver and Vehicle. Work uses them automatically; no Admin person, role or manual selection is required.</p>}
        <div className="driver-actions driver-actions-stateful">
          {!shiftOn && <>
            <label className="driver-selection">Shift-start odometer (km)
              <input type="number" min={driver?.lastConfirmedOdometerKm ?? 0} step="1" inputMode="numeric"
                value={odometerDrafts.shiftStart || (driver?.lastConfirmedOdometerKm === undefined ? "" : String(driver.lastConfirmedOdometerKm))}
                onChange={event => void updateOdometerDraft("shiftStart", event.target.value)} disabled={driverBusy || !odometerDraftsReady} />
            </label>
            {driver?.lastConfirmedOdometerKm !== undefined && odometerDrafts.shiftStart !== "" &&
              <small className="driver-note">Personal kilometres: {Math.max(0, Number(odometerDrafts.shiftStart) - driver.lastConfirmedOdometerKm)} km</small>}
            {driver?.lastConfirmedOdometerKm === undefined && <small className="driver-note">First shift: personal kilometres are not available.</small>}
            <button className="primary-action" disabled={!driver || !hasWorkDriverSelection || !odometerDraftsReady || driverBusy || pendingBlocksWorkflow ||
              (odometerDrafts.shiftStart === "" && driver?.lastConfirmedOdometerKm === undefined) ||
              !Number.isSafeInteger(Number(odometerDrafts.shiftStart || driver?.lastConfirmedOdometerKm)) ||
              Number(odometerDrafts.shiftStart || driver?.lastConfirmedOdometerKm) < (driver?.lastConfirmedOdometerKm ?? 0)}
              onClick={() => dispatch("shift_start", Number(odometerDrafts.shiftStart || driver?.lastConfirmedOdometerKm))}>Start shift</button>
          </>}
          {driver?.state === "shift_active" && <>
            {pendingBoundary && <div className="pending-list" role="alert">
              <strong>04:00 operational-day boundary reached</strong>
              <p>Confirm the vehicle odometer to close the outgoing shift and continue with the same Driver and Vehicle.</p>
              <label className="driver-selection">Boundary odometer (km)
                <input type="number" min={driver.shiftStartOdometerKm ?? 0} step="1" inputMode="numeric" value={odometerDrafts.boundary || String(driver.lastConfirmedOdometerKm ?? driver.shiftStartOdometerKm ?? "")} onChange={event=>void updateOdometerDraft("boundary", event.target.value)} disabled={driverBusy || !odometerDraftsReady}/>
              </label>
              <button className="primary-action" disabled={driverBusy || !odometerDraftsReady || !Number.isSafeInteger(Number(odometerDrafts.boundary || driver.lastConfirmedOdometerKm || driver.shiftStartOdometerKm)) || Number(odometerDrafts.boundary || driver.lastConfirmedOdometerKm || driver.shiftStartOdometerKm) < (driver.shiftStartOdometerKm ?? 0)} onClick={()=>dispatch("shift_rotate",Number(odometerDrafts.boundary || driver.lastConfirmedOdometerKm || driver.shiftStartOdometerKm))}>Confirm odometer and rotate shift</button>
              <small className="driver-note">Boundary: {boundaryAt ? new Date(boundaryAt).toLocaleString("en-IN",{timeZone:"Asia/Kolkata"}) : "Pending"}</small>
            </div>}
            {!pendingBoundary && swipeAction && <SwipeActionBar label={swipeAction.label} disabled={!driver?.shiftContext || driverBusy || pendingBlocksWorkflow} onConfirm={() => dispatch(swipeAction.eventType)} />}
            {!pendingBoundary && driver?.shiftStartOdometerKm !== undefined ? <>
              <label className="driver-selection">Shift-end odometer (km)
                <input type="number" min={driver.shiftStartOdometerKm} step="1" inputMode="numeric"
            value={odometerDrafts.shiftEnd || String(driver.shiftStartOdometerKm)}
            onChange={event => void updateOdometerDraft("shiftEnd", event.target.value)} disabled={driverBusy || !odometerDraftsReady} />
              </label>
              <small className="driver-note">Business kilometres: {Math.max(0, Number(odometerDrafts.shiftEnd || driver.shiftStartOdometerKm) - driver.shiftStartOdometerKm)} km</small>
              <button className="secondary-action" disabled={driverBusy || !odometerDraftsReady || pendingBlocksShiftEnd ||
                !Number.isSafeInteger(Number(odometerDrafts.shiftEnd || driver.shiftStartOdometerKm)) ||
                Number(odometerDrafts.shiftEnd || driver.shiftStartOdometerKm) < driver.shiftStartOdometerKm}
                onClick={() => dispatch("shift_end", Number(odometerDrafts.shiftEnd || driver.shiftStartOdometerKm))}>End shift</button>
            </> : !pendingBoundary && <button className="secondary-action" disabled={driverBusy || pendingBlocksShiftEnd}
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
              <button
                className="primary-action"
                disabled={cancellationFeeBusy || (cancellationFeeDrafts[tripId] ?? "") === ""}
                onClick={() => void submitCancellationFee(tripId)}
              >Save cancellation fee</button>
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
              <button className="primary-action" disabled={completedTripFinancialBusy||draft.fare===""}
                onClick={()=>void submitCompletedTripFinancials(tripId)}>Submit trip financials</button>
            </div>;
          })}
        </div>}
        {pendingRecovery.length > 0 && <div className="pending-list">
          <strong>Pending recovery</strong>
          {pendingRecovery.map((item) => <div className="pending-row" key={item.command.eventId}>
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
