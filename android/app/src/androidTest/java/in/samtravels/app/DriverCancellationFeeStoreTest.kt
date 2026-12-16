package `in`.samtravels.app

import android.content.Context
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class DriverCancellationFeeStoreTest {
    private val db=Room.inMemoryDatabaseBuilder(
        ApplicationProvider.getApplicationContext<Context>(),LocalDatabase::class.java,
    ).allowMainThreadQueries().build()

    @After fun closeDatabase()=db.close()

    private fun gps()=JSONObject().put("latitude",19.076).put("longitude",72.8777)
        .put("horizontalAccuracyM",8.0).put("fixAt",java.time.Instant.now().toString()).put("provider","android-test")

    private fun v2Command(id:String,event:String,prior:String,revision:Int,at:String)=JSONObject()
        .put("schemaVersion",1).put("workflowVersion",2).put("commandId",id).put("eventId",id)
        .put("eventType",event).put("originSurface","native_overlay").put("transitionAt",at)
        .put("expectedPriorState",prior).put("expectedRevision",revision).put("idempotencyKey",id)

    @Test fun pendingCancellationFeeAndDraftSurviveDatabaseReopen() {
        val context=ApplicationProvider.getApplicationContext<Context>()
        val name="cancellation-fee-reopen-test.db"
        context.deleteDatabase(name)
        try {
            val first=Room.databaseBuilder(context,LocalDatabase::class.java,name)
                .allowMainThreadQueries().build()
            val tripContext = JSONObject()
                .put("schemaVersion", 1)
                .put("shiftId", "test-shift")
                .put("driverId", "test-driver")
                .put("assignmentId", "test-assignment")
                .put("vehicleId", "feature:vehicle:test")
                .put("operationalDate", "2026-11-14")
            DriverCancellationFeeStore.createPendingObligation(
                first, "reopen-trip", "reopen-cancel-event", java.time.Instant.now().toString(), tripContext,
            )
            DriverCancellationFeeStore.ensureCancellationFeeDraft(first,"reopen-trip")
            DriverCancellationFeeStore.updateCancellationFeeDraft(first,"reopen-trip",0L)
            first.close()

            val reopened=Room.databaseBuilder(context,LocalDatabase::class.java,name)
                .allowMainThreadQueries().build()
            try {
                val obligation=DriverCancellationFeeStore.pendingObligation(reopened)
                    ?: error("cancellation_fee_obligation_not_recovered")
                assertEquals("pending",obligation.getJSONObject("data").getString("status"))
                val draft=DriverCancellationFeeStore.ensureCancellationFeeDraft(reopened,"reopen-trip")
                assertEquals(0L,draft.getJSONObject("values").getLong("cancellationFeePaise"))
                assertEquals("in_progress",draft.getString("status"))
            } finally { reopened.close() }
        } finally { context.deleteDatabase(name) }
    }

    @Test fun cancellationRequiresZeroValidFeeBeforeShiftCanEnd() {
        val now=java.time.Instant.now().toString()
        val context=JSONObject().put("schemaVersion",1).put("driverId","driver-1")
            .put("assignmentId","assignment-1").put("vehicleId","feature:vehicle:vehicle-1")
        val state=JSONObject().put("schemaVersion",1).put("revision",1).put("state","shift_active")
            .put("shiftStartedAt",now).put("shiftStartOdometerKm",100).put("lastConfirmedOdometerKm",100).put("shiftId","shift-1").put("shiftContext",context)
        db.records().put(StoredRecord("driver-state",JSONObject().put("value",state).toString(),1,now))
        DriverWorkflowIdentityTestFixtures.seed(db, "driver-1")
        val selected=JSONObject().put("id","work:selected-driver").put("schemaVersion",1)
            .put("createdAt",now).put("updatedAt",now).put("source","android").put("revision",1)
            .put("data",JSONObject().put("schemaVersion",1).put("driverId","driver-1").put("lockedShiftId","shift-1"))
        db.records().put(StoredRecord("work:selected-driver",selected.toString(),1,now))

        val create=v2Command("trip-1","trip_create","shift_active",1,java.time.Instant.now().toString())
        DriverWorkflowStore.queue(db,create)
        DriverWorkflowStore.complete(db,"trip-1",gps())
        val cancel=v2Command("cancel-1","cancel_ride","going_to_pickup",2,java.time.Instant.now().toString())
        DriverWorkflowStore.queue(db,cancel)
        DriverWorkflowStore.complete(db,"cancel-1",gps())

        val obligation=JSONObject(db.records().get("work:trip-financial-obligation:trip-1")!!.json)
        assertEquals("pending",obligation.getJSONObject("data").getString("status"))
        assertFalse(obligation.getJSONObject("data").has("toll"))
        assertFalse(obligation.getJSONObject("data").has("parking"))

        val end=v2Command("shift-end-1","shift_end","shift_active",3,java.time.Instant.now().toString())
            .put("odometer",JSONObject().put("schemaVersion",1).put("readingKm",100).put("businessKm",0))
        assertEquals("trip_cancellation_fee_required",
            runCatching { DriverWorkflowStore.queue(db,end) }.exceptionOrNull()?.message)

        DriverCancellationFeeStore.ensureCancellationFeeDraft(db,"trip-1")
        DriverCancellationFeeStore.updateCancellationFeeDraft(db,"trip-1",0L)
        val saved=DriverCancellationFeeStore.submitCancellationFee(db,"trip-1",0L)
        assertEquals("submitted",saved.getJSONObject("data").getString("status"))
        assertEquals(0L,saved.getJSONObject("data").getLong("feePaise"))
        assertEquals("driver-1", saved.getJSONObject("createdBy").getString("driverId"))
        assertEquals("driver-1", saved.getJSONObject("updatedBy").getString("driverId"))
        assertEquals("submitted",JSONObject(db.records().get(
            "__sam_travels_form_working_copy__:work.trip-cancellation-fee:trip-1")!!.json)
            .getJSONObject("data").getString("status"))
        val continuation=JSONObject(db.records().get("work:trip-financial-continuation:trip-1")!!.json)
            .getJSONObject("data")
        assertEquals("pending",continuation.getString("status"))
        assertEquals("cancellation_fee",continuation.getString("sourceKind"))
        assertEquals("cancel-1",continuation.getString("sourceEventId"))

        DriverWorkflowStore.queue(db,end)
        val ended=DriverWorkflowStore.complete(db,"shift-end-1",gps())
        assertEquals("idle",ended.getString("state"))
    }

    @Test fun cancellationFeeAndContinuationAreOneRoomTransaction() {
        val now=java.time.Instant.now().toString()
        DriverWorkflowIdentityTestFixtures.seed(db,"atomic-fee-driver","atomic-fee-person")
        DriverCancellationFeeStore.createPendingObligation(db,"atomic-fee-trip","atomic-cancel-event",now,
            JSONObject().put("schemaVersion",1).put("shiftId","shift-1").put("driverId","atomic-fee-driver")
                .put("assignmentId","assignment-1").put("vehicleId","feature:vehicle:vehicle-1").put("operationalDate","2026-12-02"))
        DriverCancellationFeeStore.ensureCancellationFeeDraft(db,"atomic-fee-trip")
        DriverCancellationFeeStore.updateCancellationFeeDraft(db,"atomic-fee-trip",500L)
        val continuationId="work:trip-financial-continuation:atomic-fee-trip"
        val conflicting=JSONObject().put("id",continuationId).put("schemaVersion",1).put("createdAt",now)
            .put("updatedAt",now).put("source","android").put("revision",1)
            .put("data",JSONObject().put("schemaVersion",1).put("kind","trip_financial_continuation")
                .put("continuationId",continuationId).put("tripId","atomic-fee-trip"))
        db.records().put(StoredRecord(continuationId,conflicting.toString(),1,now))
        assertEquals("trip_financial_continuation_already_exists",
            runCatching { DriverCancellationFeeStore.submitCancellationFee(db,"atomic-fee-trip",500L) }.exceptionOrNull()?.message)
        val obligation=JSONObject(db.records().get("work:trip-financial-obligation:atomic-fee-trip")!!.json).getJSONObject("data")
        val draft=JSONObject(db.records().get("__sam_travels_form_working_copy__:work.trip-cancellation-fee:atomic-fee-trip")!!.json).getJSONObject("data")
        assertEquals("pending",obligation.getString("status"))
        assertEquals("in_progress",draft.getString("status"))
        assertFalse(obligation.has("feePaise"))
    }

    @Test fun submittedFinancialContinuationCommitsOneRealTripCreateAndAcknowledgesAtomically() {
        val now=java.time.Instant.now().toString()
        DriverWorkflowIdentityTestFixtures.seed(db,"continuation-driver","continuation-person")
        val shiftContext=JSONObject().put("schemaVersion",1).put("driverId","continuation-driver")
            .put("assignmentId","continuation-assignment").put("vehicleId","feature:vehicle:continuation-vehicle")
        val tripContext=JSONObject().put("schemaVersion",1).put("shiftId","continuation-shift")
            .put("driverId","continuation-driver").put("assignmentId","continuation-assignment")
            .put("vehicleId","feature:vehicle:continuation-vehicle").put("operationalDate","2026-12-02")
        val state=JSONObject().put("schemaVersion",1).put("revision",5).put("state","shift_active")
            .put("shiftId","continuation-shift").put("shiftStartedAt",now).put("shiftStartOdometerKm",100)
            .put("lastConfirmedOdometerKm",100).put("shiftContext",shiftContext)
        db.records().put(StoredRecord("driver-state",JSONObject().put("value",state).toString(),1,now))
        DriverCancellationFeeStore.createPendingCompletedRideObligation(db,"continuation-source-trip","continuation-end-event",now,tripContext)
        DriverCancellationFeeStore.ensureCompletedTripFinancialDraft(db,"continuation-source-trip")
        val values=JSONObject().put("farePaise",12500L)
        DriverCancellationFeeStore.updateCompletedTripFinancialDraft(db,"continuation-source-trip",values)
        DriverCancellationFeeStore.submitCompletedTripFinancials(db,"continuation-source-trip",values)
        val continuationId="work:trip-financial-continuation:continuation-source-trip"
        val engine=DriverWorkflowEngine(db)
        val prepared=engine.queueOverlayTripTransition("trip_create")
        val command=prepared.getJSONObject("command")
        val intent=prepared.getJSONObject("intent")
        val eventId=command.getString("eventId")
        val transitionAt=command.getString("transitionAt")
        assertEquals("trip_create",command.getString("eventType"))
        assertEquals("pending_location",intent.getString("status"))
        assertEquals("attempting",JSONObject(db.records().get(continuationId)!!.json)
            .getJSONObject("data").getString("status"))
        val resumed=engine.queueOverlayTripTransition("trip_create")
        assertEquals("Explicit retry must retain the same continuation attempt",eventId,
            resumed.getJSONObject("command").getString("eventId"))
        assertEquals(1,DriverWorkflowStore.listIntents(db).count{it.optJSONObject("command")?.optString("eventId")==eventId})
        val gps=JSONObject().put("latitude",19.076).put("longitude",72.8777)
            .put("horizontalAccuracyM",8.0).put("fixAt",transitionAt).put("provider","continuation-room-test")
        val committed=engine.complete(eventId,gps)
        assertEquals("going_to_pickup",committed.getString("state"))
        assertEquals(eventId,committed.getString("activeTripId"))
        val acknowledged=JSONObject(db.records().get(continuationId)!!.json).getJSONObject("data")
        assertEquals("completed",acknowledged.getString("status"))
        assertEquals(eventId,acknowledged.getString("completedEventId"))
        assertEquals(1,DriverWorkflowStore.listEvents(db).count{it.optString("eventId")==eventId})
        val replay=engine.complete(eventId,gps)
        assertEquals("going_to_pickup",replay.getString("state"))
        assertEquals(1,DriverWorkflowStore.listEvents(db).count{it.optString("eventId")==eventId})
    }

    @Test fun endRideCreatesCompletedTripFinancialObligation() {
        val now=java.time.Instant.now().toString()
        DriverWorkflowIdentityTestFixtures.seed(db, "driver-1", "person-1")
        val context=JSONObject().put("schemaVersion",1).put("driverId","driver-1")
            .put("assignmentId","assignment-1").put("vehicleId","feature:vehicle:vehicle-1")
        val state=JSONObject().put("schemaVersion",1).put("revision",1).put("state","shift_active")
            .put("shiftStartedAt",now).put("shiftId","shift-1").put("shiftContext",context)
        db.records().put(StoredRecord("driver-state",JSONObject().put("value",state).toString(),1,now))
        val selected=JSONObject().put("id","work:selected-driver").put("schemaVersion",1)
            .put("createdAt",now).put("updatedAt",now).put("source","android").put("revision",1)
            .put("data",JSONObject().put("schemaVersion",1).put("driverId","driver-1").put("lockedShiftId","shift-1"))
        db.records().put(StoredRecord("work:selected-driver",selected.toString(),1,now))

        val create=v2Command("fare-trip-1","trip_create","shift_active",1,java.time.Instant.now().toString())
        DriverWorkflowStore.queue(db,create)
        DriverWorkflowStore.complete(db,"fare-trip-1",gps())
        val start=v2Command("fare-start-1","start_ride","going_to_pickup",2,java.time.Instant.now().toString())
        DriverWorkflowStore.queue(db,start)
        DriverWorkflowStore.complete(db,"fare-start-1",gps())
        val end=v2Command("fare-end-1","end_ride","trip_active",3,java.time.Instant.now().toString())
        DriverWorkflowStore.queue(db,end)
        val completed=DriverWorkflowStore.complete(db,"fare-end-1",gps())
        assertEquals("shift_active",completed.getString("state"))

        val obligation=JSONObject(db.records().get("work:trip-financial-obligation:fare-trip-1")!!.json)
            .getJSONObject("data")
        assertEquals("completed_ride_financials",obligation.getString("kind"))
        assertEquals("pending",obligation.getString("status"))
        assertEquals("fare-end-1",obligation.getString("endRideEventId"))
        assertFalse(obligation.has("tollPaise"))
        assertFalse(obligation.has("parkingPaise"))
    }


    @Test fun cancellationFeeSubmissionSideRecordFailuresRollbackAcrossRoomReopen() {
        val context = ApplicationProvider.getApplicationContext<Context>()
        data class FailureBoundary(val name: String, val trigger: String)
        val boundaries = listOf(
            FailureBoundary(
                "obligation",
                "CREATE TRIGGER fail_fee_obligation BEFORE INSERT ON records WHEN NEW.id = 'work:trip-financial-obligation:fee-atomic-trip' BEGIN SELECT RAISE(ABORT, 'injected_fee_obligation_failure'); END",
            ),
            FailureBoundary(
                "draft",
                "CREATE TRIGGER fail_fee_draft BEFORE INSERT ON records WHEN NEW.id = '__sam_travels_form_working_copy__:work.trip-cancellation-fee:fee-atomic-trip' BEGIN SELECT RAISE(ABORT, 'injected_fee_draft_failure'); END",
            ),
            FailureBoundary(
                "continuation",
                "CREATE TRIGGER fail_fee_continuation BEFORE INSERT ON records WHEN NEW.id = 'work:trip-financial-continuation:fee-atomic-trip' BEGIN SELECT RAISE(ABORT, 'injected_fee_continuation_failure'); END",
            ),
        )
        boundaries.forEachIndexed { index, boundary ->
            val databaseName = "cancellation-fee-atomic-failure-$index.db"
            context.deleteDatabase(databaseName)
            val builder = Room.databaseBuilder(context, LocalDatabase::class.java, databaseName)
                .allowMainThreadQueries()
            var database = builder.build()
            val now = java.time.Instant.now().toString()
            try {
                DriverWorkflowIdentityTestFixtures.seed(database, "fee-atomic-driver-$index", "fee-atomic-person-$index")
                val tripContext = JSONObject().put("schemaVersion", 1)
                    .put("shiftId", "fee-atomic-shift").put("driverId", "fee-atomic-driver-$index")
                    .put("assignmentId", "fee-atomic-assignment").put("vehicleId", "feature:vehicle:fee-atomic")
                    .put("operationalDate", "2026-12-07")
                DriverCancellationFeeStore.createPendingObligation(
                    database, "fee-atomic-trip", "fee-atomic-cancel-event", now, tripContext,
                )
                DriverCancellationFeeStore.ensureCancellationFeeDraft(database, "fee-atomic-trip")
                DriverCancellationFeeStore.updateCancellationFeeDraft(database, "fee-atomic-trip", 500L)
                database.openHelper.writableDatabase.execSQL(boundary.trigger)

                val failure = runCatching {
                    DriverCancellationFeeStore.submitCancellationFee(database, "fee-atomic-trip", 500L)
                }.exceptionOrNull()
                assertTrue("${boundary.name} write must fail", failure != null)
                database.openHelper.writableDatabase.execSQL("DROP TRIGGER fail_fee_${boundary.name}")

                fun assertSubmissionRolledBack() {
                    val obligation = JSONObject(database.records().get("work:trip-financial-obligation:fee-atomic-trip")!!.json)
                        .getJSONObject("data")
                    val draft = JSONObject(database.records().get(
                        "__sam_travels_form_working_copy__:work.trip-cancellation-fee:fee-atomic-trip",
                    )!!.json).getJSONObject("data")
                    assertEquals("pending", obligation.getString("status"))
                    assertFalse(obligation.has("feePaise"))
                    assertEquals("in_progress", draft.getString("status"))
                    assertEquals(500L, draft.getJSONObject("values").getLong("cancellationFeePaise"))
                    assertEquals(0, database.records().list().count {
                        it.id == "work:trip-financial-continuation:fee-atomic-trip"
                    })
                }
                assertSubmissionRolledBack()
                database.close()
                database = builder.build()
                assertSubmissionRolledBack()
            } finally {
                database.close()
                context.deleteDatabase(databaseName)
            }
        }
    }

}
