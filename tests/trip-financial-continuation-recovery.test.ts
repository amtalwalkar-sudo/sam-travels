import "fake-indexeddb/auto";
import {beforeEach,describe,expect,it,vi} from "vitest";
import {browserDatabase} from "../packages/storage-browser/src/database";
import {DexieDriverWorkflowRepository} from "../packages/storage-browser/src/driver-workflow";
import {DexieRecordRepository} from "../packages/storage-browser/src";
import {DriverWorkflowService} from "../packages/application/src/driver-workflow-service";
import {TripFinancialContinuationRecoveryV1} from "../packages/application/src/trip-financial-continuation-recovery";
import {createTripFinancialContinuationV1,tripFinancialContinuationId} from "../packages/domain/src/trip-financial-continuation";
import {createDriverCommandV2} from "../packages/application/src/driver-workflow-service";
import type {RecordEnvelope,GpsFix} from "../packages/core/src/types";
import type {TripFinancialContinuationV1} from "../packages/domain/src/trip-financial-continuation";

const at="2026-12-02T03:00:00.000Z";
const tripId="trip-continuation-1";
const sourceId="work:trip-financial-obligation:"+tripId;
const continuationId=tripFinancialContinuationId(tripId);
const shiftContext={schemaVersion:1 as const,driverId:"driver-1",assignmentId:"assignment-1",vehicleId:"feature:vehicle:MH01AB1234"};
const gps=(fixAt:string):GpsFix=>({latitude:19.076,longitude:72.8777,horizontalAccuracyM:5,fixAt,provider:"browser-geolocation"});

async function seed(state:"shift_active"|"going_to_pickup"="shift_active",status:"pending"|"attempting"="pending",attemptId?:string,attemptAt?:string,sourceKind:"completed_ride_financials"|"cancellation_fee"="completed_ride_financials"){
  await browserDatabase.driverState.put({id:"driver-state",value:{
    schemaVersion:1,revision:5,state,shiftId:"shift-1",shiftStartedAt:at,shiftContext,
    ...(state==="going_to_pickup"?{activeTripId:"already-created-trip"}:{}),
  }});
  const records=new DexieRecordRepository();
  const sourceEventId=sourceKind==="cancellation_fee"?"cancel-ride-1":"end-ride-1";
  const source:RecordEnvelope<unknown>={id:sourceId,schemaVersion:1,createdAt:at,updatedAt:at,source:"web",revision:2,
    data:{schemaVersion:1,tripId,kind:sourceKind,status:"submitted",
      ...(sourceKind==="cancellation_fee"?{cancellationEventId:sourceEventId}:{endRideEventId:sourceEventId}),createdAt:at,tripContext:{
      schemaVersion:1,shiftId:"shift-1",driverId:"driver-1",assignmentId:"assignment-1",vehicleId:"feature:vehicle:MH01AB1234",operationalDate:"2026-12-02",
    }}};
  const data=createTripFinancialContinuationV1({tripId,sourceKind,sourceEventId,now:at});
  const continuation:TripFinancialContinuationV1={...data,status,updatedAt:at,
    ...(attemptId?{attemptEventId:attemptId,attemptTransitionAt:attemptAt??at}:{})};
  const row:RecordEnvelope<TripFinancialContinuationV1>={id:continuationId,schemaVersion:1,createdAt:at,updatedAt:at,source:"web",revision:1,data:continuation};
  await records.put(source);await records.put(row);
  return records;
}

function createHarness(records:DexieRecordRepository,location:(transitionAt:string)=>Promise<GpsFix>,ids=["next-trip-1"]){
  const repository=new DexieDriverWorkflowRepository();
  const workflow=new DriverWorkflowService(repository,{capture:location});
  let index=0;
  const recovery=new TripFinancialContinuationRecoveryV1(records,workflow,"pwa",()=>new Date().toISOString(),()=>ids[index++]??"next-trip-extra");
  return {repository,workflow,recovery};
}

