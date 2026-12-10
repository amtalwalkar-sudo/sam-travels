package `in`.samtravels.app

import android.app.*
import android.content.*
import android.content.pm.ServiceInfo
import android.os.*
import android.provider.Settings
import org.json.JSONObject
import java.util.UUID
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit
class DriverOverlayService:Service(){
 private val executor=ThreadPoolExecutor(1,1,0L,TimeUnit.MILLISECONDS,LinkedBlockingQueue(),{r->Thread(r,"DriverOverlayService").apply{isDaemon=true}},{_,_->})
 private val swipePresentation by lazy{DriverSwipePresentationContract.fromAssets(this)}
 private val presentation by lazy {
  DriverOverlayPresentation(
   this,financialFormActions,main,swipePresentation,{elapsedInterval()},
   {message->refresh(message)},
   {runSwipeTransition()},
   {event->runTransition(event)},
   {runRecovery()},
   {stopSelf()},
  )
 }
 private val main=Handler(Looper.getMainLooper())

 private val roomRefreshPulse=object:Runnable{
  override fun run(){
   if(serviceDestroyed)return
   refresh()
   main.postDelayed(this,1_000L)
  }
 }
 @Volatile private var intervalStartedAt:String?=null

 private var transitionInFlight=false

 private var swipeDispatchInFlight=false

 @Volatile private var serviceDestroyed=false; private var databaseObserver:androidx.room.InvalidationTracker.Observer?=null
 @Volatile private var startupRecoveryReady=false; @Volatile private var startupRecoveryFailed=false
 @Volatile private var pendingIntentRecoveryChecked=false

 @Volatile private var startupPendingRecoverySettled=false; @Volatile private var financialContinuationRecoveryInFlight=false; private val notificationChannelId="sam_travels_driver_controls"; private val notificationId=7301
 private fun enterForeground(){
  if(Build.VERSION.SDK_INT>=26){
   val manager=getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
   manager.createNotificationChannel(NotificationChannel(notificationChannelId,"Driver controls",NotificationManager.IMPORTANCE_LOW))
   val notification=Notification.Builder(this,notificationChannelId).setSmallIcon(android.R.drawable.ic_menu_mylocation).setContentTitle("Sam Travels driver controls").setContentText("Floating controls active · actions save first; GPS evidence runs in background").setCategory(Notification.CATEGORY_SERVICE).setOngoing(true).build()
   if(Build.VERSION.SDK_INT>=34)startForeground(notificationId,notification,ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE or ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION)else if(Build.VERSION.SDK_INT>=29)startForeground(notificationId,notification,ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION)else startForeground(notificationId,notification)
  }else{
   @Suppress("DEPRECATION")
   val notification=Notification.Builder(this).setSmallIcon(android.R.drawable.ic_menu_mylocation).setContentTitle("Sam Travels driver controls").setContentText("Actions save immediately · GPS evidence runs in background").setOngoing(true).build()
   startForeground(notificationId,notification)
  }
 }

