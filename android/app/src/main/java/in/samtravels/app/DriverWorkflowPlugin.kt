package `in`.samtravels.app

import android.Manifest
import android.content.Intent
import android.net.Uri
import android.provider.Settings
import android.content.Context
import android.location.Location
import android.location.LocationListener
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import com.getcapacitor.*
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.Executors
import java.util.concurrent.RejectedExecutionException

@CapacitorPlugin(name="DriverWorkflow", permissions=[Permission(alias="location", strings=[Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION])])
class DriverWorkflowPlugin:Plugin(){
 private val executor=Executors.newSingleThreadExecutor()
 @Volatile private var destroyed=false
 private val main=Handler(Looper.getMainLooper())
 private fun execute(call:PluginCall, task:()->Unit){
  if(destroyed||executor.isShutdown){runCatching{call.reject("Driver workflow plugin is no longer active","PLUGIN_DESTROYED")};return}
  try{executor.execute(task)}catch(error:RejectedExecutionException){
   runCatching{call.reject("Driver workflow plugin is shutting down","PLUGIN_DESTROYED",error)}
  }
 }
 private fun executeBackground(task:()->Unit){
  if(destroyed||executor.isShutdown)return
  try{executor.execute(task)}catch(error:RejectedExecutionException){
   if(!destroyed)android.util.Log.e("DriverWorkflowPlugin","Background work rejected while plugin is active",error)
  }
 }
 private val db by lazy{DriverOverlayDatabaseFactory.open(context)}
 private val workflow by lazy{DriverWorkflowEngine(db)}
 private val gpsCoordinatorDelegate=lazy{DriverGpsAcquisitionCoordinator(workflow,DriverLocationSourceFactory.create(context),main){timeout->
  (context.getSystemService(Context.POWER_SERVICE) as PowerManager).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK,"SamTravels:PwaEventGps")
 }}
 private val gpsCoordinator by gpsCoordinatorDelegate
 @Volatile private var recordObserver:androidx.room.InvalidationTracker.Observer?=null
 override fun load(){
  super.load()
  executeBackground {
   try{
    ensureStartupRecovery()
    DriverLocationCaptureScheduler.scheduleRecovery(context)
    if(recordObserver==null){
     recordObserver=object:androidx.room.InvalidationTracker.Observer("records"){
      override fun onInvalidated(tables:Set<String>){
       executeBackground {
        try{
         val data=JSObject();data.put("snapshot",state())
         notifyListeners("driverStateChanged",data)
        }catch(error:Exception){
         android.util.Log.e("DriverWorkflowPlugin","Unable to publish durable workflow invalidation",error)
         LocalDiagnostics.record(context,"workflow","publish_state_change","bridge","notification_failed")
        }
       }
      }
     }
     db.invalidationTracker.addObserver(recordObserver!!)
    }
   }catch(error:Exception){
    android.util.Log.e("DriverWorkflowPlugin","Unable to register durable workflow observer",error)
    LocalDiagnostics.record(context,"workflow","register_state_observer","bridge","observer_registration_failed")
   }
  }
 }
 override fun handleOnDestroy(){
  destroyed=true
  // Release active requests before closing the plugin's database and executor.
  // Do not initialize the lazy coordinator when no GPS request was started.
  check(Looper.myLooper()==Looper.getMainLooper()){ "plugin_destroy_must_run_on_main_thread" }
  if(gpsCoordinatorDelegate.isInitialized())runCatching{gpsCoordinator.releaseAll()}
  recordObserver?.let{runCatching{db.invalidationTracker.removeObserver(it)}}
  recordObserver=null
  executor.shutdown()
  runCatching{db.close()}
  super.handleOnDestroy()
 }
 private fun hasLocationPermission()=context.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION)==android.content.pm.PackageManager.PERMISSION_GRANTED||context.checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION)==android.content.pm.PackageManager.PERMISSION_GRANTED
 private fun ensureStartupRecovery(){NativeStartupRecovery.ensure(db)}
 private fun state():JSONObject=workflow.snapshot()
 @PluginMethod fun enableOverlay(call:PluginCall){
  if(!hasLocationPermission()){requestPermissionForAlias("location",call,"overlayLocationPermissionCallback");return}
  startOverlay(call)
 }
 @PermissionCallback private fun overlayLocationPermissionCallback(call:PluginCall){
  if(hasLocationPermission())startOverlay(call)else call.reject("Location permission is required for driver events","PERMISSION_DENIED")
 }
 private fun startOverlay(call:PluginCall){
  if(!Settings.canDrawOverlays(context)){val settings=Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION,Uri.parse("package:"+context.packageName)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);context.startActivity(settings);call.reject("Grant display-over-other-apps permission, then enable the overlay again","OVERLAY_PERMISSION_REQUIRED");return}
  val preferences=context.getSharedPreferences("sam_travels_driver_overlay",Context.MODE_PRIVATE)
  try{
   if(android.os.Build.VERSION.SDK_INT>=26)context.startForegroundService(Intent(context,DriverOverlayService::class.java))else context.startService(Intent(context,DriverOverlayService::class.java))
   preferences.edit().putBoolean("overlay_enabled",true).putBoolean("boot_resume_deferred",false).commit()
   call.resolve()
  }catch(e:Exception){
   preferences.edit().putBoolean("overlay_enabled",false).commit()
   call.reject("Unable to start native driver overlay",e)
  }
 }
 @PluginMethod fun disableOverlay(call:PluginCall){try{context.getSharedPreferences("sam_travels_driver_overlay",Context.MODE_PRIVATE).edit().putBoolean("overlay_enabled",false).putBoolean("boot_resume_deferred",false).commit();context.stopService(Intent(context,DriverOverlayService::class.java));call.resolve()}catch(e:Exception){call.reject("Unable to stop native driver overlay",e)}}
 @PluginMethod fun getSnapshot(call:PluginCall){execute(call) {try{val snapshot=state();if(snapshot.optString("state")=="shift_active"&&context.getSharedPreferences("sam_travels_driver_overlay",Context.MODE_PRIVATE).getBoolean("overlay_activation_pending",false)){reconcileOverlayForCommittedState("shift_start",snapshot)};val out=JSObject();out.put("snapshot",snapshot);call.resolve(out)}catch(e:Exception){call.reject("Driver state read failed",e)}}}
 @PluginMethod fun queueIntent(call:PluginCall){
  val command=call.getObject("command");if(command==null){call.reject("Command required");return}
  val continuationId=call.getString("continuationId")
  execute(call) {try{ensureStartupRecovery();val intent=workflow.queueCommand(command,continuationId=continuationId);val out=JSObject();out.put("intent",intent);call.resolve(out)}
   catch(e:Exception){LocalDiagnostics.record(context,"workflow","queue_intent","workflow","operation_failed");call.reject("Driver intent enqueue failed: "+(e.message?:"unknown failure"),"INTENT_ENQUEUE_FAILED",e)}}
 }
 @PluginMethod fun listPending(call:PluginCall){execute(call) {try{ensureStartupRecovery();val arr=JSONArray();workflow.pendingIntents().forEach{arr.put(it)};val out=JSObject();out.put("intents",arr);call.resolve(out)}catch(e:Exception){call.reject("Pending intent read failed",e)}}}
 @PluginMethod fun captureLocation(call:PluginCall){
  val transitionAt=call.getString("transitionAt")
  if(transitionAt.isNullOrBlank()){call.reject("Original transition timestamp required","INVALID_TRANSITION_TIME");return}
  if(!hasLocationPermission()){requestPermissionForAlias("location",call,"locationPermissionCallback");return}
  requestReliableFix(call,transitionAt)
 }
 @PermissionCallback private fun locationPermissionCallback(call:PluginCall){
  val transitionAt=call.getString("transitionAt")
  if(!hasLocationPermission())call.reject("Location permission denied; intent remains pending","PERMISSION_DENIED")
  else if(transitionAt.isNullOrBlank())call.reject("Original transition timestamp missing","INVALID_TRANSITION_TIME")
  else requestReliableFix(call,transitionAt)
 }
 private fun requestReliableFix(call:PluginCall,transitionAtValue:String){
  val requestId=java.util.UUID.randomUUID().toString()
  // Capacitor may invoke plugin methods away from the Android main looper.
  // The shared coordinator owns Android listener lifecycle and must be entered
  // on main, matching the native overlay adapter's threading contract.
  main.post {
   if(destroyed){
    call.reject("Driver workflow plugin is no longer active","PLUGIN_DESTROYED")
    return@post
   }
   try{
    gpsCoordinator.acquire(requestId,transitionAtValue,{location->
     val out=JSObject()
     out.put("latitude",location.latitude);out.put("longitude",location.longitude)
     out.put("horizontalAccuracyM",location.accuracy.toDouble())
     out.put("fixAt",java.time.Instant.ofEpochMilli(location.time).toString())
     out.put("provider",location.provider?:"android")
     call.resolve(out)
    },{reason->
     if(reason=="gps_recovery_window_expired")
      call.reject("Original GPS evidence window expired; intent remains pending","GPS_WINDOW_EXPIRED")
     else call.reject("Unable to acquire event location","LOCATION_UNAVAILABLE")
    })
   }catch(error:SecurityException){call.reject("Location permission unavailable","PERMISSION_DENIED",error)}
    catch(error:Exception){call.reject("Unable to acquire event location","LOCATION_UNAVAILABLE",error)}
  }
 }
 private fun reconcileOverlayForCommittedState(eventType:String, committed:JSONObject){
  val preferences=context.getSharedPreferences("sam_travels_driver_overlay",Context.MODE_PRIVATE)
  when(eventType){
   "shift_start" -> {
    if(!Settings.canDrawOverlays(context)){
     preferences.edit().putBoolean("overlay_enabled",false).putBoolean("overlay_activation_pending",true).commit()
     LocalDiagnostics.record(context,"overlay","auto_activate","permission","overlay_permission_required")
     return
    }
    if(!hasLocationPermission()){
     preferences.edit().putBoolean("overlay_enabled",false).putBoolean("overlay_activation_pending",true).commit()
     LocalDiagnostics.record(context,"overlay","auto_activate","permission","location_permission_required")
     return
    }
    try{
     val service=Intent(context,DriverOverlayService::class.java)
     if(android.os.Build.VERSION.SDK_INT>=26)context.startForegroundService(service)else context.startService(service)
     preferences.edit().putBoolean("overlay_enabled",true).putBoolean("overlay_activation_pending",false).putBoolean("boot_resume_deferred",false).commit()
    }catch(e:Exception){
     preferences.edit().putBoolean("overlay_enabled",false).putBoolean("overlay_activation_pending",true).commit()
     LocalDiagnostics.record(context,"overlay","auto_activate","service","overlay_start_failed")
    }
   }
   "shift_end" -> {
    preferences.edit().putBoolean("overlay_enabled",false).putBoolean("overlay_activation_pending",false).putBoolean("boot_resume_deferred",false).commit()
    context.stopService(Intent(context,DriverOverlayService::class.java))
   }
  }
 }
 @PluginMethod fun completeIntent(call:PluginCall){
  val eventId=call.getString("eventId");val gps=call.getObject("gps")
  if(eventId.isNullOrBlank()){call.reject("Event id required");return}
  execute(call) {try{
   ensureStartupRecovery()
   val eventType=workflow.eventTypeForIntent(eventId)
   val committed=workflow.complete(eventId,gps)
   if(DriverTransitionPolicy.requiresGpsEvidence(eventType))runCatching{DriverLocationCaptureScheduler.schedule(context,eventId)}
    .onFailure{runCatching{LocationEvidenceStore.failDriverEvent(db,eventId,"evidence_worker_schedule_failed")}}
   reconcileOverlayForCommittedState(eventType,committed)
   val out=JSObject();out.put("snapshot",committed);call.resolve(out)
   val eventData=JSObject();eventData.put("snapshot",committed);notifyListeners("driverStateChanged",eventData)
  }catch(e:Exception){LocalDiagnostics.record(context,"workflow","complete_intent","workflow","operation_failed");call.reject("Driver transition was not committed: "+(e.message?:"unknown failure"),"TRANSITION_FAILED",e)}}
 }

 @PluginMethod fun getIntent(call:PluginCall){
  val id=call.getString("eventId");if(id.isNullOrBlank()){call.reject("Event id required");return}
  execute(call){try{ensureStartupRecovery();val out=JSObject();val intent=workflow.intents().firstOrNull{it.optJSONObject("command")?.optString("eventId")==id};if(intent!=null)out.put("intent",intent);call.resolve(out)}
   catch(e:Exception){call.reject("Driver intent read failed",e)}}
 }
 @PluginMethod fun getGpsEvidence(call:PluginCall){
  val id=call.getString("eventId");if(id.isNullOrBlank()){call.reject("Event id required");return}
  execute(call){try{ensureStartupRecovery();val out=JSObject();val evidence=LocationEvidenceStore.getDriverEvent(db,id);if(evidence!=null)out.put("evidence",evidence);call.resolve(out)}
   catch(e:Exception){call.reject("GPS evidence read failed",e)}}
 }
 @PluginMethod fun listPendingGpsEvidence(call:PluginCall){
  execute(call){try{ensureStartupRecovery();val arr=JSONArray();LocationEvidenceStore.listPendingDriverEvents(db).forEach{arr.put(it)};val out=JSObject();out.put("evidence",arr);call.resolve(out)}
   catch(e:Exception){call.reject("Pending GPS evidence read failed",e)}}
 }
 @PluginMethod fun listGpsEvidence(call:PluginCall){
  execute(call){try{ensureStartupRecovery();val arr=JSONArray();LocationEvidenceStore.listDriverEvents(db).forEach{arr.put(it)};val out=JSObject();out.put("evidence",arr);call.resolve(out)}
   catch(e:Exception){call.reject("GPS evidence read failed",e)}}
 }
 @PluginMethod fun recordGpsEvidence(call:PluginCall){
  val id=call.getString("eventId");val gps=call.getObject("gps")
  if(id.isNullOrBlank()||gps==null){call.reject("Event id and GPS fix required");return}
  execute(call){try{ensureStartupRecovery();LocationEvidenceStore.recordDriverEvent(db,id,gps);call.resolve()}
   catch(e:Exception){call.reject("GPS evidence rejected: "+(e.message?: "unknown failure"),"GPS_EVIDENCE_REJECTED",e)}}
 }
 @PluginMethod fun markGpsEvidenceFailed(call:PluginCall){
  val id=call.getString("eventId");val reason=call.getString("reason")?: "location_unavailable"
  if(id.isNullOrBlank()){call.reject("Event id required");return}
  execute(call){try{ensureStartupRecovery();LocationEvidenceStore.failDriverEvent(db,id,reason);call.resolve()}
   catch(e:Exception){call.reject("Unable to update GPS evidence",e)}}
 }
 @PluginMethod fun reactivateGpsEvidence(call:PluginCall){
  val id=call.getString("eventId");if(id.isNullOrBlank()){call.reject("Event id required");return}
  execute(call){try{ensureStartupRecovery();val evidence=LocationEvidenceStore.reactivateDriverEvent(db,id);val out=JSObject();out.put("evidence",evidence);call.resolve(out)}
   catch(e:Exception){call.reject("GPS evidence retry unavailable: "+(e.message?: "unknown failure"),"GPS_EVIDENCE_RECOVERY_FAILED",e)}}
 }
 @PluginMethod fun claimGpsEvidenceAttempt(call:PluginCall){
  val id=call.getString("eventId");if(id.isNullOrBlank()){call.reject("Event id required");return}
  execute(call){try{ensureStartupRecovery();val attempt=LocationEvidenceStore.claimDriverEventAttempt(db,id);val out=JSObject();if(attempt!=null)out.put("attempt",attempt);call.resolve(out)}
   catch(e:Exception){call.reject("GPS acquisition attempt unavailable",e)}}
 }
 @PluginMethod fun scheduleGpsEvidence(call:PluginCall){
  val id=call.getString("eventId");if(id.isNullOrBlank()){call.reject("Event id required");return}
  try{DriverLocationCaptureScheduler.schedule(context,id);call.resolve()}
  catch(e:Exception){call.reject("Unable to schedule GPS evidence",e)}
 }
 @PluginMethod fun retryIntent(call:PluginCall){
  val id=call.getString("eventId");if(id.isNullOrBlank()){call.reject("Event id required");return}
  execute(call) {try{ensureStartupRecovery();val intent=workflow.retry(id);val out=JSObject();out.put("intent",intent);call.resolve(out)}
   catch(e:Exception){LocalDiagnostics.record(context,"recovery","retry_intent","recovery","retry_failed");call.reject("Unable to resume pending intent: "+(e.message?:"unknown failure"),"INTENT_RECOVERY_FAILED",e)}}
 }
 @PluginMethod fun listEvents(call:PluginCall){execute(call) {try{ensureStartupRecovery();val arr=JSONArray();workflow.events().forEach{arr.put(it)};val out=JSObject();out.put("events",arr);call.resolve(out)}catch(e:Exception){call.reject("Driver event history read failed",e)}}}
 @PluginMethod fun listUndeliveredEvents(call:PluginCall){execute(call) {try{ensureStartupRecovery();val arr=JSONArray();DriverWorkflowOutbox.listUndeliveredEvents(db).forEach{arr.put(it)};val out=JSObject();out.put("events",arr);call.resolve(out)}catch(e:Exception){call.reject("Pending integration event read failed",e)}}}
 @PluginMethod fun markEventDelivered(call:PluginCall){
  val id=call.getString("eventId");if(id.isNullOrBlank()){call.reject("Event id required");return}
  execute(call) {try{ensureStartupRecovery();DriverWorkflowOutbox.markEventDelivered(db,id);call.resolve()}
   catch(e:Exception){call.reject("Unable to acknowledge integration event",e)}}
 }
 @PluginMethod fun markNeedsAttention(call:PluginCall){
  val id=call.getString("eventId");val reason=call.getString("reason")?:"location_unavailable"
  if(id.isNullOrBlank()){call.reject("Event id required");return}
  execute(call) {try{ensureStartupRecovery();workflow.markNeedsAttention(id,reason);call.resolve()}
   catch(e:Exception){call.reject("Unable to preserve pending intent",e)}}
 }

}