describe("trip-financial continuation recovery",()=>{
  beforeEach(async()=>{await browserDatabase.delete();await browserDatabase.open();});

  it("commits one real trip_create and acknowledges it with the same Dexie transaction",async()=>{
    const records=await seed();
    const {repository,recovery}=createHarness(records,async transitionAt=>gps(transitionAt));
    await Promise.all([recovery.recover(),recovery.recover()]);
    await vi.waitFor(async()=>expect((await repository.getSnapshot()).state).toBe("going_to_pickup"));
    const events=await repository.listEvents();
    expect(events).toHaveLength(1);
    expect(events[0].command).toMatchObject({eventType:"trip_create",workflowVersion:2,tripContext:{shiftId:"shift-1",driverId:"driver-1"}});
    expect((await records.get<TripFinancialContinuationV1>(continuationId))?.data).toMatchObject({
      status:"completed",attemptEventId:"next-trip-1",completedEventId:"next-trip-1",
    });
  });

  it("does not mark a continuation attempting when its Work intent cannot be accepted",async()=>{
    const records=await seed();
    const repository=new DexieDriverWorkflowRepository();
    const snapshot=await repository.getSnapshot();
    const stale={...createDriverCommandV2(snapshot,"trip_create","pwa","stale-queue-attempt",at),expectedRevision:99};
    await expect(repository.queueIntent({command:stale,status:"pending_location",createdAt:at,updatedAt:at},continuationId))
      .rejects.toThrow("stale_revision");
    expect((await records.get<TripFinancialContinuationV1>(continuationId))?.data.status).toBe("pending");
    expect(await repository.listPending()).toHaveLength(0);
  });

  it("uses the same continuation contract after a Cancellation Fee submission",async()=>{
    const records=await seed("shift_active","pending",undefined,undefined,"cancellation_fee");
    const {repository,recovery}=createHarness(records,async transitionAt=>gps(transitionAt),["after-cancel-trip"]);
    await recovery.recover();
    await vi.waitFor(async()=>expect((await repository.getSnapshot()).state).toBe("going_to_pickup"));
    expect((await repository.listEvents()).map(event=>event.eventId)).toEqual(["after-cancel-trip"]);
    expect((await records.get<TripFinancialContinuationV1>(continuationId))?.data).toMatchObject({
      sourceKind:"cancellation_fee",sourceEventId:"cancel-ride-1",status:"completed",
    });
  });

  it("acknowledges an already-committed trip_create after interruption before continuation acknowledgement",async()=>{
    const eventId="committed-before-ack";
    const records=await seed("shift_active","attempting",eventId,at);
    const repository=new DexieDriverWorkflowRepository();
    const workflow=new DriverWorkflowService(repository,{capture:async transitionAt=>gps(transitionAt)});
    const snapshot=await repository.getSnapshot();
    const command={...createDriverCommandV2(snapshot,"trip_create","pwa",eventId,at),tripContext:{
      schemaVersion:1 as const,shiftId:"shift-1",driverId:"driver-1",assignmentId:"assignment-1",
      vehicleId:"feature:vehicle:MH01AB1234",operationalDate:"2026-12-02",
    }};
    await browserDatabase.driverEvents.put({eventId,command,gps:gps(at),committedAt:at,revision:6});
    await browserDatabase.driverState.put({id:"driver-state",value:{
      ...snapshot,revision:6,state:"going_to_pickup",activeTripId:eventId,tripContext:command.tripContext,
    }});
    const recovery=new TripFinancialContinuationRecoveryV1(records,workflow,"pwa",()=>at,()=>"must-not-create-duplicate");
    await recovery.recover();
    expect((await records.get<TripFinancialContinuationV1>(continuationId))?.data).toMatchObject({
      status:"completed",attemptEventId:eventId,completedEventId:eventId,
    });
    expect((await repository.listEvents()).map(event=>event.eventId)).toEqual([eventId]);
    expect((await repository.getSnapshot()).state).toBe("going_to_pickup");
  });

  it("recovers a crash after the continuation attempt was persisted but before Work queued it",async()=>{
    const records=await seed("shift_active","attempting","lost-attempt","2026-12-02T02:59:00.000Z");
    const {repository,recovery}=createHarness(records,async transitionAt=>gps(transitionAt),["recovered-trip"]);
    await recovery.recover();
    await vi.waitFor(async()=>expect((await repository.getSnapshot()).state).toBe("going_to_pickup"));
    expect((await repository.listEvents()).map(event=>event.eventId)).toEqual(["recovered-trip"]);
    expect((await records.get<TripFinancialContinuationV1>(continuationId))?.data.completedEventId).toBe("recovered-trip");
  });

  it("reissues an expired attempt with a fresh event timestamp and never reuses stale GPS",async()=>{
    const stale="2026-12-02T02:00:00.000Z";
    const records=await seed("shift_active","attempting","expired-attempt",stale);
    const repository=new DexieDriverWorkflowRepository();
    const workflow=new DriverWorkflowService(repository,{capture:async transitionAt=>gps(transitionAt)});
    const snapshot=await repository.getSnapshot();
    const command=createDriverCommandV2(snapshot,"trip_create","pwa","expired-attempt",stale);
    await repository.queueIntent({command,status:"pending_location",createdAt:stale,updatedAt:stale});
    const recovery=new TripFinancialContinuationRecoveryV1(records,workflow,"pwa",()=>new Date().toISOString(),()=>"fresh-attempt");
    await recovery.recover();
    await vi.waitFor(async()=>expect((await repository.getSnapshot()).state).toBe("going_to_pickup"));
    const event=(await repository.listEvents())[0];
    expect(event.eventId).toBe("fresh-attempt");
    expect(Date.parse(event.command.transitionAt)).toBeGreaterThan(Date.parse(stale));
    expect((await records.get<TripFinancialContinuationV1>(continuationId))?.data.completedEventId).toBe("fresh-attempt");
  });

  it("retains the continuation and Work state when location permission or GPS is unavailable",async()=>{
    const records=await seed();
    const {repository,recovery}=createHarness(records,async()=>{throw new Error("permission_denied");});
    await recovery.recover();
    await vi.waitFor(async()=>expect((await repository.listPending()).length).toBe(1));
    expect((await repository.getSnapshot()).state).toBe("shift_active");
    expect((await records.get<TripFinancialContinuationV1>(continuationId))?.data.status).toBe("attempting");
    expect(await repository.listEvents()).toHaveLength(0);
  });

  it("waits while another trip is already active instead of fabricating a second trip",async()=>{
    const records=await seed("going_to_pickup");
    const {repository,recovery}=createHarness(records,async transitionAt=>gps(transitionAt));
    await recovery.recover();
    expect((await repository.getSnapshot()).state).toBe("going_to_pickup");
    expect(await repository.listEvents()).toHaveLength(0);
    expect((await records.get<TripFinancialContinuationV1>(continuationId))?.data.status).toBe("pending");
  });
});
