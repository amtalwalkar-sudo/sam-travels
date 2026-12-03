import "fake-indexeddb/auto";
import {beforeEach,describe,expect,it} from "vitest";
import {browserDatabase} from "../packages/storage-browser/src/database";
import {DexieDriverWorkflowRepository} from "../packages/storage-browser/src/driver-workflow";
import {DexieRecordRepository} from "../packages/storage-browser/src";
import {DriverWorkflowService,createDriverCommandV2} from "../packages/application/src/driver-workflow-service";
import {TripFinancialContinuationRecoveryV1} from "../packages/application/src/trip-financial-continuation-recovery";
import {createTripFinancialContinuationV1,tripFinancialContinuationId} from "../packages/domain/src/trip-financial-continuation";
import type {RecordEnvelope,GpsFix} from "../packages/core/src/types";
import type {TripFinancialContinuationV1} from "../packages/domain/src/trip-financial-continuation";

const at="2026-12-02T03:00:00.000Z";
const tripId="trip-continuation-1";
const sourceId="work:trip-financial-obligation:"+tripId;
const continuationId=tripFinancialContinuationId(tripId);
const shiftContext={schemaVersion:1 as const,driverId:"driver-1",assignmentId:"assignment-1",vehicleId:"feature:vehicle:MH01AB1234"};
const gps=(fixAt:string):GpsFix=>({latitude:19.076,longitude:72.8777,horizontalAccuracyM:5,fixAt,provider:"browser-geolocation"});

async function seed(status:"pending"|"attempting"="pending",attemptId?:string,sourceKind:"completed_ride_financials"|"cancellation_fee"="completed_ride_financials"){
  await browserDatabase.driverState.put({id:"driver-state",value:{schemaVersion:1,revision:5,state:"shift_active",shiftId:"shift-1",shiftStartedAt:at,shiftContext}});
  const records=new DexieRecordRepository();
  const sourceEventId=sourceKind==="cancellation_fee"?"cancel-ride-1":"end-ride-1";
  const source:RecordEnvelope<unknown>={id:sourceId,schemaVersion:1,createdAt:at,updatedAt:at,source:"web",revision:2,
    data:{schemaVersion:1,tripId,kind:sourceKind,status:"submitted",
      ...(sourceKind==="cancellation_fee"?{cancellationEventId:sourceEventId}:{endRideEventId:sourceEventId}),createdAt:at,tripContext:{
      schemaVersion:1,shiftId:"shift-1",driverId:"driver-1",assignmentId:"assignment-1",vehicleId:"feature:vehicle:MH01AB1234",operationalDate:"2026-12-02",
    }}};
  const data=createTripFinancialContinuationV1({tripId,sourceKind,sourceEventId,now:at});
  const continuation:TripFinancialContinuationV1={...data,status,updatedAt:at,
    ...(attemptId?{attemptEventId:attemptId,attemptTransitionAt:at}:{})};
  const row:RecordEnvelope<TripFinancialContinuationV1>={id:continuationId,schemaVersion:1,createdAt:at,updatedAt:at,source:"web",revision:1,data:continuation};
  await records.put(source);await records.put(row);
  return records;
}

describe("trip-financial continuation recovery",()=>{
  beforeEach(async()=>{await browserDatabase.delete();await browserDatabase.open();});

  it.each(["completed_ride_financials","cancellation_fee"] as const)(
    "does not create a next trip automatically after %s submission",
    async sourceKind=>{
      const records=await seed("pending",undefined,sourceKind);
      const repository=new DexieDriverWorkflowRepository();
      const workflow=new DriverWorkflowService(repository,{capture:async transitionAt=>gps(transitionAt)});
      const recovery=new TripFinancialContinuationRecoveryV1(records,workflow);
      await Promise.all([recovery.recover(),recovery.recover()]);
      expect((await repository.getSnapshot()).state).toBe("shift_active");
      expect(await repository.listEvents()).toHaveLength(0);
      expect(await repository.listPending()).toHaveLength(0);
      expect((await records.get<TripFinancialContinuationV1>(continuationId))?.data.status).toBe("pending");
    },
  );

  it("acknowledges an already-committed legacy trip_create without creating another",async()=>{
    const eventId="committed-before-ack";
    const records=await seed("attempting",eventId);
    const repository=new DexieDriverWorkflowRepository();
    const workflow=new DriverWorkflowService(repository,{capture:async transitionAt=>gps(transitionAt)});
    const snapshot=await repository.getSnapshot();
    const command={...createDriverCommandV2(snapshot,"trip_create","pwa",eventId,at),tripContext:{
      schemaVersion:1 as const,shiftId:"shift-1",driverId:"driver-1",assignmentId:"assignment-1",
      vehicleId:"feature:vehicle:MH01AB1234",operationalDate:"2026-12-02",
    }};
    await browserDatabase.driverEvents.put({eventId,command,gps:gps(at),committedAt:at,revision:6});
    await browserDatabase.driverState.put({id:"driver-state",value:{...snapshot,revision:6,state:"going_to_pickup",activeTripId:eventId,tripContext:command.tripContext}});
    await new TripFinancialContinuationRecoveryV1(records,workflow).recover();
    expect((await records.get<TripFinancialContinuationV1>(continuationId))?.data).toMatchObject({status:"completed",attemptEventId:eventId,completedEventId:eventId});
    expect((await repository.listEvents()).map(event=>event.eventId)).toEqual([eventId]);
    expect((await repository.getSnapshot()).state).toBe("going_to_pickup");
  });

  it("does not resume an uncommitted legacy continuation attempt",async()=>{
    const records=await seed("attempting","uncommitted-old-attempt");
    const repository=new DexieDriverWorkflowRepository();
    const workflow=new DriverWorkflowService(repository,{capture:async transitionAt=>gps(transitionAt)});
    await new TripFinancialContinuationRecoveryV1(records,workflow).recover();
    expect((await repository.getSnapshot()).state).toBe("shift_active");
    expect(await repository.listEvents()).toHaveLength(0);
    expect(await repository.listPending()).toHaveLength(0);
    expect((await records.get<TripFinancialContinuationV1>(continuationId))?.data.status).toBe("attempting");
  });
});
