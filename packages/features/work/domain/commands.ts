export const DRIVER_COMMAND_SCHEMA_VERSION = 1 as const;
export const DRIVER_EVENT_TYPES = ["shift_start","shift_end","shift_rotate","trip_start","trip_end","ride_cancel","trip_create","start_ride","end_ride","cancel_ride"] as const;
export type DriverEventType = typeof DRIVER_EVENT_TYPES[number];
export type CommandSurface = "pwa" | "native_overlay";
export type DriverWorkflowState = "idle" | "shift_active" | "going_to_pickup" | "trip_active" | "approach_active" | "needs_attention";
export type DriverTransitionCommand = {
  schemaVersion: typeof DRIVER_COMMAND_SCHEMA_VERSION;
  commandId: string; eventId: string; eventType: DriverEventType; originSurface: CommandSurface;
  transitionAt: string; expectedPriorState: DriverWorkflowState; expectedRevision: number; idempotencyKey: string;
  workflowVersion?: 2;
  driverContext?: {schemaVersion:1;driverId:string;assignmentId:string;vehicleId:string;selectionRevision?:number;driverRevision?:number;vehicleRevision?:number;assignmentRevision?:number};
  tripContext?: {schemaVersion:1;shiftId:string;driverId:string;assignmentId:string;vehicleId:string;operationalDate:string};
  odometer?: {schemaVersion:1;readingKm:number;previousConfirmedKm?:number;personalKm?:number;businessKm?:number};
  rotation?: {schemaVersion:1;outgoingShiftId:string;outgoingShiftStartedAt:string;outgoingStartOdometerKm:number;boundaryAt:string};
};
export type DriverStateProjection = {
  schemaVersion:1; revision:number; state:DriverWorkflowState; shiftStartedAt?:string; tripStartedAt?:string; approachStartedAt?:string;
  lastEventId?:string; shiftId?:string;
  shiftContext?: {schemaVersion:1;driverId:string;assignmentId:string;vehicleId:string;selectionRevision?:number;driverRevision?:number;vehicleRevision?:number;assignmentRevision?:number};
  activeTripId?:string;
  tripContext?: {schemaVersion:1;shiftId:string;driverId:string;assignmentId:string;vehicleId:string;operationalDate:string};
  shiftStartOdometerKm?:number; shiftStartPersonalKm?:number; lastConfirmedOdometerKm?:number;
};
