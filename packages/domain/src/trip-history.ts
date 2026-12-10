import type { OperationalEventV1 as DriverEvent } from "../../core/src/operational-event";
import type { HistoricalTripBackfillV1 } from "./historical-trip-backfill";
export type TripHistoryStatus = "active" | "completed" | "cancelled" | "needs_attention";
export interface TripHistoryRecord {
 source?: "work_event" | "historical_backfill";
 farePaise?: number;
 tollPaise?: number;
 tollPayer?: "driver" | "customer";
 parkingPaise?: number;
 parkingPayer?: "driver" | "customer";
 driverId?: string;
 vehicleId?: string;
 operationalDate?: string;
 attribution?: "admin_declared" | "business_declared";
 actor?: HistoricalTripBackfillV1["actor"];
 id:string; creationEventId?:string; createdAt?:string; startEventId?:string; startedAt?:string;
 startGps?:DriverEvent["gps"]; endEventId?:string; endedAt?:string; endGps?:DriverEvent["gps"];
 status:TripHistoryStatus; reason?:string; driverContext?:DriverEvent["command"]["driverContext"];
 tripContext?:DriverEvent["command"]["tripContext"];
}
/** Rebuild from immutable revision-ordered events; legacy v1 events remain readable. */
export function buildTripHistory(events:readonly DriverEvent[]):TripHistoryRecord[]{
 const ordered=[...events].sort((a,b)=>a.revision-b.revision||Date.parse(a.committedAt)-Date.parse(b.committedAt)||a.eventId.localeCompare(b.eventId));
 const trips:TripHistoryRecord[]=[];let active:TripHistoryRecord|undefined;
 for(const event of ordered){
  const kind=event.command.eventType;
  if(kind==="trip_create"){
   if(active){active.status="needs_attention";active.reason="overlapping_trip_creation";}
   active={id:event.eventId,source:"work_event",creationEventId:event.eventId,createdAt:event.command.transitionAt,tripContext:event.command.tripContext,status:"active"};
   trips.push(active);continue;
  }
  if(kind==="trip_start"){
   if(active){active.status="needs_attention";active.reason="overlapping_trip_start";}
   active={id:event.eventId,source:"work_event",startEventId:event.eventId,startedAt:event.command.transitionAt,startGps:event.gps,
    ...(event.command.driverContext?{driverContext:event.command.driverContext}:{}),status:"active"};
   trips.push(active);continue;
  }
  if(kind==="start_ride"){
   if(!active||active.startedAt){trips.push({id:"unmatched:"+event.eventId,startEventId:event.eventId,startedAt:event.command.transitionAt,startGps:event.gps,status:"needs_attention",reason:"ride_start_without_trip_creation"});}
   else{active.startEventId=event.eventId;active.startedAt=event.command.transitionAt;active.startGps=event.gps;}
   continue;
  }
  if(kind!=="trip_end"&&kind!=="ride_cancel"&&kind!=="end_ride"&&kind!=="cancel_ride")continue;
  if(active && kind==="end_ride" && !active.startedAt){
   active.status="needs_attention";active.reason="end_ride_without_start_ride";active.endEventId=event.eventId;active.endedAt=event.command.transitionAt;active.endGps=event.gps;active=undefined;continue;
  }
  if(active && kind==="cancel_ride" && active.startedAt){
   active.status="needs_attention";active.reason="cancel_after_start_ride";active.endEventId=event.eventId;active.endedAt=event.command.transitionAt;active.endGps=event.gps;active=undefined;continue;
  }
  if(!active){
   const cancelled=kind==="ride_cancel"&&event.command.expectedPriorState==="approach_active";
   trips.push({id:(cancelled?"cancelled-before-start:":"unmatched:")+event.eventId,endEventId:event.eventId,endedAt:event.command.transitionAt,endGps:event.gps,
    status:cancelled?"cancelled":"needs_attention",reason:cancelled?"cancelled_before_trip_start":"trip_close_without_start"});
   continue;
  }
  active.endEventId=event.eventId;active.endedAt=event.command.transitionAt;active.endGps=event.gps;
  active.status=kind==="ride_cancel"||kind==="cancel_ride"?"cancelled":"completed";active=undefined;
 }
 return trips.sort((a,b)=>Date.parse(b.createdAt??b.startedAt??b.endedAt??"")-Date.parse(a.createdAt??a.startedAt??a.endedAt??""));
}

/** Combine immutable Work-derived history with separately attributed manual records.
 * Backfills deliberately carry no Work event IDs, GPS fixes, or shift snapshot.
 */
export function buildTripHistoryWithBackfills(
 events: readonly DriverEvent[],
 backfills: readonly HistoricalTripBackfillV1[],
): TripHistoryRecord[] {
 const eventTrips = buildTripHistory(events).map(trip => ({ ...trip, source: "work_event" as const }));
 const manualTrips = backfills.map(row => ({
  id: "historical-backfill:" + row.backfillId,
  source: "historical_backfill" as const,
  createdAt: row.recordedAt,
  startedAt: row.startedAt,
  endedAt: row.endedAt,
  status: "completed" as const,
  reason: row.reason,
  farePaise: row.farePaise,
  tollPaise: row.tollPaise,
  tollPayer: row.tollPayer,
  parkingPaise: row.parkingPaise,
  parkingPayer: row.parkingPayer,
  driverId: row.driverId,
  vehicleId: row.vehicleId,
  operationalDate: row.operationalDate,
  attribution: row.attribution,
  actor: row.actor,
 }));
 return [...eventTrips, ...manualTrips].sort((a, b) =>
  Date.parse(b.startedAt ?? b.createdAt ?? b.endedAt ?? "") -
  Date.parse(a.startedAt ?? a.createdAt ?? a.endedAt ?? "") || a.id.localeCompare(b.id)
 );
}
