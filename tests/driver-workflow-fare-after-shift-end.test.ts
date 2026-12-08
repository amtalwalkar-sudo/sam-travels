import "fake-indexeddb/auto";
import {beforeEach,describe,expect,it} from "vitest";
import {browserDatabase} from "../packages/storage-browser/src/database";
import {DexieDriverWorkflowRepository} from "../packages/storage-browser/src/driver-workflow";
import {DexieRecordRepository} from "../packages/storage-browser/src";
import {WorkDriverSelectionService} from "../packages/application/src/work-driver-selection-service";
import {DriverWorkflowService,createDriverCommandV2} from "../packages/features/work";
import {submitCompletedTripFinancials} from "../packages/application/src/trip-financial-service";
import type {GpsFix} from "../packages/core/src/types";

const base=Date.now()-20_000;
const timestamp=new Date(base-26*60*60_000).toISOString();
const records=[
 {id:"feature:driver-records:driver:driver-v2",schemaVersion:1,createdAt:timestamp,updatedAt:timestamp,source:"web" as const,revision:1,data:{schemaVersion:1,driverId:"driver-v2",name:"Driver V2",lifecycleState:"active"}},
 {id:"feature:driver-records:assignment:driver-v2",schemaVersion:1,createdAt:timestamp,updatedAt:timestamp,source:"web" as const,revision:1,data:{schemaVersion:1,driverId:"driver-v2",assignments:[{assignmentId:"assignment-v2",vehicleId:"feature:vehicle:MH01AB1234",assignedAt:timestamp}]}},
 {id:"feature:vehicle:MH01AB1234",schemaVersion:1,createdAt:timestamp,updatedAt:timestamp,source:"web" as const,revision:1,data:{schemaVersion:1,registrationNumber:"MH01AB1234",make:"Make",model:"Model",vehicleType:"Sedan",fuelType:"Petrol",yearOfManufacture:2024,ownership:"Owned",lifecycleState:"active"}},
];
const gpsAt=(fixAt:string):GpsFix=>({latitude:19.076,longitude:72.8777,horizontalAccuracyM:8,fixAt,provider:"browser-geolocation"});

describe("Fare continuation after manual End Shift",()=>{
 beforeEach(async()=>{await browserDatabase.delete();await browserDatabase.open();});
 it("keeps Work offline when Fare is submitted after the driver has ended the shift",async()=>{
  await browserDatabase.records.bulkPut(records);
  const repository=new DexieDriverWorkflowRepository();
  const recordsRepository=new DexieRecordRepository();
  await new WorkDriverSelectionService(recordsRepository,repository).selectDriver("driver-v2");
  const service=new DriverWorkflowService(repository,{capture:async transitionAt=>gpsAt(transitionAt)});
  const send=async(type:"shift_start"|"trip_create"|"start_ride"|"end_ride"|"shift_end",id:string,offset:number,odometer?:{schemaVersion:1;readingKm:number;businessKm?:number})=>{
   const snapshot=await repository.getSnapshot();
   return service.dispatch(createDriverCommandV2(snapshot,type,"pwa",id,new Date(base+offset).toISOString(),odometer));
  };
  await send("shift_start","fare-after-shift-start",0,{schemaVersion:1,readingKm:45000});
  await send("trip_create","fare-after-shift-trip",1_000);
  await send("start_ride","fare-after-shift-ride-start",2_000);
  await send("end_ride","fare-after-shift-ride-end",3_000);
  const pendingFare=await recordsRepository.get<{data:{status:string;kind:string}}>("work:trip-financial-obligation:fare-after-shift-trip");
  expect(pendingFare?.data).toMatchObject({kind:"completed_ride_financials",status:"pending"});
  await send("shift_end","fare-after-shift-end",4_000,{schemaVersion:1,readingKm:45200,businessKm:200});
  const ended=await repository.getSnapshot();
  expect(ended).toMatchObject({state:"idle",revision:5,lastEventId:"fare-after-shift-end"});
  const eventsBeforeFare=await repository.listEvents();
  expect(eventsBeforeFare.map(event=>event.eventId)).toEqual([
   "fare-after-shift-start","fare-after-shift-trip","fare-after-shift-ride-start","fare-after-shift-ride-end","fare-after-shift-end",
  ]);
  await submitCompletedTripFinancials(recordsRepository,"web","fare-after-shift-trip",{farePaise:0},"fare-after-shift-submit");
  const afterFare=await repository.getSnapshot();
  expect(afterFare).toMatchObject({state:"idle",revision:5,lastEventId:"fare-after-shift-end"});
  expect((await repository.listEvents()).map(event=>event.eventId)).toEqual(eventsBeforeFare.map(event=>event.eventId));
  const submitted=await recordsRepository.get<{data:{status:string;farePaise:number}}>("work:trip-financial-obligation:fare-after-shift-trip");
  expect(submitted?.data).toMatchObject({status:"submitted",farePaise:0});
 });
});
