import type { OperationalEventV1 as DriverEvent } from "../../core/src/operational-event";
export const TIMELINE_PROJECTION_VERSION = 1 as const;
export const TIMELINE_TIME_ZONE = "Asia/Kolkata" as const;
export const LOGICAL_SHIFT_BOUNDARY_MINUTES = 240 as const;
export const TIMELINE_V1_METRIC_IDS = ["shift_duration","pickup_time","passenger_trip_time","idle_time","total_fare","toll_total","parking_total","business_km","completed_ride_count","cancelled_attempt_count"] as const;
export type TimelineMetricId = typeof TIMELINE_V1_METRIC_IDS[number];
export type TimelineMetricStatus = "available" | "pending" | "unavailable" | "not_applicable" | "invalid";
export type TimelineMetricUnit = "minutes" | "count" | "minor_currency_units" | "km";
export type TimelineMetric =
  | { status:"available"; value:number; unit:TimelineMetricUnit; currency?:string }
  | { status:"pending"|"unavailable"|"not_applicable"|"invalid"; reason:string; unit:TimelineMetricUnit };
export type TimelineSourceSnapshot<T> =
  | { status:"available"; records:readonly T[] }
  | { status:"pending"; reason?:string }
  | { status:"unavailable"|"invalid"; reason:string };
