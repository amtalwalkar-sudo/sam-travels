/** Shared focus/visibility callback used when the WebView returns from Android Settings. */
export function createDeviceReadinessResumeHandler(
  refresh: () => Promise<unknown>,
  visibilityState: () => string,
): () => void {
  return () => {
    if (visibilityState() === "visible") void refresh();
  };
}

/** Keeps readiness refresh success, failure feedback and pending cleanup in one tested path. */
export async function refreshDeviceReadiness<T>(
  readStatus: () => Promise<T>,
  applyStatus: (status: T) => void,
  reportFailure: () => void,
  finish: () => void,
): Promise<void> {
  try {
    applyStatus(await readStatus());
  } catch {
    reportFailure();
  } finally {
    finish();
  }
}
