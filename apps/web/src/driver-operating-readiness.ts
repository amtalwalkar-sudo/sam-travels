export type DriverOperatingReadiness =
  | Readonly<{ ready: true }>
  | Readonly<{ ready: false; reason: string }>;

type ActiveOperatingRecord = Readonly<{ data: Readonly<{ lifecycleState: string }> }>;

export type SingleOperatorPair<TDriver, TVehicle> =
  | Readonly<{ ready: true; driver: TDriver; vehicle: TVehicle }>
  | Readonly<{ ready: false; reason: string }>;

/** Selects exactly one active Driver and Vehicle; never guesses through ambiguity. */
export function resolveSingleOperatorPair<
  TDriver extends ActiveOperatingRecord,
  TVehicle extends ActiveOperatingRecord,
>(
  drivers: readonly TDriver[],
  vehicles: readonly TVehicle[],
): SingleOperatorPair<TDriver, TVehicle> {
  const activeDrivers = drivers.filter(row => row.data.lifecycleState === "active");
  const activeVehicles = vehicles.filter(row => row.data.lifecycleState === "active");
  if (activeDrivers.length !== 1) {
    return { ready: false, reason: activeDrivers.length === 0 ? "operating_driver_missing" : "operating_driver_ambiguous" };
  }
  if (activeVehicles.length !== 1) {
    return { ready: false, reason: activeVehicles.length === 0 ? "operating_vehicle_missing" : "operating_vehicle_ambiguous" };
  }
  return { ready: true, driver: activeDrivers[0], vehicle: activeVehicles[0] };
}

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
