import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { browserDatabase } from "../packages/storage-browser/src/database";
import { DexieDriverWorkflowRepository } from "../packages/storage-browser/src/driver-workflow";
import { DexieDriverWorkflowEvidenceStore } from "../packages/storage-browser/src/driver-workflow-evidence";
import { createDriverCommand, DriverWorkflowService } from "../packages/features/work";
import type { GpsFix } from "../packages/core/src/types";
import { verifyLocationEvidence, type LocationEvidenceRecordV1 } from "../packages/domain/src/location-evidence";

const gps: GpsFix = {
  latitude: 19.076, longitude: 72.8777, horizontalAccuracyM: 8,
  fixAt: "2026-11-03T10:00:00.000Z", provider: "browser-geolocation",
};
describe("driver workflow independent GPS evidence", () => {
  beforeEach(async () => { await browserDatabase.delete(); await browserDatabase.open(); });

 it("persists and enforces twelve Browser Driver GPS acquisition attempts across reopen",async()=>{
  const store=new DexieDriverWorkflowEvidenceStore();
  const eventId="browser-attempt-budget";
  const transitionAt=new Date().toISOString();
  await browserDatabase.records.put({
   id:"location-evidence:driver_event:"+eventId,schemaVersion:1,createdAt:transitionAt,updatedAt:transitionAt,
   source:"integration",revision:1,
   data:{schemaVersion:1,subjectType:"driver_event",subjectId:eventId,transitionAt,status:"pending",
    policyVersion:"gps-event-fix-v2",attemptCount:0,createdAt:transitionAt,updatedAt:transitionAt},
  });
  for(let attempt=1;attempt<=12;attempt++){
   expect(await store.claimAttempt(eventId,transitionAt)).toBe(attempt);
  }
  await expect(store.claimAttempt(eventId,transitionAt)).rejects.toThrow("gps_acquisition_attempt_limit_reached");
  const persisted=await browserDatabase.records.get("location-evidence:driver_event:"+eventId);
  expect(persisted?.data).toMatchObject({attemptCount:12,status:"pending"});
  await browserDatabase.close();
  await browserDatabase.open();
  await expect(store.claimAttempt(eventId,transitionAt)).rejects.toThrow("gps_acquisition_attempt_limit_reached");
  const reopened=await browserDatabase.records.get("location-evidence:driver_event:"+eventId);
  expect(reopened?.data).toMatchObject({attemptCount:12});
  const reopenedData=reopened!.data as Record<string,unknown>;
  await browserDatabase.records.put({...reopened!,data:{...reopenedData,status:"failed"}});
  await expect(store.reactivate(eventId,new Date(Date.parse(transitionAt)+1_000).toISOString()))
   .rejects.toThrow("gps_acquisition_attempt_limit_reached");
 });

 it("allows Driver evidence recovery through 120 seconds and rejects the next millisecond",async()=>{
  const store=new DexieDriverWorkflowEvidenceStore();
  const transitionAt=new Date().toISOString();
  const transitionMs=Date.parse(transitionAt);
  const makeFailed=async(eventId:string)=>{
   await browserDatabase.records.put({
    id:"location-evidence:driver_event:"+eventId,schemaVersion:1,createdAt:transitionAt,updatedAt:transitionAt,
    source:"integration",revision:1,
    data:{schemaVersion:1,subjectType:"driver_event",subjectId:eventId,transitionAt,status:"failed",
      policyVersion:"gps-event-fix-v2",attemptCount:0,createdAt:transitionAt,updatedAt:transitionAt,reason:"permission_denied"},
   });
  };
  await makeFailed("recovery-at-120s");
  const recovered=await store.reactivate("recovery-at-120s",new Date(transitionMs+120_000).toISOString());
  expect(recovered).toMatchObject({status:"pending",attemptCount:0});
  await makeFailed("recovery-after-120s");
  await expect(store.reactivate("recovery-after-120s",new Date(transitionMs+120_001).toISOString()))
   .rejects.toThrow("gps_recovery_window_expired");
 });


 it("preserves the legacy 30-second window for v1 sidecars while v2 uses 120 seconds", async () => {
  const store = new DexieDriverWorkflowEvidenceStore();
  const transitionAt = new Date().toISOString();
  const transitionMs = Date.parse(transitionAt);
  const makeFailed = async (eventId: string, policyVersion: LocationEvidenceRecordV1["policyVersion"]) => {
   await browserDatabase.records.put({
    id:"location-evidence:driver_event:"+eventId,schemaVersion:1,createdAt:transitionAt,updatedAt:transitionAt,
    source:"integration",revision:1,
    data:{schemaVersion:1,subjectType:"driver_event",subjectId:eventId,transitionAt,status:"failed",
      policyVersion,attemptCount:policyVersion==="location-evidence.v1"?3:0,createdAt:transitionAt,updatedAt:transitionAt,reason:"permission_denied"},
   });
  };
  await makeFailed("legacy-v1-at-boundary", "location-evidence.v1");
  await expect(store.reactivate("legacy-v1-at-boundary",new Date(transitionMs+30_000).toISOString())).resolves.toMatchObject({status:"pending"});
  await makeFailed("legacy-v1-after-boundary", "location-evidence.v1");
  await expect(store.reactivate("legacy-v1-after-boundary",new Date(transitionMs+30_001).toISOString()))
   .rejects.toThrow("gps_recovery_window_expired");

  const legacy: LocationEvidenceRecordV1 = {
   schemaVersion:1,subjectType:"driver_event",subjectId:"legacy-verify",transitionAt,status:"pending",
   policyVersion:"location-evidence.v1",attemptCount:3,createdAt:transitionAt,updatedAt:transitionAt,
  };
  const lateFix = {...gps,fixAt:new Date(transitionMs+30_001).toISOString()};
  expect(() => verifyLocationEvidence(legacy,lateFix,new Date(transitionMs+30_001).toISOString()))
   .toThrow("fix_outside_30s_window");
 });

 it("records the driver action immediately while GPS evidence remains pending",async()=>{
  const repo=new DexieDriverWorkflowRepository();
  const transitionAt=new Date().toISOString();
  const command=createDriverCommand(await repo.getSnapshot(),"shift_start","pwa","gps-does-not-block",transitionAt);
  let resolveCapture:(fix:GpsFix)=>void=()=>undefined;
  const capture=new Promise<GpsFix>(resolve=>{resolveCapture=resolve});
  const service=new DriverWorkflowService(repo,{capture:()=>capture});
  const result=await service.dispatch(command);
  expect(result.status).toBe("recorded");
  expect(result.snapshot).toMatchObject({state:"shift_active",revision:1,lastEventId:command.eventId});
  expect(await repo.listPending()).toHaveLength(0);
  expect(await repo.getGpsEvidence(command.eventId)).toMatchObject({status:"pending",subjectType:"driver_event",subjectId:command.eventId});
  expect(await repo.listEvents()).toHaveLength(1);
  const nextCommand=createDriverCommand(result.snapshot,"shift_end","pwa","gps-does-not-block-next",new Date(Date.parse(transitionAt)+1_000).toISOString());
  const nextResult=await service.dispatch(nextCommand);
  expect(nextResult.status).toBe("recorded");
  expect(nextResult.snapshot).toMatchObject({state:"idle",revision:2,lastEventId:nextCommand.eventId});
  expect(await repo.listPending()).toHaveLength(0);
  expect((await repo.listGpsEvidence()).filter(item=>item.status==="pending")).toHaveLength(2);
  resolveCapture({...gps,fixAt:transitionAt});
  await new Promise(resolve=>setTimeout(resolve,0));
  expect(await repo.getGpsEvidence(command.eventId)).toMatchObject({status:"verified"});
  expect(await repo.getGpsEvidence(nextCommand.eventId)).toMatchObject({status:"verified"});
  expect(await repo.listEvents()).toHaveLength(2);
  expect((await browserDatabase.table("driverOutbox").toArray())).toHaveLength(2);
 });
 it("commits a first transition even when the supplied GPS fix is invalid",async()=>{
  const repo=new DexieDriverWorkflowRepository();
  const transitionAt=new Date().toISOString();
  const command=createDriverCommand(await repo.getSnapshot(),"shift_start","pwa","gps-invalid-first-commit",transitionAt);
  await repo.queueIntent({command,status:"pending_location",createdAt:transitionAt,updatedAt:transitionAt});
  const invalidFix={...gps,horizontalAccuracyM:51,fixAt:transitionAt};
  const snapshot=await repo.completeIntent(command.eventId,invalidFix,transitionAt);
  expect(snapshot).toMatchObject({state:"shift_active",revision:1,lastEventId:command.eventId});
  expect(await repo.getIntent(command.eventId)).toMatchObject({status:"recorded"});
  expect(await repo.getGpsEvidence(command.eventId)).toMatchObject({status:"failed",reason:"accuracy_exceeds_50m"});
  const event=(await repo.listEvents())[0];
  expect(event).not.toHaveProperty("gps");
  expect(event.evidenceStatus).toBe("failed");
  expect((await browserDatabase.driverOutbox.toArray())).toHaveLength(1);
 });

 it("recovers pending GPS evidence after restart without duplicating the driver event or outbox",async()=>{
  const firstRepo=new DexieDriverWorkflowRepository();
  const transitionAt=new Date().toISOString();
  const command=createDriverCommand(await firstRepo.getSnapshot(),"shift_start","pwa","evidence-restart",transitionAt);
  let resolveOldCapture:(fix:GpsFix)=>void=()=>undefined;
  const oldCapture=new Promise<GpsFix>(resolve=>{resolveOldCapture=resolve});
  const firstService=new DriverWorkflowService(firstRepo,{capture:()=>oldCapture});
  const committed=await firstService.dispatch(command);
  expect(committed.snapshot.revision).toBe(1);
  await browserDatabase.close();
  await browserDatabase.open();

  const recoveredRepo=new DexieDriverWorkflowRepository();
  const recoveredService=new DriverWorkflowService(recoveredRepo,{capture:async at=>({...gps,fixAt:at})});
  await recoveredService.resumePendingBackground();
  for(let attempt=0;attempt<20&&(await recoveredRepo.getGpsEvidence(command.eventId))?.status!=="verified";attempt++){
   await new Promise(resolve=>setTimeout(resolve,0));
  }
  expect(await recoveredRepo.getGpsEvidence(command.eventId)).toMatchObject({status:"verified"});
  expect(await recoveredRepo.getSnapshot()).toMatchObject({revision:1,state:"shift_active",lastEventId:command.eventId});
  expect(await recoveredRepo.listEvents()).toHaveLength(1);
  expect((await browserDatabase.table("driverOutbox").toArray())).toHaveLength(1);

  resolveOldCapture({...gps,fixAt:transitionAt});
  await new Promise(resolve=>setTimeout(resolve,0));
  expect(await recoveredRepo.listEvents()).toHaveLength(1);
  expect((await browserDatabase.table("driverOutbox").toArray())).toHaveLength(1);
 });
 it("keeps the recorded driver action when background GPS acquisition fails",async()=>{
  const repo=new DexieDriverWorkflowRepository();
  const transitionAt=new Date().toISOString();
  const command=createDriverCommand(await repo.getSnapshot(),"shift_start","pwa","gps-fails-later",transitionAt);
  const service=new DriverWorkflowService(repo,{capture:async()=>{throw new Error("permission_denied")}});
  const result=await service.dispatch(command);
  expect(result.status).toBe("recorded");
  expect(result.snapshot.revision).toBe(1);
  for(let attempt=0;attempt<20&&(await repo.getGpsEvidence(command.eventId))?.status==="pending";attempt++){
   await new Promise(resolve=>setTimeout(resolve,0));
  }
  expect(await repo.getIntent(command.eventId)).toMatchObject({status:"recorded"});
  expect(await repo.getGpsEvidence(command.eventId)).toMatchObject({status:"failed",reason:"permission_denied"});
  expect(await repo.listEvents()).toHaveLength(1);
  expect((await browserDatabase.table("driverOutbox").toArray())).toHaveLength(1);
 });

 it("records the action when a supplied GPS fix is inaccurate and fails only its evidence",async()=>{
  const repo=new DexieDriverWorkflowRepository();
  const transitionAt=new Date().toISOString();
  const command=createDriverCommand(await repo.getSnapshot(),"shift_start","pwa","gps-invalid-does-not-block",transitionAt);
  const service=new DriverWorkflowService(repo,{capture:async at=>({...gps,horizontalAccuracyM:51,fixAt:at})});
  const result=await service.dispatchBackground(command);
  expect(result.status).toBe("recorded");
  for(let attempt=0;attempt<20&&(await repo.getGpsEvidence(command.eventId))?.status==="pending";attempt++){
   await new Promise(resolve=>setTimeout(resolve,0));
  }
  expect(await repo.getSnapshot()).toMatchObject({state:"shift_active",revision:1,lastEventId:command.eventId});
  expect(await repo.getIntent(command.eventId)).toMatchObject({status:"recorded"});
  expect(await repo.getGpsEvidence(command.eventId)).toMatchObject({status:"failed",reason:"accuracy_exceeds_50m"});
  expect(await repo.listEvents()).toHaveLength(1);
  expect((await browserDatabase.driverOutbox.toArray())).toHaveLength(1);
  const recordedEvent=(await repo.listEvents())[0];
  expect(recordedEvent).not.toHaveProperty("gps");
  expect(recordedEvent.evidenceStatus).toBe("pending");
 });

 it("publishes GPS to derived consumers only after the independent evidence sidecar commits",async()=>{
  const repo=new DexieDriverWorkflowRepository();
  const transitionAt=new Date().toISOString();
  const command=createDriverCommand(await repo.getSnapshot(),"shift_start","pwa","gps-sidecar-published",transitionAt);
  let delivered=0;
  const service=new DriverWorkflowService(
   repo,
   {capture:async at=>({...gps,fixAt:at})},
   undefined,
   async(eventId,fix)=>{
    expect(eventId).toBe(command.eventId);
    expect(fix).toMatchObject({latitude:gps.latitude,longitude:gps.longitude});
    expect(await repo.getGpsEvidence(eventId)).toMatchObject({status:"verified",gps:fix});
    delivered+=1;
    throw new Error("derived_queue_temporarily_unavailable");
   },
  );
  const result=await service.dispatchBackground(command);
  expect(result.status).toBe("recorded");
  for(let attempt=0;attempt<20&&delivered===0;attempt++) await new Promise(resolve=>setTimeout(resolve,0));
  expect(delivered).toBe(1);
  expect(await repo.getGpsEvidence(command.eventId)).toMatchObject({status:"verified"});
  expect(await repo.getSnapshot()).toMatchObject({state:"shift_active",revision:1,lastEventId:command.eventId});
  expect(await repo.listEvents()).toHaveLength(1);
  expect((await browserDatabase.driverOutbox.toArray())).toHaveLength(1);
 });

 it("records a driver action before GPS finishes and verifies evidence in the background",async()=>{
  const repo=new DexieDriverWorkflowRepository();
  const transitionAt=new Date().toISOString();
  const command=createDriverCommand(await repo.getSnapshot(),"shift_start","pwa","cmd-background",transitionAt);
  let finishGps:(fix:GpsFix)=>void=()=>{throw new Error("GPS resolver not initialized")};
  const service=new DriverWorkflowService(repo,{capture:()=>new Promise(resolve=>{finishGps=resolve})});
  const statusChanges:number[]=[];
  const unsubscribe=service.subscribeStatus(()=>statusChanges.push(Date.now()));
  const result=await service.dispatchBackground(command);

  expect(result.status).toBe("recorded");
  expect(result.snapshot.revision).toBe(1);
  expect((await repo.getSnapshot()).revision).toBe(1);
  expect((await repo.getIntent(command.eventId))?.status).toBe("recorded");
  expect(await repo.getGpsEvidence(command.eventId)).toMatchObject({status:"pending"});

  finishGps({...gps,fixAt:transitionAt});
  for(let attempt=0;attempt<20&&(await repo.getGpsEvidence(command.eventId))?.status!=="verified";attempt++){
   await new Promise(resolve=>setTimeout(resolve,0));
  }
  expect((await repo.getSnapshot()).revision).toBe(1);
  expect((await repo.getGpsEvidence(command.eventId))?.status).toBe("verified");
  expect(await repo.listEvents()).toHaveLength(1);
  expect((await browserDatabase.driverOutbox.toArray())).toHaveLength(1);
  expect(statusChanges.length).toBeGreaterThan(0);
  unsubscribe();
 });




});