 private var databaseNameForService:String?=null
 private val db by lazy{DriverOverlayDatabaseFactory.open(applicationContext,databaseNameForService)}
 private val financialFormActions by lazy {
  object : DriverFinancialFormActions {
   override fun updateTripDraft(tripId:String,values:JSONObject) {
    executor.execute { runCatching { DriverTripFinancialStore.updateDraft(db,tripId,values) } }
   }
   override fun submitTripFinancials(tripId:String,values:JSONObject,onComplete:(String)->Unit) {
    executor.execute {
     val message=try {
      DriverTripFinancialStore.updateDraft(db,tripId,values)
      DriverTripFinancialStore.submit(db,tripId,values)
      "Fare and trip financials submitted"
     } catch(error:Exception) {
      "Trip financials not submitted · "+(error.message?:"retry")
     }
     main.post { onComplete(message) }
    }
   }
   override fun updateCancellationFeeDraft(tripId:String,feePaise:Long?) {
    executor.execute { runCatching { DriverCancellationFeeStore.updateCancellationFeeDraft(db,tripId,feePaise) } }
   }
   override fun submitCancellationFee(tripId:String,feePaise:Long,onComplete:(String)->Unit) {
    executor.execute {
     val message=try {
      NativeStartupRecovery.ensure(db)
      DriverCancellationFeeStore.updateCancellationFeeDraft(db,tripId,feePaise)
      DriverCancellationFeeStore.submitCancellationFee(db,tripId,feePaise)
      "Cancellation fee saved"
     } catch(error:Exception) {
      "Cancellation fee not saved · "+(error.message?:"retry")
     }
     main.post { onComplete(message) }
    }
   }
  }
 }
 override fun onCreate(){
  super.onCreate(); databaseNameForService=DriverOverlayDatabaseFactory.databaseNameOverrideForTests
  if(databaseNameForService==null)TimelineEnrichmentScheduler.schedule(this)
  android.util.Log.i("DriverOverlayService", "service_created instance=${System.identityHashCode(this)} isolatedDatabaseOverridePresent=${databaseNameForService != null}")
 }
 override fun onBind(intent:Intent?):IBinder?=null
 override fun onStartCommand(intent:Intent?,flags:Int,startId:Int):Int{
  if(!Settings.canDrawOverlays(this)){stopSelf();return START_NOT_STICKY}
  try{enterForeground()}catch(error:Exception){android.util.Log.e("DriverOverlayService","Foreground startup failed",error);stopSelf();return START_NOT_STICKY}
  executor.execute{
   try{
    android.util.Log.i("DriverOverlayService", "service_database_opened isolatedPath=${databaseNameForService != null} pendingIntents=${DriverWorkflowStore.listIntents(db).count { it.optString("status") == "pending_location" }}")
    NativeStartupRecovery.ensure(db)
    startupRecoveryReady=true; startupRecoveryFailed=false
    if(databaseObserver==null){
     databaseObserver=object:androidx.room.InvalidationTracker.Observer("records"){override fun onInvalidated(tables:Set<String>){refresh();recoverPendingFinancialContinuation()}}
     db.invalidationTracker.addObserver(databaseObserver!!)
     main.removeCallbacks(roomRefreshPulse)
     main.postDelayed(roomRefreshPulse,1_000L)
    }
    val active=DriverWorkflowStore.snapshot(db).optString("state")!="idle"; main.post{if(active){presentation.showPanel();recoverPendingAfterServiceStart();recoverPendingFinancialContinuation()}else stopSelf()}
   }catch(error:Exception){
    android.util.Log.e("DriverOverlayService","Repository startup failed",error)
    startupRecoveryReady=false
    startupRecoveryFailed=true
    LocalDiagnostics.record(applicationContext,"recovery","repository_startup","recovery","startup_blocked")
    main.post{presentation.showPanel();refresh("Recovery required · actions disabled")}
   }
  }
  return START_STICKY
 }

 private fun recoverPendingAfterServiceStart(){
  if(!startupRecoveryReady||pendingIntentRecoveryChecked)return
  pendingIntentRecoveryChecked=true
  executor.execute{
   try{
    NativeStartupRecovery.ensure(db)
    startupRecoveryReady=true
    val legacyPending=DriverWorkflowStore.listIntents(db).filter{intent->
     val command=intent.optJSONObject("command")
     command?.optString("originSurface")=="native_overlay"&&
      intent.optString("status") in setOf("pending_location","needs_attention")
    }
    for(intent in legacyPending){
     val command=intent.optJSONObject("command")?:continue
     val id=command.optString("eventId")
     runCatching{
      if(intent.optString("status")=="needs_attention")DriverWorkflowStore.reactivate(db,id)
      DriverWorkflowStore.complete(db,id,null)
     }.onFailure{error->
      android.util.Log.w("DriverOverlayService","legacy_action_recovery_deferred eventId=$id reason=${error.message}")
     }
    }
    val pendingEvidence=DriverWorkflowStore.listPendingGpsEvidence(db)
    pendingEvidence.forEach{evidence->
     val id=evidence.optString("subjectId")
     if(id.isNotBlank())runCatching{DriverLocationCaptureScheduler.schedule(applicationContext,id)}
      .onFailure{DriverWorkflowStore.markGpsEvidenceFailed(db,id,"evidence_worker_schedule_failed")}
    }
    main.post{
     startupPendingRecoverySettled=true
     refresh(if(legacyPending.isNotEmpty())"Saved actions recovered · GPS evidence continues in background" else null)
    }
   }catch(error:Exception){
    main.post{
     startupRecoveryReady=false
     startupPendingRecoverySettled=false
     refresh("Pending action recovery unavailable · "+(error.message?:"recovery deferred"))
    }
   }
  }
 }
 private fun recoverPendingFinancialContinuation(){
  // Saving Fare/Cancellation Fee returns to shift_active. The driver must
  // explicitly swipe "Going to pickup"; form submission never creates a trip.
 }

