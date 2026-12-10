/** Generic native bridge envelope. Work workflow contracts live in the Work feature. */
export const BRIDGE_CONTRACT_VERSION = 1 as const;
export type NativeBridgeRequest<T> = {
  bridgeVersion: typeof BRIDGE_CONTRACT_VERSION;
  requestId: string;
  payload: T;
};
export type NativeBridgeResponse<T> = {
  bridgeVersion: typeof BRIDGE_CONTRACT_VERSION;
  requestId: string;
  result: T;
};
