import "fake-indexeddb/auto";
import {beforeEach,describe,expect,it} from "vitest";
import {browserDatabase} from "../packages/storage-browser/src/database";
import {DexieDriverWorkflowRepository} from "../packages/storage-browser/src/driver-workflow";
import {DexieRecordRepository} from "../packages/storage-browser/src";
import {WorkDriverSelectionService} from "../packages/application/src/work-driver-selection-service";
import {createDriverCommandV2,DriverWorkflowService} from "../packages/features/work";
import {buildTripHistory} from "../packages/domain/src/trip-history";
import {TripFinancialService,submitCompletedTripFinancials} from "../packages/application/src/trip-financial-service";
import {isDriverWorkflowBlockedByForms} from "../packages/features/work";
import {operationalDateAt} from "../packages/domain/src/work-driver-context";
import {isOperationalBoundaryPending,nextOperationalBoundaryAt} from "../packages/domain/src/driver-workflow";
import type {GpsFix} from "../packages/core/src/types";
import parity from "./fixtures/driver-workflow-parity-v1.json";

const base=Date.now()-20_000;
const timestamp=new Date(base-26*60*60_000).toISOString();
const records=[
 {id:"feature:driver-records:driver:driver-v2",schemaVersion:1,createdAt:timestamp,updatedAt:timestamp,source:"web" as const,revision:1,data:{schemaVersion:1,driverId:"driver-v2",name:"Driver V2",lifecycleState:"active"}},
 {id:"feature:driver-records:assignment:driver-v2",schemaVersion:1,createdAt:timestamp,updatedAt:timestamp,source:"web" as const,revision:1,data:{schemaVersion:1,driverId:"driver-v2",assignments:[{assignmentId:"assignment-v2",vehicleId:"feature:vehicle:MH01AB1234",assignedAt:timestamp}]}},
 {id:"feature:vehicle:MH01AB1234",schemaVersion:1,createdAt:timestamp,updatedAt:timestamp,source:"web" as const,revision:1,data:{schemaVersion:1,registrationNumber:"MH01AB1234",make:"Make",model:"Model",vehicleType:"Sedan",fuelType:"Petrol",yearOfManufacture:2024,ownership:"Owned",lifecycleState:"active"}},
];
const gpsAt=(fixAt:string):GpsFix=>({latitude:19.076,longitude:72.8777,horizontalAccuracyM:8,fixAt,provider:"browser-geolocation"});

