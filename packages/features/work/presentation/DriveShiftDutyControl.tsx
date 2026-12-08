import { useEffect, useState } from "react";
import type { DriverWorkflowWorkspace } from "./DriverWorkflowPanel";

export function DriveShiftDutyControl({ workspace }: { workspace: DriverWorkflowWorkspace }) {
  const { driver, shiftOn, hasWorkDriverSelection, driverBusy, pendingBlocksWorkflow, pendingBoundary } = workspace;
  const { dispatch } = workspace.actions;
  const [startOdometer, setStartOdometer] = useState("");
  const [endOdometer, setEndOdometer] = useState("");
  const [confirmingOffline, setConfirmingOffline] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    setStartOdometer("");
    setEndOdometer("");
    setConfirmingOffline(false);
    setMessage("");
  }, [driver?.state, driver?.lastConfirmedOdometerKm, driver?.shiftStartOdometerKm]);

  const canStart = !!driver && driver.state === "idle" && hasWorkDriverSelection && !driverBusy && !pendingBlocksWorkflow;
  const canEnd = !!driver && driver.state === "shift_active" && !pendingBoundary && !driverBusy && !pendingBlocksWorkflow;
  const toggle = () => {
    setMessage("");
    if (shiftOn) {
      if (canEnd) setConfirmingOffline(true);
      return;
    }
    if (!canStart || !driver) return;
    const odometer = Number(startOdometer || driver.lastConfirmedOdometerKm);
    if (!Number.isSafeInteger(odometer) || odometer < (driver.lastConfirmedOdometerKm ?? 0)) {
      setMessage("Enter a valid shift-start odometer before going Online.");
      return;
    }
    void dispatch("shift_start", odometer);
  };
  const endValue = Number(endOdometer || driver?.lastConfirmedOdometerKm || driver?.shiftStartOdometerKm);
  const endValid = driver?.shiftStartOdometerKm === undefined ||
    (Number.isSafeInteger(endValue) && endValue >= driver.shiftStartOdometerKm);

  return <section className="drive-shift-duty-control" aria-label="Shift duty">
    <div className="driver-head">
      <div><small>YOUR CURRENT STATUS</small>
        <h2>{!driver ? "Restoring your work" : driver.state.replaceAll("_", " ").replace(/\b\w/g, c => c.toUpperCase())}</h2>
      </div>
      <button type="button" className={"shift-duty-toggle" + (shiftOn ? " is-online" : "")}
        aria-pressed={shiftOn}
        disabled={driverBusy || pendingBlocksWorkflow || (shiftOn ? !canEnd : !canStart)}
        onClick={toggle}>{shiftOn ? "Online · Go Offline" : "Go Online"}</button>
    </div>
    {!shiftOn && driver?.state === "idle" && <label className="driver-selection">Shift-start odometer (km)
      <input type="number" min={driver.lastConfirmedOdometerKm ?? 0} step="1" inputMode="numeric"
        value={startOdometer || (driver.lastConfirmedOdometerKm === undefined ? "" : String(driver.lastConfirmedOdometerKm))}
        onChange={event => setStartOdometer(event.target.value)} disabled={driverBusy} />
    </label>}
    {confirmingOffline && <div className="shift-end-confirmation" role="group" aria-label="Confirm shift end">
      <div>
        <strong>Confirm going Offline?</strong>
        {driver?.shiftStartOdometerKm !== undefined && <>
          <label className="driver-selection">Shift-end odometer (km)
            <input type="number" min={driver.shiftStartOdometerKm} step="1" inputMode="numeric"
              value={endOdometer || String(driver.lastConfirmedOdometerKm ?? driver.shiftStartOdometerKm)}
              onChange={event => setEndOdometer(event.target.value)} disabled={driverBusy} />
          </label>
          <small className="driver-note">Business kilometres: {Math.max(0, endValue - driver.shiftStartOdometerKm)} km</small>
        </>}
      </div>
      <button type="button" className="secondary-action" disabled={driverBusy}
        onClick={() => setConfirmingOffline(false)}>Keep Online</button>
      <button type="button" className="primary-action" disabled={driverBusy || pendingBlocksWorkflow || !endValid}
        onClick={() => { setConfirmingOffline(false); void dispatch("shift_end",
          driver?.shiftStartOdometerKm === undefined ? undefined : endValue); }}>Confirm Offline</button>
    </div>}
    {message && <p className="shift-toggle-message" role="alert">{message}</p>}
  </section>;
}