/** Log Book/Trips-owned financial records; amounts are integer minor units. */
export type TimelineFinancialRecord = { id:string; tripId:string; kind:"fare"|"cancellation_fee"|"toll"|"parking"; amountMinor:number; currency:string; occurredAt:string };
/** Read-only pickup interval evidence supplied by its authoritative source; Timeline owns neither pickup lifecycle nor source records. */
export type TimelinePickupInterval = { id:string; startedAt:string; endedAt:string };
/** Work/Shift-owned odometer evidence; Timeline only consumes the read-only values. */
export type TimelineOdometerReading = { id:string; kind:"start"|"end"; readingKm:number; recordedAt:string };
export type TimelineProjectionInput = {
  events:readonly DriverEvent[];
  asOf?:string;
  pickupIntervals?:TimelineSourceSnapshot<TimelinePickupInterval>;
  financial?:TimelineSourceSnapshot<TimelineFinancialRecord>;
  odometer?:TimelineSourceSnapshot<TimelineOdometerReading>;
};
export type TimelineIntegrityIssue = {
  code:"invalid_event"|"conflicting_duplicate_event_id"|"overlapping_shift_start"|"unmatched_shift_end"|"invalid_shift_interval"|"overlapping_trip_start"|"unmatched_trip_close"|"invalid_trip_interval"|"invalid_pickup_interval"|"overlapping_activity_intervals";
  eventId?:string;
  logicalShiftId?:string;
};
export type TimelineShiftProjection = { id:string; anchorDate:string; eventIds:string[]; metrics:Readonly<Record<TimelineMetricId,TimelineMetric>> };
export type TimelineCalendarDay = { date:string; eventIds:string[]; logicalShiftIds:string[] };
export type TimelineProjection = { schemaVersion:1; timeZone:"Asia/Kolkata"; logicalShiftBoundary:"04:00"; calendarDays:TimelineCalendarDay[]; logicalShifts:TimelineShiftProjection[]; integrityIssues:TimelineIntegrityIssue[] };
type TripSpan = { id:string; endedAt:number; status:"completed"|"cancelled"; ownerShiftId:string };
type ShiftBuilder = {
  id:string; anchorDate:string; eventIds:Set<string>; shiftDurationMs:number; passengerTripMs:number; pickupMs:number;
  completedRideCount:number; cancelledAttemptCount:number; pendingShift:boolean; pendingTrip:boolean; pendingPickup:boolean;
  invalidShift:boolean; missingShiftBoundary:boolean; invalidTrip:boolean; invalidPickup:boolean; invalidTimeAllocation:boolean;
};
const UNIT:Record<TimelineMetricId,TimelineMetricUnit> = {
  shift_duration:"minutes",pickup_time:"minutes",passenger_trip_time:"minutes",idle_time:"minutes",
  total_fare:"minor_currency_units",toll_total:"minor_currency_units",parking_total:"minor_currency_units",
  business_km:"km",completed_ride_count:"count",cancelled_attempt_count:"count",
};
const formatter = new Intl.DateTimeFormat("en-CA",{timeZone:TIMELINE_TIME_ZONE,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
function localParts(timestamp:number):{date:string;minuteOfDay:number} {
  const parts=formatter.formatToParts(new Date(timestamp));
  const value=(type:Intl.DateTimeFormatPartTypes)=>parts.find(p=>p.type===type)?.value??"";
  return {date:value("year")+"-"+value("month")+"-"+value("day"),minuteOfDay:Number(value("hour"))*60+Number(value("minute"))};
}
function shiftDate(date:string,delta:number):string {
  const [y,m,d]=date.split("-").map(Number);
  return new Date(Date.UTC(y,m-1,d+delta)).toISOString().slice(0,10);
}
function anchorDateAt(timestamp:number):string {
  const p=localParts(timestamp); return p.minuteOfDay<LOGICAL_SHIFT_BOUNDARY_MINUTES?shiftDate(p.date,-1):p.date;
}
function shiftIdAt(timestamp:number):string { return "logical-shift:"+anchorDateAt(timestamp); }
function nextBoundary(timestamp:number):number {
  const [y,m,d]=shiftDate(anchorDateAt(timestamp),1).split("-").map(Number);
  return Date.UTC(y,m-1,d,4,0,0)-330*60_000;
}
function dateAt(timestamp:number):string { return localParts(timestamp).date; }
function parseTime(value:string|undefined):number|undefined {
  if(typeof value!=="string")return undefined; const n=Date.parse(value); return Number.isFinite(n)?n:undefined;
}
function createShift(id:string):ShiftBuilder {
  return {id,anchorDate:id.slice(14),eventIds:new Set(),shiftDurationMs:0,passengerTripMs:0,pickupMs:0,completedRideCount:0,cancelledAttemptCount:0,pendingShift:false,pendingTrip:false,pendingPickup:false,invalidShift:false,missingShiftBoundary:false,invalidTrip:false,invalidPickup:false,invalidTimeAllocation:false};
}
type BusyInterval={start:number;end:number;kind:"pickup"|"passenger"};
function addInterval(shifts:Map<string,ShiftBuilder>,start:number,end:number,target:"shiftDurationMs"|"passengerTripMs"|"pickupMs",busy?:Map<string,BusyInterval[]>):void {
  let cursor=start;
  while(cursor<end) {
    const id=shiftIdAt(cursor),until=Math.min(end,nextBoundary(cursor));
    if(until<=cursor)throw new Error("Timeline interval boundary did not advance");
    const shift=shifts.get(id)??createShift(id); shift[target]+=until-cursor; shifts.set(id,shift);
    if(busy&&target!=="shiftDurationMs"){const list=busy.get(id)??[];list.push({start:cursor,end:until,kind:target==="pickupMs"?"pickup":"passenger"});busy.set(id,list);}
    cursor=until;
  }
}
function available(value:number,unit:TimelineMetricUnit,currency?:string):TimelineMetric {
  return currency?{status:"available",value,unit,currency}:{status:"available",value,unit};
}
function unavailable(unit:TimelineMetricUnit,reason:string):TimelineMetric { return {status:"unavailable",unit,reason}; }
function sourceMetric<T>(source:TimelineSourceSnapshot<T>|undefined,unit:TimelineMetricUnit,missing:string):{status:"available";records:readonly T[]}|TimelineMetric {
  if(!source)return unavailable(unit,missing);
  if(source.status==="available")return source;
  if(source.status==="pending")return {status:"pending",unit,reason:source.reason??"source_pending"};
  return {status:source.status,unit,reason:source.reason};
}
function minutes(ms:number):number { return ms/60_000; }
function eventSignature(e:DriverEvent):string {
  return [e.eventId,e.revision,e.committedAt,e.command.eventType,e.command.transitionAt,e.command.expectedPriorState,e.command.idempotencyKey].join("|");
}
/**
 * Pure, disposable Timeline projection. Work events remain authoritative.
 * Finance/Vehicle evidence is accepted only through typed source snapshots;
 * absent upstream contracts remain explicitly unavailable, never fabricated as zero.
 */
export function buildTimelineProjection(input:TimelineProjectionInput):TimelineProjection {
  const shifts=new Map<string,ShiftBuilder>(),issues:TimelineIntegrityIssue[]=[];
  const calendarEvents=new Map<string,Set<string>>(),unique=new Map<string,DriverEvent>();
  const ensure=(id:string):ShiftBuilder=>{const found=shifts.get(id);if(found)return found;const created=createShift(id);shifts.set(id,created);return created;};
  for(const event of input.events) {
    const at=parseTime(event?.command?.transitionAt);
    if(!event?.eventId||!Number.isSafeInteger(event.revision)||event.revision<1||at===undefined||!event.command?.eventType||!["shift_start","shift_end","trip_start","trip_end","ride_cancel","trip_create","start_ride","end_ride","cancel_ride"].includes(event.command.eventType)) {
      issues.push({code:"invalid_event",eventId:event?.eventId});continue;
    }
    const previous=unique.get(event.eventId);
    if(previous) {
      if(eventSignature(previous)!==eventSignature(event)) {
        const id=shiftIdAt(at);ensure(id).invalidTrip=true;ensure(id).invalidShift=true;
        issues.push({code:"conflicting_duplicate_event_id",eventId:event.eventId,logicalShiftId:id});
      }
      continue;
    }
    unique.set(event.eventId,event);
  }
  const events=[...unique.values()].sort((a,b)=>
    Date.parse(a.command.transitionAt)-Date.parse(b.command.transitionAt)||a.revision-b.revision||a.eventId.localeCompare(b.eventId));
  for(const e of events) {
    const at=Date.parse(e.command.transitionAt),id=shiftIdAt(at),day=dateAt(at);
    ensure(id).eventIds.add(e.eventId);
    const ids=calendarEvents.get(day)??new Set<string>();ids.add(e.eventId);calendarEvents.set(day,ids);
  }
  const asOf=parseTime(input.asOf);
  let openShift:DriverEvent|undefined;
  for(const e of events) {
    const kind=e.command.eventType,at=Date.parse(e.command.transitionAt),id=shiftIdAt(at);
    if(kind==="shift_start") {
      if(openShift) {
        const prior=shiftIdAt(Date.parse(openShift.command.transitionAt));ensure(prior).invalidShift=true;ensure(id).invalidShift=true;
        issues.push({code:"overlapping_shift_start",eventId:e.eventId,logicalShiftId:id});
      } else openShift=e;
    } else if(kind==="shift_end") {
      if(!openShift) {ensure(id).invalidShift=true;issues.push({code:"unmatched_shift_end",eventId:e.eventId,logicalShiftId:id});}
      else {
        const start=Date.parse(openShift.command.transitionAt);
        if(at<start) {ensure(shiftIdAt(start)).invalidShift=true;ensure(id).invalidShift=true;issues.push({code:"invalid_shift_interval",eventId:e.eventId,logicalShiftId:id});}
        else addInterval(shifts,start,at,"shiftDurationMs");
        openShift=undefined;
      }
    }
  }
  if(openShift) {
    const start=Date.parse(openShift.command.transitionAt),s=ensure(shiftIdAt(start));
    if(asOf===undefined)s.pendingShift=true;
    else if(asOf<start){s.invalidShift=true;issues.push({code:"invalid_shift_interval",eventId:openShift.eventId,logicalShiftId:s.id});}
    else {
      addInterval(shifts,start,asOf,"shiftDurationMs");
      // Only the current logical segment is incomplete; earlier 04:00
      // rotations have a closed interval and remain finalized.
      ensure(shiftIdAt(asOf)).pendingShift=true;
    }
  }

  for(const shift of shifts.values()) {
    if(shift.shiftDurationMs>0||shift.pendingShift||shift.invalidShift)continue;
    const hasBoundaryEvent=[...shift.eventIds].some(eventId=>{
      const kind=unique.get(eventId)?.command.eventType;
      return kind==="shift_start"||kind==="shift_end";
    });
    if(!hasBoundaryEvent) shift.missingShiftBoundary=true;
  }

  const busyIntervals=new Map<string,BusyInterval[]>();
  const trips:TripSpan[]=[];
  const v2PickupShiftIds=new Set(events.filter(event=>event.command.eventType==="trip_create").map(event=>shiftIdAt(Date.parse(event.command.transitionAt))));
  let activeTrip:{event:DriverEvent;stage:"pickup"|"ride";pickupStart:number;rideStart?:number}|undefined;
  for(const e of events) {
    const kind=e.command.eventType,at=Date.parse(e.command.transitionAt),id=shiftIdAt(at);
    if(kind==="trip_create") {
      if(activeTrip) {
        const prior=shiftIdAt(Date.parse(activeTrip.event.command.transitionAt));ensure(prior).invalidTrip=true;ensure(id).invalidTrip=true;
        issues.push({code:"overlapping_trip_start",eventId:e.eventId,logicalShiftId:id});
      } else activeTrip={event:e,stage:"pickup",pickupStart:at};
    } else if(kind==="trip_start") {
      if(activeTrip) {
        const prior=shiftIdAt(Date.parse(activeTrip.event.command.transitionAt));ensure(prior).invalidTrip=true;ensure(id).invalidTrip=true;
        issues.push({code:"overlapping_trip_start",eventId:e.eventId,logicalShiftId:id});
      } else activeTrip={event:e,stage:"ride",pickupStart:at,rideStart:at};
    } else if(kind==="start_ride") {
      if(!activeTrip||activeTrip.stage!=="pickup"||at<activeTrip.pickupStart) {
        ensure(id).invalidTrip=true;issues.push({code:"unmatched_trip_close",eventId:e.eventId,logicalShiftId:id});
      } else {
        addInterval(shifts,activeTrip.pickupStart,at,"pickupMs",busyIntervals);
        activeTrip.stage="ride";activeTrip.rideStart=at;
      }
    } else if(kind==="end_ride"||kind==="trip_end"||kind==="cancel_ride"||kind==="ride_cancel") {
      if(activeTrip) {
        const invalidStage=(kind==="end_ride"&&activeTrip.stage!=="ride")||(kind==="cancel_ride"&&activeTrip.stage!=="pickup");
        if(invalidStage){
          ensure(id).invalidTrip=true;
          issues.push({code:"invalid_trip_interval",eventId:e.eventId,logicalShiftId:shiftIdAt(Date.parse(activeTrip.event.command.transitionAt))});
          activeTrip=undefined;
          continue;
        }
        const ownerId=shiftIdAt(Date.parse(activeTrip.event.command.transitionAt));
        const cancelled=kind==="cancel_ride"||kind==="ride_cancel";
        const pickupCancellation=cancelled&&activeTrip.stage==="pickup";
        const intervalStart=pickupCancellation?activeTrip.pickupStart:(activeTrip.rideStart??activeTrip.pickupStart);
        if(at<intervalStart) {
          ensure(ownerId).invalidTrip=true;ensure(id).invalidTrip=true;
          issues.push({code:"invalid_trip_interval",eventId:e.eventId,logicalShiftId:ownerId});
        } else {
          trips.push({id:activeTrip.event.eventId,endedAt:at,status:cancelled?"cancelled":"completed",ownerShiftId:ownerId});
          const owner=ensure(ownerId);
          if(cancelled) {owner.cancelledAttemptCount+=1;if(pickupCancellation)addInterval(shifts,intervalStart,at,"pickupMs",busyIntervals);}
          else {owner.completedRideCount+=1;addInterval(shifts,intervalStart,at,"passengerTripMs",busyIntervals);}
        }
        activeTrip=undefined;
      } else if(kind==="ride_cancel"&&e.command.expectedPriorState==="approach_active") {
        trips.push({id:"cancelled-before-start:"+e.eventId,endedAt:at,status:"cancelled",ownerShiftId:id});
        ensure(id).cancelledAttemptCount+=1;
      } else {ensure(id).invalidTrip=true;issues.push({code:"unmatched_trip_close",eventId:e.eventId,logicalShiftId:id});}
    }
  }
  if(activeTrip) {
    const intervalStart=activeTrip.stage==="pickup"?activeTrip.pickupStart:(activeTrip.rideStart??activeTrip.pickupStart);
    const owner=ensure(shiftIdAt(Date.parse(activeTrip.event.command.transitionAt)));
    if(asOf===undefined){owner.pendingTrip=true;if(activeTrip.stage==="pickup")owner.pendingPickup=true;}
    else if(asOf<intervalStart){owner.invalidTrip=true;issues.push({code:"invalid_trip_interval",eventId:activeTrip.event.eventId,logicalShiftId:owner.id});}
    else {
      if(activeTrip.stage==="ride")addInterval(shifts,intervalStart,asOf,"passengerTripMs",busyIntervals);
      else {owner.pendingPickup=true;addInterval(shifts,intervalStart,asOf,"pickupMs",busyIntervals);}
      let cursor=intervalStart;
      while(cursor<asOf) {ensure(shiftIdAt(cursor)).pendingTrip=true;cursor=Math.min(asOf,nextBoundary(cursor));}
    }
  }

  const pickup=sourceMetric(input.pickupIntervals,"minutes","pickup_initiation_source_not_registered");
  if("records" in pickup)for(const interval of pickup.records) {
    const start=parseTime(interval.startedAt),end=parseTime(interval.endedAt);
    if(!interval.id||start===undefined||end===undefined||end<start) {
      const id=start===undefined?undefined:shiftIdAt(start);
      if(id)ensure(id).invalidPickup=true;
      issues.push({code:"invalid_pickup_interval",eventId:interval.id,logicalShiftId:id});
      continue;
    }
    addInterval(shifts,start,end,"pickupMs",busyIntervals);
  }
  for(const [id,intervals] of busyIntervals) {
    const ordered=[...intervals].sort((a,b)=>a.start-b.start||a.end-b.end);
    for(let i=1;i<ordered.length;i++)if(ordered[i].start<ordered[i-1].end) {
      ensure(id).invalidTimeAllocation=true;
      if(ordered[i].kind==="pickup"||ordered[i-1].kind==="pickup")ensure(id).invalidPickup=true;
      issues.push({code:"overlapping_activity_intervals",logicalShiftId:id});
      break;
    }
  }

  const tripById=new Map(trips.map(t=>[t.id,t]));
  const financial=sourceMetric(input.financial,"minor_currency_units","finance_source_not_registered");
  const totals=new Map<string,Record<"total_fare"|"toll_total"|"parking_total",number>>();
  const currencies=new Map<"total_fare"|"toll_total"|"parking_total",Set<string>>();
  const financialInvalid=new Map<"total_fare"|"toll_total"|"parking_total",string>();
  if("records" in financial)for(const record of financial.records) {
    const metric=record.kind==="fare"||record.kind==="cancellation_fee"?"total_fare":record.kind==="toll"?"toll_total":"parking_total";
    const trip=tripById.get(record.tripId);
    if(!record.id||!Number.isSafeInteger(record.amountMinor)||record.amountMinor<0||!/^[A-Z]{3}$/.test(record.currency)||parseTime(record.occurredAt)===undefined||!trip||
      (record.kind==="fare"&&trip.status!=="completed")||(record.kind==="cancellation_fee"&&trip.status!=="cancelled")) {
      financialInvalid.set(metric,"financial_record_invalid_or_unowned");continue;
    }
    const sum=totals.get(trip.ownerShiftId)??{total_fare:0,toll_total:0,parking_total:0};
    sum[metric]+=record.amountMinor;totals.set(trip.ownerShiftId,sum);
    const set=currencies.get(metric)??new Set<string>();set.add(record.currency);currencies.set(metric,set);
  }

  const odometer=sourceMetric(input.odometer,"km","odometer_source_not_registered");
  const odometerGroups=new Map<string,{start:TimelineOdometerReading[];end:TimelineOdometerReading[]}>();
  let odometerInvalid:string|undefined;
  if("records" in odometer)for(const reading of odometer.records) {
    if(!reading.id||!Number.isFinite(reading.readingKm)||reading.readingKm<0||parseTime(reading.recordedAt)===undefined) {odometerInvalid="odometer_reading_invalid";continue;}
    const id=shiftIdAt(Date.parse(reading.recordedAt)),group=odometerGroups.get(id)??{start:[],end:[]};
    group[reading.kind].push(reading);odometerGroups.set(id,group);ensure(id);
  }

  const logicalShifts=[...shifts.values()].sort((a,b)=>a.anchorDate.localeCompare(b.anchorDate)).map((s):TimelineShiftProjection=>{
    const financialMetric=(id:"total_fare"|"toll_total"|"parking_total"):TimelineMetric=>{
      if(!("records" in financial))return financial;
      const bad=financialInvalid.get(id);if(bad)return {status:"invalid",unit:UNIT[id],reason:bad};
      const set=currencies.get(id)??new Set<string>();if(set.size>1)return {status:"invalid",unit:UNIT[id],reason:"mixed_currency_not_comparable"};
      return available(totals.get(s.id)?.[id]??0,UNIT[id],[...set][0]);
    };
    let businessKm:TimelineMetric;
    if(!("records" in odometer))businessKm=odometer;
    else if(odometerInvalid)businessKm={status:"invalid",unit:"km",reason:odometerInvalid};
    else {
      const pair=odometerGroups.get(s.id);
      if(!pair||pair.start.length===0&&pair.end.length===0)businessKm=unavailable("km","odometer_readings_missing");
      else if(pair.start.length!==1||pair.end.length!==1)businessKm=pair.start.length>1||pair.end.length>1
        ?{status:"invalid",unit:"km",reason:"duplicate_odometer_boundary_reading"}:{status:"pending",unit:"km",reason:"odometer_pair_incomplete"};
      else if(pair.end[0].readingKm<pair.start[0].readingKm)businessKm={status:"invalid",unit:"km",reason:"odometer_decreased"};
      else businessKm=available(pair.end[0].readingKm-pair.start[0].readingKm,"km");
    }
    const duration:TimelineMetric=s.invalidShift?{status:"invalid",unit:"minutes",reason:"shift_event_sequence_invalid"}:
      s.pendingShift?{status:"pending",unit:"minutes",reason:"shift_end_not_recorded"}:
      s.missingShiftBoundary?unavailable("minutes","shift_boundaries_not_recorded"):available(minutes(s.shiftDurationMs),"minutes");
    const passenger:TimelineMetric=s.invalidTrip||s.invalidTimeAllocation?{status:"invalid",unit:"minutes",reason:"trip_event_sequence_invalid"}:
      s.pendingTrip?{status:"pending",unit:"minutes",reason:"trip_end_not_recorded"}:available(minutes(s.passengerTripMs),"minutes");
    const pickupMetric:TimelineMetric=v2PickupShiftIds.has(s.id)
      ?s.invalidTrip||s.invalidPickup||s.invalidTimeAllocation?{status:"invalid",unit:"minutes",reason:"pickup_or_trip_interval_invalid"}:s.pendingPickup?{status:"pending",unit:"minutes",reason:"trip_pickup_in_progress"}:available(minutes(s.pickupMs),"minutes")
      :!("records" in pickup)?pickup:
       s.invalidPickup||s.invalidTimeAllocation?{status:"invalid",unit:"minutes",reason:"pickup_or_activity_interval_invalid"}:
       available(minutes(s.pickupMs),"minutes");
    let idleMetric:TimelineMetric;
    if(s.invalidShift||s.invalidTrip||s.invalidPickup||s.invalidTimeAllocation)idleMetric={status:"invalid",unit:"minutes",reason:"shift_or_activity_interval_invalid"};
    else if(duration.status!=="available")idleMetric=duration;
    else if(passenger.status!=="available")idleMetric=passenger;
    else if(pickupMetric.status!=="available")idleMetric=pickupMetric;
    else {
      const idleMs=s.shiftDurationMs-s.passengerTripMs-s.pickupMs;
      idleMetric=idleMs< -1?{status:"invalid",unit:"minutes",reason:"activity_time_exceeds_shift_duration"}:available(minutes(Math.max(0,idleMs)),"minutes");
    }
    const completed:TimelineMetric=s.invalidTrip?{status:"invalid",unit:"count",reason:"trip_event_sequence_invalid"}:available(s.completedRideCount,"count");
    const cancelled:TimelineMetric=s.invalidTrip?{status:"invalid",unit:"count",reason:"trip_event_sequence_invalid"}:available(s.cancelledAttemptCount,"count");
    return {id:s.id,anchorDate:s.anchorDate,eventIds:[...s.eventIds].sort(),metrics:{
      shift_duration:duration,pickup_time:pickupMetric,
      passenger_trip_time:passenger,idle_time:idleMetric,
      total_fare:financialMetric("total_fare"),toll_total:financialMetric("toll_total"),
      parking_total:financialMetric("parking_total"),business_km:businessKm,
      completed_ride_count:completed,cancelled_attempt_count:cancelled,
    }};
  });
  const calendarDays=[...calendarEvents.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([date,ids])=>{
    const shiftIds=new Set<string>();for(const eventId of ids){const e=unique.get(eventId)!;shiftIds.add(shiftIdAt(Date.parse(e.command.transitionAt)));}
    return {date,eventIds:[...ids].sort(),logicalShiftIds:[...shiftIds].sort()};
  });
  return {schemaVersion:TIMELINE_PROJECTION_VERSION,timeZone:TIMELINE_TIME_ZONE,logicalShiftBoundary:"04:00",calendarDays,logicalShifts,integrityIssues:issues};
}
