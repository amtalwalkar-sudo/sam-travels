import "fake-indexeddb/auto";
import {beforeEach,describe,expect,it} from "vitest";
import {browserDatabase} from "../packages/storage-browser/src/database";
import {DexieDriverWorkflowRepository} from "../packages/storage-browser/src/driver-workflow";
import {DexieRecordRepository} from "../packages/storage-browser/src";
import {WorkDriverSelectionService} from "../packages/application/src/work-driver-selection-service";
import {createDriverCommandV2,DriverWorkflowService} from "../packages/features/work";
import {isOperationalBoundaryPending,nextOperationalBoundaryAt} from "../packages/domain/src/driver-workflow";
import {operationalDateAt} from "../packages/domain/src/work-driver-context";
import type {GpsFix} from "../packages/core/src/types";

const base=Date.now()-20_000;
const timestamp=new Date(base-26*60*60_000).toISOString();
const records=[
 {id:"feature:driver-records:driver:driver-v2",schemaVersion:1,createdAt:timestamp,updatedAt:timestamp,source:"web" as const,revision:1,data:{schemaVersion:1,driverId:"driver-v2",name:"Driver V2",lifecycleState:"active"}},
 {id:"feature:driver-records:assignment:driver-v2",schemaVersion:1,createdAt:timestamp,updatedAt:timestamp,source:"web" as const,revision:1,data:{schemaVersion:1,driverId:"driver-v2",assignments:[{assignmentId:"assignment-v2",vehicleId:"feature:vehicle:MH01AB1234",assignedAt:timestamp}]}},
 {id:"feature:vehicle:MH01AB1234",schemaVersion:1,createdAt:timestamp,updatedAt:timestamp,source:"web" as const,revision:1,data:{schemaVersion:1,registrationNumber:"MH01AB1234",make:"Make",model:"Model",vehicleType:"Sedan",fuelType:"Petrol",yearOfManufacture:2024,ownership:"Owned",lifecycleState:"active"}},
];
const gpsAt=(fixAt:string):GpsFix=>({latitude:19.076,longitude:72.8777,horizontalAccuracyM:8,fixAt,provider:"browser-geolocation"});

describe("04:00 Work shift rotation",()=>{
 beforeEach(async()=>{await browserDatabase.delete();await browserDatabase.open();});
 it("rotates once at the exact boundary, preserves operating context and does not request GPS",async()=>{
  await browserDatabase.records.bulkPut(records);
  const repository=new DexieDriverWorkflowRepository();
  const recordsRepository=new DexieRecordRepository();
  await new WorkDriverSelectionService(recordsRepository,repository).selectDriver("driver-v2");
  const fixAt=new Date(base).toISOString();
  const service=new DriverWorkflowService(repository,{capture:async()=>gpsAt(fixAt)});
  const startAt=new Date(base-24*60*60*1000).toISOString();
  const start=await repository.getSnapshot();
  await service.dispatch(createDriverCommandV2(start,"shift_start","pwa","boundary-shift-start",fixAt,{schemaVersion:1,readingKm:45000}));
  const started=await repository.getSnapshot();
  await browserDatabase.driverState.put({id:"driver-state",value:{...started,shiftStartedAt:startAt}});
  const active=await repository.getSnapshot();
  const boundaryAt=nextOperationalBoundaryAt(active.shiftStartedAt!);
  expect(isOperationalBoundaryPending(active.shiftStartedAt,Date.parse(boundaryAt))).toBe(true);
  expect(isOperationalBoundaryPending(active.shiftStartedAt,Date.parse(boundaryAt)-1)).toBe(false);
  const command=createDriverCommandV2(active,"shift_rotate","pwa","boundary-rotate",fixAt,
   {schemaVersion:1,readingKm:45200,businessKm:200},
   {schemaVersion:1,outgoingShiftId:active.shiftId!,outgoingShiftStartedAt:active.shiftStartedAt!,outgoingStartOdometerKm:active.shiftStartOdometerKm!,boundaryAt});
  const result=await service.dispatch(command);
  expect(result.status).toBe("recorded");
  expect(result.snapshot).toMatchObject({state:"shift_active",revision:2,shiftId:"boundary-rotate",shiftStartedAt:boundaryAt,shiftStartOdometerKm:45200,lastConfirmedOdometerKm:45200,shiftContext:active.shiftContext});
  const selected=await recordsRepository.get<{schemaVersion:1;driverId:string;lockedShiftId?:string}>("work:selected-driver");
  expect(selected?.data).toMatchObject({driverId:"driver-v2",lockedShiftId:"boundary-rotate"});
  const dailyId="work:daily-business-km:"+encodeURIComponent("feature:vehicle:MH01AB1234")+":"+operationalDateAt(active.shiftStartedAt!);
  const daily=await recordsRepository.get<{entries:Array<Record<string,unknown>>;totalBusinessKm:number}>(dailyId);
  expect(daily?.data.totalBusinessKm).toBe(200);
  expect(daily?.data.entries).toMatchObject([{shiftId:"boundary-shift-start",shiftEndEventId:"boundary-rotate",shiftEndedAt:boundaryAt,businessKm:200,allocationStatus:"allocated"}]);
  expect(await repository.getGpsEvidence("boundary-rotate")).toBeUndefined();
  const rotatedEvent=(await repository.listEvents()).find(event=>event.eventId==="boundary-rotate");
  expect(rotatedEvent?.evidenceStatus).toBeUndefined();
  expect(await repository.listEvents()).toHaveLength(2);
 });
});
