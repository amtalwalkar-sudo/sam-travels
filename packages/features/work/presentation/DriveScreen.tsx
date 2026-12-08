import type { DriveScreenContextV1 } from "./drive-screen-model";
import { WorkScreenHeading } from "./WorkScreenHeading";
import { WorkScreenShell } from "./WorkScreenShell";
import { WorkScreenStatus } from "./WorkScreenStatus";
import { DriverWorkflowPanel } from "./DriverWorkflowPanel";
import { DriveShiftDutyControl } from "./DriveShiftDutyControl";
import { DriveFinancialProgress } from "./DriveFinancialProgress";
import { EndOfDaySummary } from "./EndOfDaySummary";

/** Feature-owned Work screen. It receives a versioned view/action model and an extension slot. */
export function DriveScreen({ context }: { context: DriveScreenContextV1 }) {
  const { workspace, extensions, loadDaily } = context;
  return (
    <WorkScreenShell
      heading={<WorkScreenHeading />}
      status={<WorkScreenStatus ready={workspace.ready} error={workspace.error} />}
      workflow={
        <>
          <DriveShiftDutyControl workspace={workspace} />
          {loadDaily && <DriveFinancialProgress loadDaily={loadDaily} refreshKey={workspace.driver?.revision ?? 0} />}
          {workspace.lastShiftEnd && loadDaily && <EndOfDaySummary shiftEnd={workspace.lastShiftEnd} loadDaily={loadDaily} />}
          <DriverWorkflowPanel workspace={workspace} />
        </>
      }
      extensions={extensions}
    />
  );
}
