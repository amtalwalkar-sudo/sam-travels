export type DriverOperatingReadiness =
  | Readonly<{ ready: true }>
  | Readonly<{ ready: false; reason: string }>;

/** Converts authoritative operating-configuration resolution into an explicit fail-closed UI state. */
export async function resolveDriverOperatingReadiness(
  resolve: () => Promise<unknown>,
): Promise<DriverOperatingReadiness> {
  try {
    await resolve();
    return { ready: true };
  } catch (error) {
    return {
      ready: false,
      reason: error instanceof Error && error.message.trim()
        ? error.message
        : "operating_configuration_unavailable",
    };
  }
}