describe("version 2 Work trip lifecycle",()=>{
 it("applies the Asia/Kolkata 04:00 operational date boundary exactly",()=>{
  expect(operationalDateAt("2026-11-08T22:29:59.000Z")).toBe("2026-11-08");
  expect(operationalDateAt("2026-11-08T22:30:00.000Z")).toBe("2026-11-09");
 });
 beforeEach(async()=>{await browserDatabase.delete();await browserDatabase.open();});
 it("rejects a rotation timestamp that is not the next exact 04:00 boundary",async()=>{
  const startedAt="2026-11-08T20:00:00.000Z";
  const boundaryAt=nextOperationalBoundaryAt(startedAt);
  const transitionAt=new Date(Date.parse(boundaryAt)+120_000).toISOString();
  const snapshot={schemaVersion:1 as const,revision:0,state:"shift_active" as const,shiftId:"wrong-boundary-shift",
   shiftStartedAt:startedAt,shiftStartOdometerKm:12000,lastConfirmedOdometerKm:12000};
  await browserDatabase.driverState.put({id:"driver-state",value:snapshot});
  const valid=createDriverCommandV2(snapshot,"shift_rotate","pwa","wrong-boundary-rotation",transitionAt,
   {schemaVersion:1,readingKm:12050,businessKm:50},
   {schemaVersion:1,outgoingShiftId:"wrong-boundary-shift",outgoingShiftStartedAt:startedAt,
    outgoingStartOdometerKm:12000,boundaryAt});
  const command={...valid,rotation:{...valid.rotation!,boundaryAt:new Date(Date.parse(boundaryAt)+60_000).toISOString()}};
  const repository=new DexieDriverWorkflowRepository();
  await expect(repository.queueIntent({command,status:"pending_location",createdAt:transitionAt,updatedAt:transitionAt}))
   .rejects.toThrow("shift_rotation_boundary_mismatch");
  expect(await repository.getSnapshot()).toMatchObject({state:"shift_active",revision:0,shiftId:"wrong-boundary-shift"});
  expect(await repository.getIntent("wrong-boundary-rotation")).toBeUndefined();
  expect(await repository.listEvents()).toHaveLength(0);
  expect(await browserDatabase.driverOutbox.count()).toBe(0);
 });
 it("defers 04:00 rotation while a trip is active using the shared parity contract",async()=>{
  expect(parity.activeTripRotation.allowed).toBe(false);
  const startedAt="2026-11-08T20:00:00.000Z";
  const boundaryAt="2026-11-08T22:30:00.000Z";
  const snapshot={schemaVersion:1 as const,revision:4,state:"trip_active" as const,shiftId:"active-shift",
   shiftStartedAt:startedAt,shiftStartOdometerKm:12000,lastConfirmedOdometerKm:12000,activeTripId:"active-trip"};
  await browserDatabase.driverState.put({id:"driver-state",value:snapshot});
  const command=createDriverCommandV2(snapshot,"shift_rotate","pwa","active-trip-rotation",
   "2026-11-08T22:31:00.000Z",{schemaVersion:1,readingKm:12125,businessKm:125},
   {schemaVersion:1,outgoingShiftId:"active-shift",outgoingShiftStartedAt:startedAt,outgoingStartOdometerKm:12000,boundaryAt});
  const repository=new DexieDriverWorkflowRepository();
  await expect(repository.queueIntent({command,status:"pending_location",createdAt:boundaryAt,updatedAt:boundaryAt}))
   .rejects.toThrow("shift_rotation_during_active_trip");
  expect(await repository.listPending()).toHaveLength(0);
  expect(await repository.listEvents()).toHaveLength(0);
  expect(await repository.getSnapshot()).toMatchObject({state:"trip_active",activeTripId:"active-trip",revision:4});
 });
 it("rotates after trip and Fare closeout",async()=>{
  await browserDatabase.records.bulkPut(records);
  const repository=new DexieDriverWorkflowRepository();
  const recordsRepository=new DexieRecordRepository();
  const selection=new WorkDriverSelectionService(recordsRepository,repository);
  await selection.selectDriver("driver-v2");
  const startedAt=timestamp;
  const boundaryAt=nextOperationalBoundaryAt(startedAt);
  const at=(seconds:number)=>new Date(Date.parse(boundaryAt)+seconds*1000).toISOString();
  const send=async(type:"shift_start"|"trip_create"|"start_ride"|"end_ride"|"shift_rotate",
   id:string,transitionAt:string,odometer?:{schemaVersion:1;readingKm:number;businessKm?:number},
   rotation?:{schemaVersion:1;outgoingShiftId:string;outgoingShiftStartedAt:string;outgoingStartOdometerKm:number;boundaryAt:string})=>{
   const snapshot=await repository.getSnapshot();
   const command=createDriverCommandV2(snapshot,type,"pwa",id,transitionAt,odometer,rotation);
   await repository.queueIntent({command,status:"pending_location",createdAt:transitionAt,updatedAt:transitionAt});
   return repository.completeIntent(id,type==="shift_rotate"?undefined:gpsAt(transitionAt),new Date(Date.parse(transitionAt)+1_000).toISOString());
  };
  await send("shift_start","boundary-shift-start",startedAt,{schemaVersion:1,readingKm:45_000});
  await send("trip_create","boundary-trip-create",at(-60));
  await send("start_ride","boundary-ride-start",at(-30));
  const rotation={schemaVersion:1 as const,outgoingShiftId:"boundary-shift-start",
   outgoingShiftStartedAt:startedAt,outgoingStartOdometerKm:45_000,boundaryAt};
  const active=await repository.getSnapshot();
  const blocked=createDriverCommandV2(active,"shift_rotate","pwa","boundary-rotation-deferred",at(60),
   {schemaVersion:1,readingKm:45_100,businessKm:100},rotation);
  await expect(repository.queueIntent({command:blocked,status:"pending_location",createdAt:at(60),updatedAt:at(60)}))
   .rejects.toThrow("shift_rotation_during_active_trip");
  expect(await repository.getSnapshot()).toMatchObject({state:"trip_active",revision:3,activeTripId:"boundary-trip-create"});
  expect(await repository.getIntent("boundary-rotation-deferred")).toBeUndefined();

  await send("end_ride","boundary-ride-end",at(120));
  const farePending=await repository.getSnapshot();
  const prematureRotation=createDriverCommandV2(farePending,"shift_rotate","pwa","boundary-rotation-before-fare",at(150),
   {schemaVersion:1,readingKm:45_100,businessKm:100},rotation);
  await expect(repository.queueIntent({command:prematureRotation,status:"pending_location",createdAt:at(150),updatedAt:at(150)}))
   .rejects.toThrow("trip_completed_financials_required");
  expect(await repository.getSnapshot()).toMatchObject({state:"shift_active",revision:4});
  await submitCompletedTripFinancials(recordsRepository,"web","boundary-trip-create",{farePaise:0},"boundary-fare-submission");
  await send("shift_rotate","boundary-shift-rotate",at(180),
   {schemaVersion:1,readingKm:45_100,businessKm:100},rotation);
  expect(await repository.getGpsEvidence("boundary-shift-rotate")).toBeUndefined();
  const rotationEvent=(await repository.listEvents()).find(event=>event.eventId==="boundary-shift-rotate");
  expect(rotationEvent?.evidenceStatus).toBeUndefined();
  const operationalDate=operationalDateAt(startedAt);
  const daily=await browserDatabase.records.get("work:daily-business-km:"+encodeURIComponent("feature:vehicle:MH01AB1234")+":"+operationalDate);
  expect(daily?.data).toMatchObject({totalBusinessKm:100,unallocatedBusinessKm:0,
   entries:[{shiftId:"boundary-shift-start",shiftEndEventId:"boundary-shift-rotate",
    shiftEndedAt:boundaryAt,businessKm:100,allocationStatus:"allocated"}]});
  expect(await repository.listEvents()).toHaveLength(5);
  expect(await repository.listPending()).toHaveLength(0);
 });
 it("captures Work Driver context at shift start and immutable trip context at trip creation",async()=>{
  await browserDatabase.records.bulkPut(records);
  const repository=new DexieDriverWorkflowRepository();
  const recordsRepository=new DexieRecordRepository();
  const selection=new WorkDriverSelectionService(recordsRepository,repository);
  await selection.selectDriver("driver-v2");
  let fixAt=new Date(base).toISOString();
  const service=new DriverWorkflowService(repository,{capture:async()=>gpsAt(fixAt)});
  const send=async(type:"shift_start"|"shift_end"|"trip_create"|"start_ride"|"end_ride"|"cancel_ride",id:string,offset:number,readingKm?:number)=>{
   fixAt=new Date(base+offset).toISOString();
   const snapshot=await repository.getSnapshot();
   const odometer=type==="shift_start"&&readingKm!==undefined
    ?{schemaVersion:1 as const,readingKm,...(snapshot.lastConfirmedOdometerKm===undefined?{}:{previousConfirmedKm:snapshot.lastConfirmedOdometerKm,personalKm:readingKm-snapshot.lastConfirmedOdometerKm})}
    :type==="shift_end"&&readingKm!==undefined
     ?{schemaVersion:1 as const,readingKm,businessKm:readingKm-(snapshot.shiftStartOdometerKm??readingKm)}
     :undefined;
   const command=createDriverCommandV2(snapshot,type,"pwa",id,fixAt,odometer);
   const result=await service.dispatch(command);
   expect(result.status).toBe("recorded");
   return result.snapshot;
  };
  await send("shift_start","shift-v2",0,45000);
  const afterShift=await repository.getSnapshot();
  expect(afterShift.shiftId).toBe("shift-v2");
  expect(afterShift.shiftContext).toEqual({schemaVersion:1,driverId:"driver-v2",assignmentId:"assignment-v2",vehicleId:"feature:vehicle:MH01AB1234",selectionRevision:1,driverRevision:1,vehicleRevision:1,assignmentRevision:1});
  expect((await recordsRepository.get<{schemaVersion:1;driverId:string;lockedShiftId?:string}>("work:selected-driver"))?.data.lockedShiftId).toBe("shift-v2");
  await expect(selection.selectDriver("driver-v2")).rejects.toThrow("work_driver_selection_locked_during_shift");
  const driverRow=await browserDatabase.records.get("feature:driver-records:driver:driver-v2");
  const vehicleRow=await browserDatabase.records.get("feature:vehicle:MH01AB1234");
  expect(driverRow&&vehicleRow).toBeTruthy();
  await browserDatabase.records.put({...driverRow!,revision:driverRow!.revision+1,updatedAt:new Date(base+500).toISOString(),
   data:{...(driverRow!.data as Record<string,unknown>),lifecycleState:"inactive"}});
  await browserDatabase.records.put({...vehicleRow!,revision:vehicleRow!.revision+1,updatedAt:new Date(base+500).toISOString(),
   data:{...(vehicleRow!.data as Record<string,unknown>),lifecycleState:"inactive"}});

  await send("trip_create","trip-v2-1",1_000);
  const pickup=await repository.getSnapshot();
  expect(pickup.state).toBe("going_to_pickup");
  expect(pickup.activeTripId).toBe("trip-v2-1");
  expect(pickup.tripContext).toMatchObject({schemaVersion:1,shiftId:"shift-v2",driverId:"driver-v2",assignmentId:"assignment-v2",vehicleId:"feature:vehicle:MH01AB1234"});
  expect(pickup.tripContext?.operationalDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);

  await send("start_ride","ride-v2-1-start",2_000);
  expect((await repository.getSnapshot()).state).toBe("trip_active");
  await send("end_ride","ride-v2-1-end",3_000);
  expect((await repository.getSnapshot()).state).toBe("shift_active");
  const completedObligation=await recordsRepository.get<{data:{kind:string;status:string;endRideEventId:string}}>("work:trip-financial-obligation:trip-v2-1");
  expect(completedObligation?.data).toMatchObject({kind:"completed_ride_financials",status:"pending",endRideEventId:"ride-v2-1-end"});
  const formsReady={cancellationFeesReady:true,completedTripFinancialsReady:true,pendingCancellationFees:0,
   pendingCompletedTripFinancials:1,cancellationFeeBusy:false,completedTripFinancialBusy:false,pendingDriverIntents:0,pendingBoundary:false};
  expect(isDriverWorkflowBlockedByForms(formsReady)).toBe(true);
  fixAt=new Date(base+3_500).toISOString();
  const pendingFareSnapshot=await repository.getSnapshot();
  const prematureTrip=createDriverCommandV2(pendingFareSnapshot,"trip_create","pwa","trip-v2-premature",fixAt);
  await expect(service.dispatch(prematureTrip)).rejects.toThrow("trip_completed_financials_required");
  expect(await repository.getIntent("trip-v2-premature")).toBeUndefined();
  await submitCompletedTripFinancials(recordsRepository,"web","trip-v2-1",{farePaise:0},"trip-v2-1-fare");
  expect(isDriverWorkflowBlockedByForms({...formsReady,pendingCompletedTripFinancials:0})).toBe(false);

  await send("trip_create","trip-v2-2",4_000);
  const cancelledTripContext=(await repository.getSnapshot()).tripContext;
  await send("cancel_ride","trip-v2-2-cancel",5_000);
  expect((await repository.getSnapshot()).state).toBe("shift_active");
  const cancellationObligation=await recordsRepository.get<{schemaVersion:number;tripId:string;kind:string;status:string;cancellationEventId:string;tripContext:unknown}>(
   "work:trip-financial-obligation:trip-v2-2",
  );
  expect(cancellationObligation?.data).toMatchObject({
   schemaVersion:1,tripId:"trip-v2-2",kind:"cancellation_fee",status:"pending",cancellationEventId:"trip-v2-2-cancel",tripContext:cancelledTripContext,
  });
  expect(cancellationObligation?.data).not.toHaveProperty("toll");
  expect(cancellationObligation?.data).not.toHaveProperty("parking");
  fixAt=new Date(base+6_000).toISOString();
  const blockedSnapshot=await repository.getSnapshot();
  const blockedEnd=createDriverCommandV2(blockedSnapshot,"shift_end","pwa","shift-v2-end",fixAt,{schemaVersion:1,readingKm:45200,businessKm:200});
  await expect(service.dispatch(blockedEnd)).rejects.toThrow("trip_cancellation_fee_required");
  expect(await repository.getIntent("shift-v2-end")).toBeUndefined();
  const financial=new TripFinancialService(recordsRepository,"web");
  expect(isDriverWorkflowBlockedByForms({...formsReady,pendingCompletedTripFinancials:0,pendingCancellationFees:1})).toBe(true);
  await financial.submitCancellationFee("trip-v2-2",0,"cancellation-fee-op");
  expect(isDriverWorkflowBlockedByForms({...formsReady,pendingCompletedTripFinancials:0,pendingCancellationFees:0})).toBe(false);
  await send("shift_end","shift-v2-end",6_000,45200);
  expect((await repository.getSnapshot()).state).toBe("idle");
  const dailyDistance=await recordsRepository.get<{schemaVersion:1;kind:string;vehicleId:string;operationalDate:string;entries:Array<{shiftId:string;shiftEndEventId:string;startOdometerKm:number;endOdometerKm:number;businessKm:number}>;totalBusinessKm:number}>(
   "work:daily-business-km:"+encodeURIComponent("feature:vehicle:MH01AB1234")+":"+operationalDateAt(new Date(base).toISOString()),
  );
  expect(dailyDistance?.data).toMatchObject({kind:"daily_business_kilometres",totalBusinessKm:200});
  expect(dailyDistance?.data.entries[0]).toMatchObject({shiftId:"shift-v2",shiftEndEventId:"shift-v2-end",startOdometerKm:45000,endOdometerKm:45200,businessKm:200});
  expect((await repository.getSnapshot()).lastConfirmedOdometerKm).toBe(45200);
  expect((await recordsRepository.get<{schemaVersion:1;driverId:string;lockedShiftId?:string}>("work:selected-driver"))?.data.lockedShiftId).toBeUndefined();

  const events=await repository.listEvents();
  const shiftEvent=events.find(event=>event.eventId==="shift-v2")!;
  const createEvent=events.find(event=>event.eventId==="trip-v2-1")!;
  expect(shiftEvent.command.driverContext).toEqual(afterShift.shiftContext);
  expect(createEvent.command.tripContext).toEqual(pickup.tripContext);
  const history=buildTripHistory(events);
  expect(history).toHaveLength(2);
  expect(history.find(trip=>trip.id==="trip-v2-1")).toMatchObject({status:"completed",tripContext:pickup.tripContext});
  expect(history.find(trip=>trip.id==="trip-v2-2")).toMatchObject({status:"cancelled"});
 });

 it("keeps Work offline when Fare is submitted after the driver has ended the shift",async()=>{
  await browserDatabase.records.bulkPut(records);
  const repository=new DexieDriverWorkflowRepository();
  const recordsRepository=new DexieRecordRepository();
  await new WorkDriverSelectionService(recordsRepository,repository).selectDriver("driver-v2");
  const service=new DriverWorkflowService(repository,{capture:async transitionAt=>gpsAt(transitionAt)});
  const send=async(
   type:"shift_start"|"trip_create"|"start_ride"|"end_ride"|"shift_end",
   id:string,offset:number,
   odometer?:{schemaVersion:1;readingKm:number;businessKm?:number},
  )=>{
   const snapshot=await repository.getSnapshot();
   const command=createDriverCommandV2(snapshot,type,"pwa",id,new Date(base+offset).toISOString(),odometer);
   return service.dispatch(command);
  };

  await send("shift_start","fare-after-shift-start",0,{schemaVersion:1,readingKm:45000});
  await send("trip_create","fare-after-shift-trip",1_000);
  await send("start_ride","fare-after-shift-ride-start",2_000);
  await send("end_ride","fare-after-shift-ride-end",3_000);
  const pendingFare=await recordsRepository.get<{data:{status:string;kind:string}}>(
   "work:trip-financial-obligation:fare-after-shift-trip",
  );
  expect(pendingFare?.data).toMatchObject({kind:"completed_ride_financials",status:"pending"});

  await send("shift_end","fare-after-shift-end",4_000,{schemaVersion:1,readingKm:45200,businessKm:200});
  const ended=await repository.getSnapshot();
  expect(ended).toMatchObject({state:"idle",revision:5,lastEventId:"fare-after-shift-end"});
  const eventsBeforeFare=await repository.listEvents();
  expect(eventsBeforeFare.map(event=>event.eventId)).toEqual([
   "fare-after-shift-start","fare-after-shift-trip","fare-after-shift-ride-start",
   "fare-after-shift-ride-end","fare-after-shift-end",
  ]);

  await submitCompletedTripFinancials(
   recordsRepository,"web","fare-after-shift-trip",{farePaise:0},"fare-after-shift-submit",
  );

  const afterFare=await repository.getSnapshot();
  expect(afterFare).toMatchObject({state:"idle",revision:5,lastEventId:"fare-after-shift-end"});
  expect((await repository.listEvents()).map(event=>event.eventId)).toEqual(
   eventsBeforeFare.map(event=>event.eventId),
  );
  const submitted=await recordsRepository.get<{data:{status:string;farePaise:number}}>(
   "work:trip-financial-obligation:fare-after-shift-trip",
  );
  expect(submitted?.data).toMatchObject({status:"submitted",farePaise:0});
 });

 it("chains confirmed odometer readings, rejects rollback and aggregates multiple shifts",async()=>{
  await browserDatabase.records.bulkPut(records);
  const repository=new DexieDriverWorkflowRepository();
  const recordsRepository=new DexieRecordRepository();
  await new WorkDriverSelectionService(recordsRepository,repository).selectDriver("driver-v2");
  let fixAt=new Date(base).toISOString();
  const service=new DriverWorkflowService(repository,{capture:async()=>gpsAt(fixAt)});
  const send=async(type:"shift_start"|"shift_end",id:string,offset:number,readingKm:number)=>{
   fixAt=new Date(base+offset).toISOString();
   const snapshot=await repository.getSnapshot();
   const odometer=type==="shift_start"
    ?{schemaVersion:1 as const,readingKm,...(snapshot.lastConfirmedOdometerKm===undefined?{}:{previousConfirmedKm:snapshot.lastConfirmedOdometerKm,personalKm:readingKm-snapshot.lastConfirmedOdometerKm})}
    :{schemaVersion:1 as const,readingKm,businessKm:readingKm-(snapshot.shiftStartOdometerKm??readingKm)};
   const command=createDriverCommandV2(snapshot,type,"pwa",id,fixAt,odometer);
   return service.dispatch(command);
  };
  await send("shift_start","odo-shift-1-start",0,parity.personalDistance.firstShiftStartOdometerKm);
  await send("shift_end","odo-shift-1-end",1000,parity.personalDistance.previousShiftEndOdometerKm);
  await send("shift_start","odo-shift-2-start",2000,parity.personalDistance.nextShiftStartOdometerKm);
  const snapshot=await repository.getSnapshot();
  expect(snapshot).toMatchObject({shiftStartOdometerKm:12125,lastConfirmedOdometerKm:12125});
  const startEvent=(await repository.listEvents()).find(event=>event.eventId==="odo-shift-2-start");
  expect(startEvent?.command.odometer).toMatchObject({readingKm:parity.personalDistance.nextShiftStartOdometerKm,previousConfirmedKm:parity.personalDistance.previousShiftEndOdometerKm,personalKm:parity.personalDistance.personalKm});
  const invalid=createDriverCommandV2(snapshot,"shift_start","pwa","odo-invalid-lower",new Date(base+2500).toISOString(),
   {schemaVersion:1,readingKm:parity.personalDistance.nextShiftStartOdometerKm-1,previousConfirmedKm:parity.personalDistance.nextShiftStartOdometerKm,personalKm:0});
  await expect(repository.queueIntent({command:invalid,status:"pending_location",createdAt:fixAt,updatedAt:fixAt}))
   .rejects.toThrow("shift_start_odometer_invalid");
  await send("shift_end","odo-shift-2-end",3000,parity.personalDistance.nextShiftStartOdometerKm+parity.personalDistance.secondShiftBusinessKm);
  const daily=await recordsRepository.get<{entries:Array<{businessKm:number;personalKm?:number}>;totalBusinessKm:number}> (
   "work:daily-business-km:"+encodeURIComponent("feature:vehicle:MH01AB1234")+":"+operationalDateAt(new Date(base).toISOString()),
  );
  expect(daily?.data.entries).toHaveLength(2);
  expect(daily?.data.entries.map(entry=>entry.businessKm)).toEqual([parity.personalDistance.currentShiftBusinessKm,parity.personalDistance.secondShiftBusinessKm]);
  expect(daily?.data.entries.map(entry=>entry.personalKm)).toEqual([0,parity.personalDistance.personalKm]);
  expect(daily?.data.totalBusinessKm).toBe(parity.personalDistance.expectedTotalBusinessKm);
 });
 it("does not advance a shift or write an event when Work Driver selection is missing",async()=>{
  await browserDatabase.records.bulkPut(records);
  const repository=new DexieDriverWorkflowRepository();
  const at=new Date(base).toISOString();
  const service=new DriverWorkflowService(repository,{capture:async()=>gpsAt(at)});
  const command=createDriverCommandV2(await repository.getSnapshot(),"shift_start","pwa","missing-selection",at,{schemaVersion:1,readingKm:45000});
  const result=await service.dispatch(command);
  expect(result.status).toBe("needs_attention");
  expect(result.snapshot).toMatchObject({state:"idle",revision:0});
  expect(await repository.listEvents()).toHaveLength(0);
  expect(await repository.getIntent("missing-selection")).toMatchObject({status:"needs_attention"});
  expect(await browserDatabase.driverOutbox.count()).toBe(0);
 });

 it("keeps v1 trip-start history readable without reinterpreting it as v2",()=>{
  const command={schemaVersion:1 as const,commandId:"legacy-start",eventId:"legacy-start",eventType:"trip_start" as const,
   originSurface:"pwa" as const,transitionAt:"2026-11-08T10:00:00.000Z",expectedPriorState:"shift_active" as const,expectedRevision:1,idempotencyKey:"legacy-start"};
  const event={eventId:"legacy-start",command,gps:gpsAt(command.transitionAt),committedAt:command.transitionAt,revision:2};
  expect(buildTripHistory([event])).toMatchObject([{id:"legacy-start",status:"active",startedAt:command.transitionAt}]);
 });
 it("rotates a v2 shift once at the 04:00 boundary and preserves the selected Driver and Vehicle",async()=>{
  await browserDatabase.records.bulkPut(records);
  const repository=new DexieDriverWorkflowRepository();
  const recordsRepository=new DexieRecordRepository();
  await new WorkDriverSelectionService(recordsRepository,repository).selectDriver("driver-v2");
  let fixAt=new Date(base).toISOString();
  const service=new DriverWorkflowService(repository,{capture:async()=>gpsAt(fixAt)});
  const startAt=new Date(base-24*60*60*1000).toISOString();
  const start=await repository.getSnapshot();
  const startCommand=createDriverCommandV2(start,"shift_start","pwa","boundary-shift-start",fixAt,{schemaVersion:1,readingKm:45000});
  await service.dispatch(startCommand);
  const started=await repository.getSnapshot();
  await browserDatabase.driverState.put({id:"driver-state",value:{...started,shiftStartedAt:startAt}});
  const active=await repository.getSnapshot();
  const boundaryAt=nextOperationalBoundaryAt(active.shiftStartedAt!);
  expect(isOperationalBoundaryPending(active.shiftStartedAt,Date.parse(boundaryAt))).toBe(true);
  expect(isOperationalBoundaryPending(active.shiftStartedAt,Date.parse(boundaryAt)-1)).toBe(false);
  fixAt=new Date(base).toISOString();
  const command=createDriverCommandV2(active,"shift_rotate","pwa","boundary-rotate",fixAt,
   {schemaVersion:1,readingKm:45200,businessKm:200},
   {schemaVersion:1,outgoingShiftId:active.shiftId!,outgoingShiftStartedAt:active.shiftStartedAt!,outgoingStartOdometerKm:active.shiftStartOdometerKm!,boundaryAt});
  const result=await service.dispatch(command);
  expect(result.status).toBe("recorded");
  expect(result.snapshot).toMatchObject({state:"shift_active",revision:2,shiftId:"boundary-rotate",shiftStartedAt:boundaryAt,shiftStartOdometerKm:45200,lastConfirmedOdometerKm:45200,shiftContext:active.shiftContext});
  const selected=await recordsRepository.get<{schemaVersion:1;driverId:string;lockedShiftId?:string}>("work:selected-driver");
  expect(selected?.data).toMatchObject({driverId:"driver-v2",lockedShiftId:"boundary-rotate"});
  const daily=await recordsRepository.get<{entries:Array<Record<string,unknown>>;totalBusinessKm:number}>(
   "work:daily-business-km:"+encodeURIComponent("feature:vehicle:MH01AB1234")+":"+operationalDateAt(active.shiftStartedAt!),
  );
  expect(daily?.data.totalBusinessKm).toBe(200);
  expect(daily?.data.entries).toMatchObject([{shiftId:"boundary-shift-start",shiftEndEventId:"boundary-rotate",shiftEndedAt:boundaryAt,businessKm:200,allocationStatus:"allocated"}]);
  expect(await repository.getGpsEvidence("boundary-rotate")).toBeUndefined();
  const rotatedEvent=(await repository.listEvents()).find(event=>event.eventId==="boundary-rotate");
  expect(rotatedEvent?.evidenceStatus).toBeUndefined();
  expect(await repository.listEvents()).toHaveLength(2);
  expect((await recordsRepository.get<{entries:Array<Record<string,unknown>>;totalBusinessKm:number}>(
   "work:daily-business-km:"+encodeURIComponent("feature:vehicle:MH01AB1234")+":"+operationalDateAt(active.shiftStartedAt!),
  ))?.data.entries).toHaveLength(1);
 });

});
