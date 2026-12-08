import { AdminWorkspacePresentation } from "./AdminWorkspacePresentation";

/** Route-level entry point; section composition and source-backed header state live in the presentation adapter. */
export function AdminWorkspace() {
  return <AdminWorkspacePresentation />;
}
