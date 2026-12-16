package `in`.samtravels.app
import android.app.*
import android.content.*
import android.content.pm.ServiceInfo
import android.graphics.PixelFormat
import android.location.*
import android.os.*
import android.provider.Settings
import androidx.room.Room
import org.json.JSONObject
import java.util.UUID
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.Executor
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit
class DriverOverlayService:Service(){
 private val executor=ThreadPoolExecutor(1,1,0L,TimeUnit.MILLISECONDS,LinkedBlockingQueue(),{r->Thread(r,"DriverOverlayService").apply{isDaemon=true}},ThreadPoolExecutor.AbortPolicy())
 private val swipePresentation by lazy{DriverSwipePresentationContract.fromAssets(this)}
 private val presentation by lazy {
  DriverOverlayPresentation(
   this,workflow,presentationExecutor,main,swipePresentation,{elapsedInterval()},
   {message->refresh(message)},
   {runSwipeTransition()},
   {event->runTransition(event)},
   {runRecovery()},
   {openBoundaryConfirmation()},
   {stopSelf()},
  )
 }
 private val main=Handler(Looper.getMainLooper())
 private val presentationExecutor=Executor{task->submitServiceWork({task.run()},propagateRejection=true)}
 private val timerPulse=object:Runnable{
  override fun run(){
   if(serviceDestroyed)return
   presentation.updateTimer(elapsedInterval())
   main.postDelayed(this,1_000L)
  }
 }
 @Volatile private var intervalStartedAt:String?=null; private var activeLocationEventId:String?=null
 private val locationRequestEventIds=mutableSetOf<String>()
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
   val notification=Notification.Builder(this,notificationChannelId).setSmallIcon(android.R.drawable.ic_menu_mylocation).setContentTitle("Sam Travels driver controls").setContentText("Floating controls active · GPS only when you start an action").setCategory(Notification.CATEGORY_SERVICE).setOngoing(true).build()
   if(Build.VERSION.SDK_INT>=34)startForeground(notificationId,notification,ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE or ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION)else if(Build.VERSION.SDK_INT>=29)startForeground(notificationId,notification,ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION)else startForeground(notificationId,notification)
  }else{
   @Suppress("DEPRECATION")
   val notification=Notification.Builder(this).setSmallIcon(android.R.drawable.ic_menu_mylocation).setContentTitle("Sam Travels driver controls").setContentText("GPS only when you start an action").setOngoing(true).build()
   startForeground(notificationId,notification)
  }
 }
 private var databaseNameForService:String?=null; private lateinit var locationSource:DriverLocationSource
 private fun submitServiceWork(task:()->Unit,propagateRejection:Boolean=false){
  if(serviceDestroyed)return
  try{
   if(executor.isShutdown)throw RejectedExecutionException("Driver overlay executor is shut down while service is active")
   executor.execute(task)
  }catch(error:RejectedExecutionException){
   if(serviceDestroyed)return
   if(propagateRejection)throw error
   android.util.Log.e("DriverOverlayService","Required work rejected while service is active; durable work remains available for recovery",error)
   main.post{
    if(serviceDestroyed)return@post
    startupRecoveryReady=false
    startupRecoveryFailed=true
    pendingIntentRecoveryChecked=false
    startupPendingRecoverySettled=false
    financialContinuationRecoveryInFlight=false
    transitionInFlight=false
    swipeDispatchInFlight=false
    presentation.setRecoveryBlocked()
   }
  }
 }
 private val db by lazy{DriverOverlayDatabaseFactory.open(applicationContext,databaseNameForService)}
 private val workflow by lazy{DriverWorkflowEngine(db)}
 private val gpsCoordinator by lazy{DriverGpsAcquisitionCoordinator(workflow,locationSource,main){timeout->
  (getSystemService(Context.POWER_SERVICE) as PowerManager).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK,"SamTravels:DriverGps")
 }}
 override fun onCreate(){
  super.onCreate(); databaseNameForService=DriverOverlayDatabaseFactory.databaseNameOverrideForTests; locationSource=DriverLocationSourceFactory.create(this); if(databaseNameForService==null)TimelineEnrichmentScheduler.schedule(this)
  android.util.Log.i("DriverOverlayService", "service_created instance=${System.identityHashCode(this)} source=${System.identityHashCode(locationSource)} isolatedDatabaseOverridePresent=${databaseNameForService != null} testLocationSource=${DriverLocationSourceFactory.overrideForTests != null}")
 }
 override fun onBind(intent:Intent?):IBinder?=null
 override fun onStartCommand(intent:Intent?,flags:Int,startId:Int):Int{
  if(!Settings.canDrawOverlays(this)){stopSelf();return START_NOT_STICKY}
  try{enterForeground();getSharedPreferences("sam_travels_driver_overlay",Context.MODE_PRIVATE).edit().putBoolean("boot_resume_deferred",false).commit()}catch(error:Exception){android.util.Log.e("DriverOverlayService","Foreground startup failed (${error.javaClass.name}): ${error.message}",error);stopSelf();return START_NOT_STICKY}
  submitServiceWork{
   try{
    android.util.Log.i("DriverOverlayService", "service_database_opened isolatedPath=${databaseNameForService != null} pendingIntents=${workflow.pendingIntents().count { it.optString("status") == "pending_location" }}")
    NativeStartupRecovery.ensure(db)
    startupRecoveryReady=true; startupRecoveryFailed=false
    if(databaseObserver==null){
     databaseObserver=object:androidx.room.InvalidationTracker.Observer("records"){override fun onInvalidated(tables:Set<String>){refresh();recoverPendingFinancialContinuation()}}
     db.invalidationTracker.addObserver(databaseObserver!!)
     main.removeCallbacks(timerPulse)
     main.postDelayed(timerPulse,1_000L)
    }
    val active=workflow.snapshot().optString("state")!="idle"
    // A previously authorised PWA command may need recovery even though the
    // overlay is not allowed to originate a new shift command.
    val pendingWorkflowRecovery=workflow.hasPendingRecovery()
    main.post{if(active||pendingWorkflowRecovery){presentation.showPanel();recoverPendingAfterServiceStart();recoverPendingFinancialContinuation()}else stopSelf()}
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
  submitServiceWork{
   try{
    when(val recovery=workflow.prepareRecovery()){
     DriverWorkflowEngine.Recovery.None -> {
      android.util.Log.i("DriverOverlayService", "startup_recovery_no_pending_intent")
      main.post{startupPendingRecoverySettled=true;refresh()}
     }
     is DriverWorkflowEngine.Recovery.AttentionRequired -> {
      android.util.Log.i("DriverOverlayService", "startup_recovery_attention_required reason=${recovery.reason}")
      main.post{
       startupPendingRecoverySettled=true
       refresh(DriverOverlayRecoveryPresentation.attentionMessage(recovery.reason))
      }
     }
     is DriverWorkflowEngine.Recovery.LocationRequired -> {
      val resumed=recovery.intent
      val command=resumed.optJSONObject("command")?:error("pending_command_missing")
      val id=command.optString("eventId")
      main.post{
       if(transitionInFlight||activeLocationEventId!=null){
        startupPendingRecoverySettled=true
        refresh()
        return@post
       }
       acquireLocation(id,command,resumed)
       startupPendingRecoverySettled=true
       refresh()
      }
     }
    }
   }catch(error:Exception){
    main.post{
     startupRecoveryReady=false
     startupPendingRecoverySettled=false
     refresh("Pending action retained · "+(error.message?:"recovery deferred"))
    }
   }
  }
 }
 private fun openBoundaryConfirmation() = DriverOverlayServiceActions.openBoundaryConfirmation(this)
 private fun recoverPendingFinancialContinuation(){
  // Match PWA recovery: reconcile only an already-committed trip_create.
  // A submitted form never creates or resumes the next trip; that remains an
  // explicit driver swipe through the shared workflow engine.
  if(serviceDestroyed||!startupRecoveryReady||financialContinuationRecoveryInFlight)return
  financialContinuationRecoveryInFlight=true
  try{
   submitServiceWork{
    var failure:Exception?=null
    try{workflow.reconcileFinancialContinuations()}catch(error:Exception){
     failure=error
     android.util.Log.e("DriverOverlayService","Financial continuation reconciliation failed",error)
    }
    main.post{
     financialContinuationRecoveryInFlight=false
     if(!serviceDestroyed&&failure!=null)refresh("Financial continuation retained · "+(failure?.message?:"recovery deferred"))
    }
   }
  }catch(error:Exception){
   financialContinuationRecoveryInFlight=false
   android.util.Log.e("DriverOverlayService","Unable to schedule financial continuation reconciliation",error)
  }
 }
 private fun refresh(message:String?=null){submitServiceWork{try{
  NativeStartupRecovery.ensure(db)
  startupRecoveryReady=true
  if(message?.contains("submitted",ignoreCase=true)==true||message?.contains("saved securely",ignoreCase=true)==true){
   main.post{recoverPendingFinancialContinuation()}
  }
  startupRecoveryFailed=false
  val s=workflow.snapshot()
  val intents=workflow.intents()
  val pending=workflow.hasRecoverableLocation()
  val expiredPending=intents.any{it.optString("reason")=="gps_recovery_window_expired"}
  // The periodic Room refresh has no transient message. Reconstruct durable
  // attention copy from the intent so it cannot be replaced by generic idle text.
  val persistedAttentionMessage=intents.firstOrNull{it.optString("status")=="needs_attention"&&it.optString("reason").isNotBlank()}
   ?.optString("reason")?.let{DriverOverlayRecoveryPresentation.attentionMessage(it)}
  val presentationMessage=message?:persistedAttentionMessage
  val recoverySettledForSnapshot=startupPendingRecoverySettled
  val feeData=workflow.pendingCancellationFeeObligation()?.optJSONObject("data")
  val feeTripId=feeData?.optString("tripId")?.takeIf{!it.isNullOrBlank()}
  val feeDraft=feeTripId?.let{workflow.ensureCancellationFeeDraft(it)}
  val feePaise=feeDraft?.optJSONObject("values")?.let{values->
   if(values.has("cancellationFeePaise"))values.optLong("cancellationFeePaise",-1L).takeIf{it>=0L} else null
  }
  val completedFinancialForms=workflow.pendingTripFinancialObligations().mapNotNull{obligation->
   val tripId=obligation.optJSONObject("data")?.optString("tripId")?.takeIf{it.isNotBlank()}?:return@mapNotNull null
   JSONObject().put("obligation",obligation).put("draft",workflow.ensureTripFinancialDraft(tripId))
  }
  val financialPending=feeTripId!=null
  val state=s.optString("state")
  val boundaryAt = s.optString("shiftStartedAt").takeIf { it.isNotBlank() }?.let {
   runCatching { OperationalBoundaryPolicy.nextBoundaryAt(it).toString() }.getOrNull()
  }
  // A boundary is surfaced only after any active trip is terminal and its
  // required financial records are durable. No shift/event is auto-created.
  val boundaryPending = state=="shift_active" && s.has("shiftContext") &&
   boundaryAt!=null && OperationalBoundaryPolicy.isPending(s.optString("shiftStartedAt"), java.time.Instant.now()) &&
   !pending && !financialPending && completedFinancialForms.isEmpty()
  intervalStartedAt=if(state=="idle")null else runCatching{
   workflow.events().firstOrNull{it.optString("eventId")==s.optString("lastEventId")}
    ?.optJSONObject("command")?.optString("transitionAt")?.takeIf{it.isNotBlank()}
  }.getOrNull()
  main.post{
   if(state=="idle"&&!pending&&!expiredPending){
    // Ignore stale idle snapshots read before startup recovery settled.
    if(!recoverySettledForSnapshot)return@post
    presentation.removePanel();stopSelf();return@post
   }
   val retainForRecoveryMessage=state=="idle"&&!recoverySettledForSnapshot&&message!=null
   val canSwipe=startupPendingRecoverySettled&&!pending&&!financialPending&&
    activeLocationEventId==null&&!transitionInFlight&&
    swipePresentation.action(state)!=null&&!boundaryPending&&(state!="shift_active"||s.has("shiftContext"))
   if (!canSwipe) android.util.Log.i("DriverOverlayService",
    "swipe_readiness pending=$pending financialPending=$financialPending activeLocationRequest=${activeLocationEventId != null} shiftContext=${s.has("shiftContext")} actionPresent=${swipePresentation.action(state) != null} recoveryReady=$startupRecoveryReady")
   presentation.updateTimer(elapsedInterval())
   presentation.render(
    state,s.optInt("revision"),pending,expiredPending||retainForRecoveryMessage,financialPending,boundaryPending,boundaryAt,canSwipe,
    feeTripId,feePaise,feeDraft?.optInt("revision")?:0,financialPending&&feePaise!=null&&!pending&&activeLocationEventId==null,
    completedFinancialForms,presentationMessage,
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
  if(!startupRecoveryReady||activeLocationEventId!=null||transitionInFlight)return
  submitServiceWork{
   try{
    when(val recovery=workflow.prepareRecovery(retryAttention=true)){
     DriverWorkflowEngine.Recovery.None ->
      main.post{refresh("No pending action to recover")}
     is DriverWorkflowEngine.Recovery.AttentionRequired ->
      main.post{refresh(DriverOverlayRecoveryPresentation.attentionMessage(recovery.reason))}
     is DriverWorkflowEngine.Recovery.LocationRequired -> {
      val resumed=recovery.intent
      val command=resumed.optJSONObject("command")?:error("pending_command_missing")
      val id=command.optString("eventId")
      main.post{
       if(transitionInFlight||activeLocationEventId!=null)return@post
       acquireLocation(id,command,resumed)
      }
     }
    }
   }catch(e:Exception){main.post{refresh("Recovery unavailable · "+(e.message?:"retry later"))}}
  }
 }
 private fun runSwipeTransition(){
  if(Looper.myLooper()!=Looper.getMainLooper()){
   main.post{runSwipeTransition()}
   return
  }
  if(!startupRecoveryReady||!startupPendingRecoverySettled||
    transitionInFlight||activeLocationEventId!=null||swipeDispatchInFlight){
   android.util.Log.i("DriverOverlayService", "swipe_dispatch_rejected instance=${System.identityHashCode(this)} transitionInFlight=$transitionInFlight active=${activeLocationEventId != null} dispatchInFlight=$swipeDispatchInFlight startupRecoverySettled=$startupPendingRecoverySettled")
   return
  }
  android.util.Log.i("DriverOverlayService", "swipe_dispatch_accepted instance=${System.identityHashCode(this)}")
  swipeDispatchInFlight=true
  submitServiceWork{
   try{
    NativeStartupRecovery.ensure(db)
    val state=workflow.snapshot().optString("state")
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
  if(transitionInFlight||activeLocationEventId!=null){
   swipeDispatchInFlight=false
   return
  }
  swipeDispatchInFlight=false
  if(!startupRecoveryReady||!startupPendingRecoverySettled){refresh("Recovery required · actions disabled");return}
  transitionInFlight=true
  android.util.Log.i("DriverOverlayService", "transition_dispatch_accepted instance=${System.identityHashCode(this)} eventType=$event")
  presentation.setSavingStatus()
  submitServiceWork{try{
   startupRecoveryReady=true
   val intent=workflow.queueOverlayTripTransition(event)
   val command=intent.getJSONObject("command")
   val id=command.getString("eventId")
   acquireLocation(id,command,intent)
  }catch(e:Exception){main.post{transitionInFlight=false;refresh("Action not queued · "+(e.message?:"storage error"))}}}
 }
 private fun acquireLocation(id:String,command:JSONObject,intent:JSONObject){
  if(Looper.myLooper()!=Looper.getMainLooper()){
   main.post{if(!serviceDestroyed)acquireLocationOnMain(id,command,intent)}
   return
  }
  if(serviceDestroyed)return
  acquireLocationOnMain(id,command,intent)
 }
 private fun acquireLocationOnMain(id:String,command:JSONObject,intent:JSONObject){
  check(Looper.myLooper()==Looper.getMainLooper()){ "location_request_must_run_on_main_thread" }
  android.util.Log.i("DriverOverlayService", "gps_acquire_attempt instance=${System.identityHashCode(this)} source=${System.identityHashCode(locationSource)} eventType=${command.optString("eventType")} active=${activeLocationEventId != null} previouslyRequested=${locationRequestEventIds.contains(id)} transitionInFlight=$transitionInFlight startupRecoverySettled=$startupPendingRecoverySettled")
  try{
   if(locationRequestEventIds.contains(id))return
   if(activeLocationEventId!=null){
    if(activeLocationEventId==id)return
    markAttention(id,intent,"another_location_request_active");return
   }
   if(checkSelfPermission(android.Manifest.permission.ACCESS_FINE_LOCATION)!=android.content.pm.PackageManager.PERMISSION_GRANTED&&
      checkSelfPermission(android.Manifest.permission.ACCESS_COARSE_LOCATION)!=android.content.pm.PackageManager.PERMISSION_GRANTED){
    markAttention(id,intent,"permission_denied");return
   }
   locationRequestEventIds.add(id)
   activeLocationEventId=id
   gpsCoordinator.acquire(id,command.optString("transitionAt"),{location->
    activeLocationEventId=null
    locationRequestEventIds.remove(id)
    complete(id,command,intent,location)
   },{reason->
    activeLocationEventId=null
    locationRequestEventIds.remove(id)
    markAttention(id,intent,reason)
   })
  }catch(error:Exception){
   activeLocationEventId=null
   locationRequestEventIds.remove(id)
   markAttention(id,intent,"location_unavailable")
  }
 }
 private fun elapsedInterval():String{
  val start=intervalStartedAt?.let{runCatching{java.time.Instant.parse(it).toEpochMilli()}.getOrNull()}?:return "00:00:00"
  val seconds=((System.currentTimeMillis()-start)/1000).coerceAtLeast(0)
  return "%02d:%02d:%02d".format(seconds/3600,(seconds%3600)/60,seconds%60)
 }
 private fun markAttention(id:String,intent:JSONObject,reason:String){
  if(Looper.myLooper()==Looper.getMainLooper())locationRequestEventIds.remove(id)
  else main.post{locationRequestEventIds.remove(id)}
  val transitionAt=intent.optJSONObject("command")?.optString("transitionAt").orEmpty()
  val effectiveReason=if(!workflow.isRecoveryWindowOpen(transitionAt))"gps_recovery_window_expired" else reason
  submitServiceWork{
   try{
    NativeStartupRecovery.ensure(db)
    startupRecoveryReady=true
    startupRecoveryFailed=false
    workflow.markNeedsAttention(id,effectiveReason)
   }catch(_:Exception){
    startupRecoveryReady=false
    startupRecoveryFailed=true
   }
   main.post{transitionInFlight=false;refresh("Action retained · "+effectiveReason)}
  }
 }
 private fun complete(id:String,command:JSONObject,intent:JSONObject,location:Location){
  submitServiceWork{
   try{
    val gps=JSONObject().put("latitude",location.latitude).put("longitude",location.longitude)
     .put("horizontalAccuracyM",location.accuracy.toDouble()).put("fixAt",java.time.Instant.ofEpochMilli(location.time).toString())
     .put("provider",location.provider?:"android")
    NativeStartupRecovery.ensure(db)
    workflow.complete(id,gps)
    if(databaseNameForService==null)TimelineEnrichmentScheduler.schedule(this, appendAfterCurrent = true)
    main.post{transitionInFlight=false;refresh("Recorded · "+command.optString("eventType").replace("_"," "));recoverPendingFinancialContinuation()}
   }catch(e:Exception){markAttention(id,intent,e.message?:"commit_failed")}
  }
 }
 override fun onDestroy(){
  check(Looper.myLooper()==Looper.getMainLooper()){ "service_destroy_must_run_on_main_thread" }
  serviceDestroyed=true;android.util.Log.i("DriverOverlayService", "service_destroyed instance=${System.identityHashCode(this)} source=${System.identityHashCode(locationSource)}")
  main.removeCallbacks(timerPulse)
  gpsCoordinator.releaseAll()
  activeLocationEventId=null
  locationRequestEventIds.clear()
  databaseObserver?.let{db.invalidationTracker.removeObserver(it)};databaseObserver=null
  presentation.removePanel();executor.shutdown()
  if(Build.VERSION.SDK_INT>=24)stopForeground(STOP_FOREGROUND_REMOVE)else stopForeground(true)
  super.onDestroy()
 }
}