 private fun refresh(message:String?=null){executor.execute{try{
  NativeStartupRecovery.ensure(db)
  startupRecoveryReady=true
  if(message?.contains("submitted",ignoreCase=true)==true||message?.contains("saved securely",ignoreCase=true)==true){
   main.post{recoverPendingFinancialContinuation()}
  }
  startupRecoveryFailed=false
  val s=DriverWorkflowStore.snapshot(db)
  val intents=DriverWorkflowStore.listIntents(db)
  val pending=DriverWorkflowStore.firstRecoverableIntent(db)!=null
  val expiredPending=intents.any{it.optString("reason")=="gps_recovery_window_expired"}
  val gpsEvidence=DriverWorkflowStore.listGpsEvidence(db)
  val evidencePending=gpsEvidence.any{it.optString("status")=="pending"}
  val evidenceFailed=gpsEvidence.any{it.optString("status")=="failed"}
  val feeData=DriverCancellationFeeStore.pendingObligation(db)?.optJSONObject("data")
  val feeTripId=feeData?.optString("tripId")?.takeIf{!it.isNullOrBlank()}
  val feeDraft=feeTripId?.let{DriverCancellationFeeStore.ensureCancellationFeeDraft(db,it)}
  val feePaise=feeDraft?.optJSONObject("values")?.let{values->
   if(values.has("cancellationFeePaise"))values.optLong("cancellationFeePaise",-1L).takeIf{it>=0L} else null
  }
  val completedFinancialForms=DriverTripFinancialStore.pendingObligations(db).mapNotNull{obligation->
   val tripId=obligation.optJSONObject("data")?.optString("tripId")?.takeIf{it.isNotBlank()}?:return@mapNotNull null
   JSONObject().put("obligation",obligation).put("draft",DriverTripFinancialStore.ensureDraft(db,tripId))
  }
  val cancellationFeePending=feeTripId!=null
  val financialPending=cancellationFeePending||completedFinancialForms.isNotEmpty()
  val state=s.optString("state")
  val boundaryPending=WorkDailyBusinessKilometreStore.isBoundaryPending(s,java.time.Instant.now())
  val statusMessage=if(boundaryPending)"04:00 boundary reached · confirm odometer in Work screen" else message
  intervalStartedAt=if(state=="idle")null else runCatching{
   DriverWorkflowStore.listEvents(db).firstOrNull{it.optString("eventId")==s.optString("lastEventId")}
    ?.optJSONObject("command")?.optString("transitionAt")?.takeIf{it.isNotBlank()}
  }.getOrNull()
  main.post{
   if(state=="idle"){main.post{presentation.removePanel();stopSelf()};return@post}

   val canSwipe=startupPendingRecoverySettled&&!pending&&!financialPending&&!boundaryPending&&
    !transitionInFlight&&
    swipePresentation.action(state)!=null&&(state!="shift_active"||s.has("shiftContext"))
   if (!canSwipe) android.util.Log.i("DriverOverlayService",
    "swipe_readiness pending=$pending financialPending=$financialPending boundaryPending=$boundaryPending shiftContext=${s.has("shiftContext")} actionPresent=${swipePresentation.action(state) != null} recoveryReady=$startupRecoveryReady")
   presentation.updateTimer(elapsedInterval())
   presentation.render(
    state,s.optInt("revision"),pending,expiredPending,evidencePending,evidenceFailed,financialPending,canSwipe,
    feeTripId,feePaise,cancellationFeePending&&feePaise!=null&&!pending,
    completedFinancialForms,statusMessage,
   )
  }
 }catch(_:Exception){
  startupRecoveryReady=false
  startupRecoveryFailed=true
  LocalDiagnostics.record(applicationContext,"recovery","repository_startup","recovery","startup_blocked")
  main.post{
   presentation.setRecoveryBlocked()
  }
 }}}
 private fun runRecovery(){
  if(!startupRecoveryReady||transitionInFlight)return
  executor.execute{try{
   NativeStartupRecovery.ensure(db)
   startupRecoveryReady=true
   val legacyPending=DriverWorkflowStore.listIntents(db).filter{intent->
    val command=intent.optJSONObject("command")
    command?.optString("originSurface")=="native_overlay"&&
     intent.optString("status") in setOf("pending_location","needs_attention")
   }
   for(intent in legacyPending){
    val command=intent.optJSONObject("command")?:continue
    val id=command.optString("eventId")
    runCatching{
     if(intent.optString("status")=="needs_attention")DriverWorkflowStore.reactivate(db,id)
     DriverWorkflowStore.complete(db,id,null)
    }
   }
   val pendingEvidence=DriverWorkflowStore.listPendingGpsEvidence(db)
   pendingEvidence.forEach{evidence->
    val id=evidence.optString("subjectId")
    if(id.isNotBlank())runCatching{DriverLocationCaptureScheduler.schedule(applicationContext,id)}
     .onFailure{DriverWorkflowStore.markGpsEvidenceFailed(db,id,"evidence_worker_schedule_failed")}
   }
   main.post{refresh(if(pendingEvidence.isNotEmpty())"GPS evidence recovery scheduled" else "No pending GPS evidence")}
  }catch(e:Exception){main.post{refresh("Recovery unavailable · "+(e.message?:"retry later"))}}}
 }
 private fun runSwipeTransition(){
  if(Looper.myLooper()!=Looper.getMainLooper()){
   main.post{runSwipeTransition()}
   return
  }
  if(!startupRecoveryReady||!startupPendingRecoverySettled||
    transitionInFlight||swipeDispatchInFlight){
   android.util.Log.i("DriverOverlayService", "swipe_dispatch_rejected instance=${System.identityHashCode(this)} transitionInFlight=$transitionInFlight dispatchInFlight=$swipeDispatchInFlight startupRecoverySettled=$startupPendingRecoverySettled")
   return
  }
  android.util.Log.i("DriverOverlayService", "swipe_dispatch_accepted instance=${System.identityHashCode(this)}")
  swipeDispatchInFlight=true
  executor.execute{
   try{
    NativeStartupRecovery.ensure(db)
    val state=DriverWorkflowStore.snapshot(db).optString("state")
    val event=swipePresentation.action(state)?.eventType
    if(event!=null)main.post{runTransition(event)}
    else main.post{
     swipeDispatchInFlight=false
     refresh("No trip action is available in this state")
    }
   }catch(error:Exception){
    main.post{
     swipeDispatchInFlight=false
     refresh("Unable to read current trip state · "+(error.message?:"retry"))
    }
   }
  }
 }
 private fun runTransition(event:String){
  if(Looper.myLooper()!=Looper.getMainLooper()){main.post{runTransition(event)};return}
  if(transitionInFlight){
   swipeDispatchInFlight=false
   return
  }
  swipeDispatchInFlight=false
  if(!startupRecoveryReady||!startupPendingRecoverySettled){refresh("Recovery required · actions disabled");return}
  transitionInFlight=true
  android.util.Log.i("DriverOverlayService", "transition_dispatch_accepted instance=${System.identityHashCode(this)} eventType=$event")
  presentation.setSavingStatus()
  executor.execute{
   var eventId: String? = null
   try{
   NativeStartupRecovery.ensure(db)
   startupRecoveryReady=true
   val snapshot=DriverWorkflowStore.snapshot(db)
   val id=UUID.randomUUID().toString();eventId=id;val transitionAt=java.time.Instant.now().toString()
   val command=JSONObject().put("schemaVersion",1).put("commandId",id).put("eventId",id).put("eventType",event)
    .put("originSurface","native_overlay").put("transitionAt",transitionAt).put("expectedPriorState",snapshot.optString("state"))
    .put("expectedRevision",snapshot.optInt("revision")).put("idempotencyKey",id).put("workflowVersion",2)
   DriverWorkflowStore.queue(db,command)
   DriverWorkflowStore.complete(db,id,null)
   val gpsRequired=DriverTransitionPolicy.requiresGpsEvidence(event)
   val evidenceSchedule=if(gpsRequired) runCatching { DriverLocationCaptureScheduler.schedule(applicationContext,id) } else Result.success(Unit)
   if(gpsRequired&&evidenceSchedule.isFailure)runCatching { DriverWorkflowStore.markGpsEvidenceFailed(db,id,"evidence_worker_schedule_failed") }
   main.post{
    transitionInFlight=false
    refresh(if(!gpsRequired)"Shift boundary confirmed · shift rotated" else if(evidenceSchedule.isSuccess)"Action recorded · GPS evidence pending" else "Action recorded · GPS evidence unavailable")
   }
  }catch(e:Exception){eventId?.let{id->runCatching{DriverWorkflowStore.markNeedsAttention(db,id,e.message?:"business_transition_rejected")}};main.post{transitionInFlight=false;refresh("Action not recorded · "+(e.message?:"storage error"))}}}
  }

 private fun elapsedInterval():String{
  val start=intervalStartedAt?.let{runCatching{java.time.Instant.parse(it).toEpochMilli()}.getOrNull()}?:return "00:00:00"
  val seconds=((System.currentTimeMillis()-start)/1000).coerceAtLeast(0)
  return "%02d:%02d:%02d".format(seconds/3600,(seconds%3600)/60,seconds%60)
 }
 override fun onDestroy(){
  check(Looper.myLooper()==Looper.getMainLooper()){ "service_destroy_must_run_on_main_thread" }
  serviceDestroyed=true;android.util.Log.i("DriverOverlayService", "service_destroyed instance=${System.identityHashCode(this)}")
  main.removeCallbacks(roomRefreshPulse)
  databaseObserver?.let{db.invalidationTracker.removeObserver(it)};databaseObserver=null
  presentation.removePanel();executor.shutdown()
  if(Build.VERSION.SDK_INT>=24)stopForeground(STOP_FOREGROUND_REMOVE)else stopForeground(true)
  super.onDestroy()
 }
}
