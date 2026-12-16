package `in`.samtravels.app

import android.content.Context
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class CompletedTripFinancialStoreTest {
 @Test fun completedRideCreatesRecoverableFareObligationAndWorkingCopy() {
  val db=Room.inMemoryDatabaseBuilder(ApplicationProvider.getApplicationContext<Context>(),LocalDatabase::class.java).allowMainThreadQueries().build()
  try {
   val now=java.time.Instant.now().toString()
   DriverCancellationFeeStore.createPendingCompletedRideObligation(db,"trip-fare-1","end-ride-1",now,JSONObject().put("shiftId","shift-1"))
   val obligation=DriverCancellationFeeStore.pendingCompletedRideFinancialObligations(db).single()
   assertEquals("completed_ride_financials",obligation.getJSONObject("data").getString("kind"))
   assertEquals("pending",obligation.getJSONObject("data").getString("status"))
   val draft=DriverCancellationFeeStore.ensureCompletedTripFinancialDraft(db,"trip-fare-1")
   assertEquals("work.trip-completed-financials",draft.getString("formId"))
   assertEquals("in_progress",draft.getString("status"))
   assertTrue(!draft.getJSONObject("values").has("farePaise"))
  } finally { db.close() }
 }

 @Test fun fareZeroIsValidAndPayerWithoutAmountIsRejected() {
  val db=Room.inMemoryDatabaseBuilder(ApplicationProvider.getApplicationContext<Context>(),LocalDatabase::class.java).allowMainThreadQueries().build()
  try {
   val now=java.time.Instant.now().toString()
   DriverCancellationFeeStore.createPendingCompletedRideObligation(db,"trip-fare-2","end-ride-2",now,null)
   DriverCancellationFeeStore.ensureCompletedTripFinancialDraft(db,"trip-fare-2")
   val zero=JSONObject().put("farePaise",0L)
   DriverCancellationFeeStore.updateCompletedTripFinancialDraft(db,"trip-fare-2",zero)
   DriverWorkflowIdentityTestFixtures.seed(db,"driver-fare-2")
   val submitted=DriverCancellationFeeStore.submitCompletedTripFinancials(db,"trip-fare-2",zero)
   assertEquals("submitted",submitted.getJSONObject("data").getString("status"))
   assertEquals("driver-fare-2",submitted.getJSONObject("createdBy").getString("driverId"))
   assertEquals("driver-fare-2",submitted.getJSONObject("updatedBy").getString("driverId"))
   val continuation=JSONObject(db.records().get("work:trip-financial-continuation:trip-fare-2")!!.json).getJSONObject("data")
   assertEquals("pending",continuation.getString("status"))
   assertEquals("completed_ride_financials",continuation.getString("sourceKind"))
   assertEquals("end-ride-2",continuation.getString("sourceEventId"))
   assertTrue(runCatching {
    DriverCancellationFeeStore.updateCompletedTripFinancialDraft(db,"trip-fare-2",JSONObject().put("farePaise",100L).put("tollPayer","driver"))
   }.isFailure)
  } finally { db.close() }
 }


 @Test fun completedFareAndContinuationAreOneRoomTransaction() {
  val db=Room.inMemoryDatabaseBuilder(ApplicationProvider.getApplicationContext<Context>(),LocalDatabase::class.java).allowMainThreadQueries().build()
  try {
   val now=java.time.Instant.now().toString()
   DriverWorkflowIdentityTestFixtures.seed(db,"atomic-fare-driver")
   DriverCancellationFeeStore.createPendingCompletedRideObligation(db,"atomic-fare-trip","atomic-end-event",now,null)
   DriverCancellationFeeStore.ensureCompletedTripFinancialDraft(db,"atomic-fare-trip")
   val values=JSONObject().put("farePaise",7500L)
   DriverCancellationFeeStore.updateCompletedTripFinancialDraft(db,"atomic-fare-trip",values)
   val continuationId="work:trip-financial-continuation:atomic-fare-trip"
   val conflicting=JSONObject().put("id",continuationId).put("schemaVersion",1).put("createdAt",now)
    .put("updatedAt",now).put("source","android").put("revision",1)
    .put("data",JSONObject().put("schemaVersion",1).put("kind","trip_financial_continuation")
     .put("continuationId",continuationId).put("tripId","atomic-fare-trip"))
   db.records().put(StoredRecord(continuationId,conflicting.toString(),1,now))
   assertTrue(runCatching { DriverCancellationFeeStore.submitCompletedTripFinancials(db,"atomic-fare-trip",values) }.isFailure)
   val obligation=JSONObject(db.records().get("work:trip-financial-obligation:atomic-fare-trip")!!.json).getJSONObject("data")
   val draft=JSONObject(db.records().get("__sam_travels_form_working_copy__:work.trip-completed-financials:atomic-fare-trip")!!.json).getJSONObject("data")
   assertEquals("pending",obligation.getString("status"))
   assertEquals("in_progress",draft.getString("status"))
   assertFalse(obligation.has("farePaise"))
  } finally { db.close() }
 }

 @Test fun completedSubmissionPreservesOriginalCreatorAndRecordsDriverUpdater() {
  val db=Room.inMemoryDatabaseBuilder(ApplicationProvider.getApplicationContext<Context>(),LocalDatabase::class.java).allowMainThreadQueries().build()
  try {
   val now=java.time.Instant.now().toString()
   DriverWorkflowIdentityTestFixtures.seed(db,"driver-provenance")
   DriverCancellationFeeStore.createPendingCompletedRideObligation(db,"trip-provenance","end-provenance",now,null)
   val id="work:trip-financial-obligation:trip-provenance"
   val row=db.records().get(id)!!
   val envelope=JSONObject(row.json).put("createdBy",JSONObject().put("personId","person-original").put("role","admin"))
   db.records().put(StoredRecord(id,envelope.toString(),row.schemaVersion,row.updatedAt))
   DriverCancellationFeeStore.ensureCompletedTripFinancialDraft(db,"trip-provenance")
   DriverCancellationFeeStore.updateCompletedTripFinancialDraft(db,"trip-provenance",JSONObject().put("farePaise",5000L))
   val submitted=DriverCancellationFeeStore.submitCompletedTripFinancials(db,"trip-provenance",JSONObject().put("farePaise",5000L))
   assertEquals("person-original",submitted.getJSONObject("createdBy").getString("personId"))
   assertEquals("driver-provenance",submitted.getJSONObject("updatedBy").getString("driverId"))
  } finally { db.close() }
 }

 @Test fun completedRideObligationAndDraftSurvivePersistentRoomReopen() {
  val context=ApplicationProvider.getApplicationContext<Context>()
  val name="completed-trip-financial-reopen.db"
  context.deleteDatabase(name)
  try {
   val first=Room.databaseBuilder(context,LocalDatabase::class.java,name).allowMainThreadQueries().build()
   val now=java.time.Instant.now().toString()
   DriverCancellationFeeStore.createPendingCompletedRideObligation(first,"reopen-fare-trip","reopen-end-event",now,null)
   DriverCancellationFeeStore.ensureCompletedTripFinancialDraft(first,"reopen-fare-trip")
   DriverCancellationFeeStore.updateCompletedTripFinancialDraft(first,"reopen-fare-trip",JSONObject().put("farePaise",0L))
   first.close()
   val reopened=Room.databaseBuilder(context,LocalDatabase::class.java,name).allowMainThreadQueries().build()
   try {
    val obligation=DriverCancellationFeeStore.pendingCompletedRideFinancialObligations(reopened).single()
    assertEquals("reopen-fare-trip",obligation.getJSONObject("data").getString("tripId"))
    val draft=DriverCancellationFeeStore.ensureCompletedTripFinancialDraft(reopened,"reopen-fare-trip")
    assertEquals(0L,draft.getJSONObject("values").getLong("farePaise"))
    assertEquals("in_progress",draft.getString("status"))
   } finally { reopened.close() }
  } finally { context.deleteDatabase(name) }
 }

 @Test fun completedRideObligationAndDraftSurviveNativeBackupRestore() {
  val db=Room.inMemoryDatabaseBuilder(ApplicationProvider.getApplicationContext<Context>(),LocalDatabase::class.java).allowMainThreadQueries().build()
  try {
   val now=java.time.Instant.now().toString()
   DriverCancellationFeeStore.createPendingCompletedRideObligation(db,"backup-fare-trip","backup-end-event",now,null)
   DriverCancellationFeeStore.ensureCompletedTripFinancialDraft(db,"backup-fare-trip")
   DriverCancellationFeeStore.updateCompletedTripFinancialDraft(db,"backup-fare-trip",JSONObject().put("farePaise",0L))
   val snapshot=NativeBackupCoverage.exportBusinessRecords(db){false}
   val ids=(0 until snapshot.length()).map{snapshot.getJSONObject(it).getString("id")}
   assertTrue(ids.contains("work:trip-financial-obligation:backup-fare-trip"))
   assertTrue(ids.contains("__sam_travels_form_working_copy__:work.trip-completed-financials:backup-fare-trip"))
   db.runInTransaction { NativeBackupCoverage.replaceBusinessRecords(db,JSONArray()) }
   db.runInTransaction { NativeBackupCoverage.replaceBusinessRecords(db,snapshot) }
   assertEquals("pending",DriverCancellationFeeStore.pendingCompletedRideFinancialObligations(db).single().getJSONObject("data").getString("status"))
   assertEquals(0L,DriverCancellationFeeStore.ensureCompletedTripFinancialDraft(db,"backup-fare-trip").getJSONObject("values").getLong("farePaise"))
  } finally { db.close() }
 }
 @Test fun nativeOverlayAndAndroidWebViewRoomClientsObserveTheSameFinancialRecords() {
  val context=ApplicationProvider.getApplicationContext<Context>()
  val name="completed-trip-paired-surfaces.db"
  context.deleteDatabase(name)
  val webView=Room.databaseBuilder(context,LocalDatabase::class.java,name).enableMultiInstanceInvalidation().allowMainThreadQueries().build()
  val overlay=Room.databaseBuilder(context,LocalDatabase::class.java,name).enableMultiInstanceInvalidation().allowMainThreadQueries().build()
  val phase=java.util.concurrent.atomic.AtomicInteger(0)
  val observerReady=java.util.concurrent.CountDownLatch(1)
  val observerRemovalSettled=java.util.concurrent.CountDownLatch(1)
  val crossInstanceInvalidated=java.util.concurrent.CountDownLatch(1)
  val reverseDirectionReady=java.util.concurrent.CountDownLatch(1)
  val observer=object:androidx.room.InvalidationTracker.Observer("records") {
   override fun onInvalidated(tables:Set<String>) {
    when(phase.get()) {
     0 -> observerReady.countDown()
     1 -> observerRemovalSettled.countDown()
     else -> crossInstanceInvalidated.countDown()
    }
   }
  }
  val overlayHandshakeObserver=object:androidx.room.InvalidationTracker.Observer("records") {
   override fun onInvalidated(tables:Set<String>) { reverseDirectionReady.countDown() }
  }
  // Open both persistent clients before registering observers. Room binds its
  // multi-instance service asynchronously, so a local observer callback alone
  // does not prove that both clients have registered with that service.
  webView.openHelper.writableDatabase
  overlay.openHelper.writableDatabase
  webView.invalidationTracker.addObserver(observer)
  overlay.invalidationTracker.addObserver(overlayHandshakeObserver)
  try {
   val now=java.time.Instant.now().toString()
   // Handshake WebView -> overlay before testing the opposite direction. Retry
   // distinct commits while Room finishes binding/registering both clients.
   var reverseDirectionRegistered=false
   for (attempt in 0 until 40) {
    val handshakeId="test:room-invalidation-handshake-$attempt"
    val handshake=JSONObject().put("id",handshakeId).put("schemaVersion",1)
     .put("createdAt",now).put("updatedAt",now).put("source","test").put("revision",1)
     .put("data",JSONObject().put("attempt",attempt))
    webView.records().put(StoredRecord(handshakeId,handshake.toString(),1,now))
    if (reverseDirectionReady.await(250,java.util.concurrent.TimeUnit.MILLISECONDS)) {
     reverseDirectionRegistered=true
     break
    }
   }
   assertTrue("Room multi-instance clients must register and deliver WebView-to-overlay invalidation",reverseDirectionRegistered)
   val readyId="test:room-invalidation-observer-ready"
   val readyEnvelope=JSONObject().put("id",readyId).put("schemaVersion",1)
    .put("createdAt",now).put("updatedAt",now).put("source","test").put("revision",1)
    .put("data",JSONObject().put("ready",true))
   webView.records().put(StoredRecord(readyId,readyEnvelope.toString(),1,now))
   assertTrue("WebView Room observer must be active before the cross-client write",observerReady.await(5,java.util.concurrent.TimeUnit.SECONDS))
   phase.set(1)
   webView.records().remove(readyId)
   assertTrue("WebView Room observer must settle its local cleanup before cross-client writes",observerRemovalSettled.await(5,java.util.concurrent.TimeUnit.SECONDS))
   phase.set(2)
   DriverCancellationFeeStore.createPendingCompletedRideObligation(overlay,"paired-surface-trip","paired-end-event",now,null)
   DriverCancellationFeeStore.ensureCompletedTripFinancialDraft(overlay,"paired-surface-trip")
   DriverCancellationFeeStore.updateCompletedTripFinancialDraft(overlay,"paired-surface-trip",JSONObject().put("farePaise",12345L))
   val obligationId="work:trip-financial-obligation:paired-surface-trip"
   val draftId="__sam_travels_form_working_copy__:work.trip-completed-financials:paired-surface-trip"
   assertEquals("completed_ride_financials",JSONObject(webView.records().get(obligationId)!!.json)
    .getJSONObject("data").getString("kind"))
   val draftEnvelope=JSONObject(webView.records().get(draftId)!!.json)
   val operationId=draftEnvelope.getJSONObject("data").getString("operationId")
   assertTrue("The shared working copy must carry a stable operation identity",operationId.isNotBlank())
   assertEquals(12345L,draftEnvelope.getJSONObject("data").getJSONObject("values").getLong("farePaise"))
   assertTrue("Room multi-instance invalidation should notify the WebView-side client",crossInstanceInvalidated.await(10,java.util.concurrent.TimeUnit.SECONDS))

   // Simulate the WebView RoomRecordRepository committing its generic working-copy envelope.
   val copy=draftEnvelope.getJSONObject("data")
   val values=copy.getJSONObject("values").put("farePaise",23456L)
   copy.put("values",values).put("revision",copy.getInt("revision")+1).put("updatedAt",now)
   draftEnvelope.put("data",copy).put("revision",draftEnvelope.getInt("revision")+1).put("updatedAt",now)
   webView.records().put(StoredRecord(draftId,draftEnvelope.toString(),1,now))
   val recovered=DriverCancellationFeeStore.ensureCompletedTripFinancialDraft(overlay,"paired-surface-trip")
   assertEquals(23456L,recovered.getJSONObject("values").getLong("farePaise"))
   assertEquals("WebView edits must preserve the original operation identity",operationId,recovered.getString("operationId"))
   assertEquals(2,recovered.getInt("revision"))
  } finally {
   overlay.invalidationTracker.removeObserver(overlayHandshakeObserver)
   webView.invalidationTracker.removeObserver(observer)
   overlay.close()
   webView.close()
   context.deleteDatabase(name)
  }
 }


 @Test fun staleOverlaySubmissionCannotOverwriteNewerWebViewDraft() {
  val context=ApplicationProvider.getApplicationContext<Context>()
  val name="completed-trip-stale-cross-surface.db"
  context.deleteDatabase(name)
  val webView=Room.databaseBuilder(context,LocalDatabase::class.java,name).enableMultiInstanceInvalidation().allowMainThreadQueries().build()
  val overlay=Room.databaseBuilder(context,LocalDatabase::class.java,name).enableMultiInstanceInvalidation().allowMainThreadQueries().build()
  try {
   val now=java.time.Instant.now().toString()
   val tripId="stale-cross-surface-trip"
   DriverCancellationFeeStore.createPendingCompletedRideObligation(overlay,tripId,"stale-cross-surface-end",now,null)
   DriverCancellationFeeStore.ensureCompletedTripFinancialDraft(overlay,tripId)
   val overlayValues=JSONObject().put("farePaise",12345L)
   DriverCancellationFeeStore.updateCompletedTripFinancialDraft(overlay,tripId,overlayValues)
   val operationId=JSONObject(overlay.records().get("__sam_travels_form_working_copy__:work.trip-completed-financials:$tripId")!!.json)
    .getJSONObject("data").getString("operationId")
   DriverWorkflowIdentityTestFixtures.seed(overlay,"driver-stale","person-stale")

   // The WebView client edits the same durable working copy after the overlay read.
   val webViewValues=JSONObject().put("farePaise",23456L)
   DriverCancellationFeeStore.updateCompletedTripFinancialDraft(webView,tripId,webViewValues)

   assertTrue("A stale overlay submission must not replace the newer WebView draft",
    runCatching { DriverCancellationFeeStore.submitCompletedTripFinancials(overlay,tripId,overlayValues) }.isFailure)
   val submitted=DriverCancellationFeeStore.submitCompletedTripFinancials(webView,tripId,webViewValues)
   assertEquals("submitted",submitted.getJSONObject("data").getString("status"))
   assertEquals(23456L,submitted.getJSONObject("data").getLong("farePaise"))
   val persisted=JSONObject(webView.records().get("work:trip-financial-obligation:$tripId")!!.json)
    .getJSONObject("data")
   assertEquals("submitted",persisted.getString("status"))
   assertEquals(23456L,persisted.getLong("farePaise"))
   assertEquals("The submitted obligation must retain the shared working-copy operation identity",
    operationId,persisted.getString("operationId"))
  } finally {
   overlay.close()
   webView.close()
   context.deleteDatabase(name)
  }
 }

 @Test fun nativeFareAndCancellationDraftReadsRejectMissingOperationIdentity() {
  val db=Room.inMemoryDatabaseBuilder(ApplicationProvider.getApplicationContext<Context>(),LocalDatabase::class.java)
   .allowMainThreadQueries().build()
  try {
   val now=java.time.Instant.now().toString()
   val fareTrip="invalid-fare-operation"
   DriverCancellationFeeStore.createPendingCompletedRideObligation(db,fareTrip,"invalid-fare-end",now,null)
   DriverCancellationFeeStore.ensureCompletedTripFinancialDraft(db,fareTrip)
   val fareId="__sam_travels_form_working_copy__:work.trip-completed-financials:$fareTrip"
   val fareRow=db.records().get(fareId)!!
   val fareEnvelope=JSONObject(fareRow.json)
   fareEnvelope.getJSONObject("data").put("operationId","")
   db.records().put(StoredRecord(fareId,fareEnvelope.toString(),fareRow.schemaVersion,fareRow.updatedAt))
   assertEquals("form_working_copy_invalid",
    runCatching { DriverCancellationFeeStore.ensureCompletedTripFinancialDraft(db,fareTrip) }.exceptionOrNull()?.message)

   val feeTrip="invalid-fee-operation"
   DriverCancellationFeeStore.createPendingObligation(db,feeTrip,"invalid-fee-event",now,
    JSONObject().put("shiftId","shift-invalid").put("driverId","driver-invalid")
     .put("assignmentId","assignment-invalid").put("vehicleId","feature:vehicle:invalid")
     .put("operationalDate","2026-12-16"))
   DriverCancellationFeeStore.ensureCancellationFeeDraft(db,feeTrip)
   val feeId="__sam_travels_form_working_copy__:work.trip-cancellation-fee:$feeTrip"
   val feeRow=db.records().get(feeId)!!
   val feeEnvelope=JSONObject(feeRow.json)
   feeEnvelope.getJSONObject("data").put("operationId","")
   db.records().put(StoredRecord(feeId,feeEnvelope.toString(),feeRow.schemaVersion,feeRow.updatedAt))
   assertEquals("form_working_copy_invalid",
    runCatching { DriverCancellationFeeStore.ensureCancellationFeeDraft(db,feeTrip) }.exceptionOrNull()?.message)
  } finally { db.close() }
 }

 @Test fun nativeFareAndCancellationDraftReadsRejectIncompletePendingSubmissionIdentity() {
  val db=Room.inMemoryDatabaseBuilder(ApplicationProvider.getApplicationContext<Context>(),LocalDatabase::class.java)
   .allowMainThreadQueries().build()
  try {
   val now=java.time.Instant.now().toString()
   val fareTrip="invalid-fare-pending"
   DriverCancellationFeeStore.createPendingCompletedRideObligation(db,fareTrip,"invalid-fare-pending-end",now,null)
   DriverCancellationFeeStore.ensureCompletedTripFinancialDraft(db,fareTrip)
   val fareId="__sam_travels_form_working_copy__:work.trip-completed-financials:$fareTrip"
   val fareRow=db.records().get(fareId)!!
   val fareEnvelope=JSONObject(fareRow.json)
   fareEnvelope.getJSONObject("data").put("status","pending")
    .put("submission",JSONObject().put("action","submit").put("submittedAt",now)
     .put("values",JSONObject().put("tripId",fareTrip)))
   db.records().put(StoredRecord(fareId,fareEnvelope.toString(),fareRow.schemaVersion,fareRow.updatedAt))
   assertEquals("form_working_copy_invalid",
    runCatching { DriverCancellationFeeStore.ensureCompletedTripFinancialDraft(db,fareTrip) }.exceptionOrNull()?.message)

   val feeTrip="invalid-fee-pending"
   DriverCancellationFeeStore.createPendingObligation(db,feeTrip,"invalid-fee-pending-event",now,
    JSONObject().put("shiftId","shift-invalid").put("driverId","driver-invalid")
     .put("assignmentId","assignment-invalid").put("vehicleId","feature:vehicle:invalid")
     .put("operationalDate","2026-12-16"))
   DriverCancellationFeeStore.ensureCancellationFeeDraft(db,feeTrip)
   val feeId="__sam_travels_form_working_copy__:work.trip-cancellation-fee:$feeTrip"
   val feeRow=db.records().get(feeId)!!
   val feeEnvelope=JSONObject(feeRow.json)
   feeEnvelope.getJSONObject("data").put("status","pending")
    .put("submission",JSONObject().put("action","submit").put("submittedAt",now)
     .put("values",JSONObject().put("tripId",feeTrip)))
   db.records().put(StoredRecord(feeId,feeEnvelope.toString(),feeRow.schemaVersion,feeRow.updatedAt))
   assertEquals("form_working_copy_invalid",
    runCatching { DriverCancellationFeeStore.ensureCancellationFeeDraft(db,feeTrip) }.exceptionOrNull()?.message)
  } finally { db.close() }
 }

}
