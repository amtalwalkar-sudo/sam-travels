package `in`.samtravels.app

import android.content.Context
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class DriverWorkflowV2Test {
    private val db=Room.inMemoryDatabaseBuilder(
        ApplicationProvider.getApplicationContext<Context>(),LocalDatabase::class.java,
    ).allowMainThreadQueries().build()
    @After fun closeDatabase()=db.close()
    private var gpsSequence = 0
    private fun gps(): JSONObject {
        gpsSequence += 1
        return JSONObject().put("latitude", 19.076 + gpsSequence * 0.0001).put("longitude", 72.8777)
            .put("horizontalAccuracyM", 8)
            .put("fixAt", java.time.Instant.now().plusNanos(gpsSequence.toLong()).toString())
            .put("provider", "android-test-fresh-fix-$gpsSequence")
    }

    @Test fun missingWorkSelectionDoesNotPartiallyCommitShiftStart() {
        val id="missing-selection-v2"
        val command=JSONObject().put("schemaVersion",1).put("workflowVersion",2)
            .put("commandId",id).put("eventId",id).put("eventType","shift_start")
            .put("originSurface","native_overlay").put("transitionAt",java.time.Instant.now().toString())
            .put("expectedPriorState","idle").put("expectedRevision",0).put("idempotencyKey",id)
            .put("odometer",JSONObject().put("schemaVersion",1).put("readingKm",45000))
        DriverWorkflowStore.queue(db,command)
        val failure=runCatching { DriverWorkflowStore.complete(db,id,gps()) }.exceptionOrNull()
        assertEquals("work_driver_not_selected",failure?.message)
        assertEquals("idle",DriverWorkflowStore.snapshot(db).getString("state"))
        assertEquals(0,DriverWorkflowStore.snapshot(db).getInt("revision"))
        assertTrue(DriverWorkflowStore.listEvents(db).isEmpty())
        assertTrue(db.records().list().none { it.id.startsWith("driver-outbox:") })
    }

    @Test fun operationalDateUsesExactIndiaFourAmBoundary() {
        assertEquals("2026-11-08",DriverWorkflowStore.operationalDateAt("2026-11-08T22:29:59Z"))
        assertEquals("2026-11-09",DriverWorkflowStore.operationalDateAt("2026-11-08T22:30:00Z"))
    }

    @Test fun v2CapturesShiftAndTripContextAndLocksSelectedDriverUntilShiftEnd() {
        val now=java.time.Instant.now()
        val created=now.minusSeconds(120).toString()
        fun putFeatureRecord(id:String,data:JSONObject) {
            val envelope=JSONObject().put("id",id).put("schemaVersion",1).put("createdAt",created)
                .put("updatedAt",created).put("source","android").put("revision",1).put("data",data)
            db.records().put(StoredRecord(id,envelope.toString(),1,created))
        }
        putFeatureRecord("work:selected-driver",JSONObject().put("schemaVersion",1).put("driverId","driver-v2"))
        DriverWorkflowIdentityTestFixtures.seed(db, "driver-v2")
        putFeatureRecord("feature:driver-records:driver:driver-v2",JSONObject().put("schemaVersion",1)
            .put("driverId","driver-v2").put("name","Driver V2").put("lifecycleState","active"))
        putFeatureRecord("feature:driver-records:assignment:driver-v2",JSONObject().put("schemaVersion",1)
            .put("driverId","driver-v2").put("assignments",org.json.JSONArray().put(JSONObject()
                .put("assignmentId","assignment-v2").put("vehicleId","feature:vehicle:MH01AB1234")
                .put("assignedAt",created))))
        putFeatureRecord("feature:vehicle:MH01AB1234",JSONObject().put("schemaVersion",1)
            .put("registrationNumber","MH01AB1234").put("make","Make").put("model","Model")
            .put("vehicleType","Sedan").put("fuelType","Petrol").put("yearOfManufacture",2024)
            .put("ownership","Owned").put("lifecycleState","active"))

        fun v2Command(id:String,event:String,state:String,revision:Int,odometer:JSONObject?=null)=JSONObject()
            .put("schemaVersion",1).put("workflowVersion",2).put("commandId",id).put("eventId",id)
            .put("eventType",event).put("originSurface","native_overlay").put("transitionAt",java.time.Instant.now().toString())
            .put("expectedPriorState",state).put("expectedRevision",revision).put("idempotencyKey",id).apply { if(odometer!=null)put("odometer",odometer) }
        fun run(id:String,event:String,state:String,revision:Int):JSONObject {
            val odometer=when(event) {
                "shift_start"->JSONObject().put("schemaVersion",1).put("readingKm",45000)
                "shift_end"->JSONObject().put("schemaVersion",1).put("readingKm",45200).put("businessKm",200)
                else->null
            }
            DriverWorkflowStore.queue(db,v2Command(id,event,state,revision,odometer))
            return DriverWorkflowStore.complete(db,id,gps())
        }

        val started=run("shift-v2","shift_start","idle",0)
        assertEquals("shift-v2",started.getString("shiftId"))
        assertEquals("driver-v2",started.getJSONObject("shiftContext").getString("driverId"))
        assertEquals("driver-v2",started.getJSONObject("shiftAuthor").getString("driverId"))
        val selectedAfterStart=JSONObject(db.records().get("work:selected-driver")!!.json).getJSONObject("data")
        assertEquals("shift-v2",selectedAfterStart.getString("lockedShiftId"))

        // Later Admin edits must not rewrite the context already captured by Work.
        putFeatureRecord("feature:driver-records:driver:driver-v2",JSONObject().put("schemaVersion",1)
            .put("driverId","driver-v2").put("name","Driver V2").put("lifecycleState","inactive"))
        putFeatureRecord("feature:vehicle:MH01AB1234",JSONObject().put("schemaVersion",1)
            .put("registrationNumber","MH01AB1234").put("make","Make").put("model","Model")
            .put("vehicleType","Sedan").put("fuelType","Petrol").put("yearOfManufacture",2024)
            .put("ownership","Owned").put("lifecycleState","inactive"))

        val pickup=run("trip-v2","trip_create","shift_active",1)
        assertEquals("going_to_pickup",pickup.getString("state"))
        assertEquals("driver-v2",DriverWorkflowStore.listEvents(db).first { it.optString("eventId") == "trip-v2" }
            .getJSONObject("createdBy").getString("driverId"))
        assertEquals("shift-v2",pickup.getJSONObject("tripContext").getString("shiftId"))
        assertEquals("assignment-v2",pickup.getJSONObject("tripContext").getString("assignmentId"))
        assertTrue(pickup.getJSONObject("tripContext").getString("operationalDate").matches(Regex("\\d{4}-\\d{2}-\\d{2}")))

        val riding=run("ride-start-v2","start_ride","going_to_pickup",2)
        assertEquals("trip_active",riding.getString("state"))
        val ended=run("ride-end-v2","end_ride","trip_active",3)
        assertEquals("shift_active",ended.getString("state"))
        val prematureTrip=JSONObject().put("schemaVersion",1).put("workflowVersion",2)
            .put("commandId","trip-before-fare").put("eventId","trip-before-fare").put("eventType","trip_create")
            .put("originSurface","native_overlay").put("transitionAt",java.time.Instant.now().toString())
            .put("expectedPriorState","shift_active").put("expectedRevision",4).put("idempotencyKey","trip-before-fare")
        val fareGateFailure=runCatching { DriverWorkflowStore.queue(db,prematureTrip) }.exceptionOrNull()
        assertEquals("trip_completed_financials_required",fareGateFailure?.message)
        assertNull(db.records().get("driver-intent:trip-before-fare"))
        val completedFare = JSONObject().put("farePaise", 0L)
        DriverTripFinancialStore.ensureDraft(db, "trip-v2")
        DriverTripFinancialStore.updateDraft(db, "trip-v2", completedFare)
        DriverTripFinancialStore.submit(db, "trip-v2", completedFare)
        val secondPickup=run("trip-v2-cancel","trip_create","shift_active",4)
        assertEquals("going_to_pickup",secondPickup.getString("state"))
        val cancelled=run("ride-cancel-v2","cancel_ride","going_to_pickup",5)
        assertEquals("shift_active",cancelled.getString("state"))
        val cancellationSource=JSONObject(db.records().get("work:trip-financial-obligation:trip-v2-cancel")!!.json)
            .getJSONObject("data")
        assertEquals(secondPickup.getJSONObject("tripContext").toString(),cancellationSource.getJSONObject("tripContext").toString())
        DriverCancellationFeeStore.ensureCancellationFeeDraft(db,"trip-v2-cancel")
        DriverCancellationFeeStore.updateCancellationFeeDraft(db,"trip-v2-cancel",0L)
        DriverCancellationFeeStore.submitCancellationFee(db,"trip-v2-cancel",0L)
        val shiftEnded=run("shift-end-v2","shift_end","shift_active",6)
        assertEquals("idle",shiftEnded.getString("state"))
        assertFalse(shiftEnded.has("shiftAuthor"))
        val selectedAfterEnd=JSONObject(db.records().get("work:selected-driver")!!.json).getJSONObject("data")
        assertFalse(selectedAfterEnd.has("lockedShiftId"))
        assertEquals(45200,shiftEnded.getLong("lastConfirmedOdometerKm"))
        val dailyRow=db.records().list().firstOrNull { it.id.startsWith("work:daily-business-km:") }
        assertTrue("Daily business kilometre record must be committed with shift end",dailyRow!=null)
        val daily=JSONObject(dailyRow!!.json).getJSONObject("data")
        assertEquals(200,daily.getLong("totalBusinessKm"))
        assertEquals("shift-end-v2",daily.getJSONArray("entries").getJSONObject(0).getString("shiftEndEventId"))
        val events=DriverWorkflowStore.listEvents(db)
        assertEquals(7,events.size)
        assertEquals("Every Work event must persist its own fresh GPS timestamp", 7,
            events.map { it.getJSONObject("gps").getString("fixAt") }.toSet().size)
        assertEquals("Every Work event must persist its own acquired location fix", 7,
            events.map { it.getJSONObject("gps").getDouble("latitude") }.toSet().size)
        assertTrue(JSONObject(events.first { it.optString("eventId")=="shift-v2" }.toString())
            .getJSONObject("command").has("driverContext"))
        assertTrue(JSONObject(events.first { it.optString("eventId")=="trip-v2" }.toString())
            .getJSONObject("command").has("tripContext"))
        assertTrue(events.any { it.optString("eventId")=="ride-cancel-v2" })
        assertEquals("trip_create",events.first { it.optString("eventId")=="trip-v2" }.getJSONObject("command").getString("eventType"))
        assertEquals("start_ride",events.first { it.optString("eventId")=="ride-start-v2" }.getJSONObject("command").getString("eventType"))
        assertEquals("end_ride",events.first { it.optString("eventId")=="ride-end-v2" }.getJSONObject("command").getString("eventType"))
        assertEquals("cancel_ride",events.first { it.optString("eventId")=="ride-cancel-v2" }.getJSONObject("command").getString("eventType"))
    }

    @Test fun allocatesTheGapBetweenConfirmedShiftsToPersonalKilometres() {
        val created = "2026-11-08T09:00:00.000Z"
        val driverId = "personal-gap-driver"
        val vehicleId = "feature:vehicle:MH01AB1234"
        fun putFeatureRecord(id: String, data: JSONObject) {
            val envelope = JSONObject().put("id", id).put("schemaVersion", 1).put("createdAt", created)
                .put("updatedAt", created).put("source", "android").put("revision", 1).put("data", data)
            db.records().put(StoredRecord(id, envelope.toString(), 1, created))
        }
        DriverWorkflowIdentityTestFixtures.seed(db, driverId)
        putFeatureRecord("work:selected-driver", JSONObject().put("schemaVersion", 1).put("driverId", driverId))
        putFeatureRecord("feature:driver-records:driver:$driverId", JSONObject().put("schemaVersion", 1)
            .put("driverId", driverId).put("name", "Personal Gap Driver").put("lifecycleState", "active"))
        putFeatureRecord("feature:driver-records:assignment:$driverId", JSONObject().put("schemaVersion", 1)
            .put("driverId", driverId).put("assignments", org.json.JSONArray().put(JSONObject()
                .put("assignmentId", "personal-gap-assignment").put("vehicleId", vehicleId).put("assignedAt", created))))
        putFeatureRecord(vehicleId, JSONObject().put("schemaVersion", 1).put("registrationNumber", "MH01AB1234")
            .put("make", "Make").put("model", "Model").put("vehicleType", "Sedan").put("fuelType", "Petrol")
            .put("yearOfManufacture", 2024).put("ownership", "Owned").put("lifecycleState", "active"))

        fun gpsAt(at: String) = JSONObject().put("latitude", 19.076).put("longitude", 72.8777)
            .put("horizontalAccuracyM", 8).put("fixAt", at).put("provider", "room-personal-gap")
        fun send(id: String, event: String, state: String, revision: Int, at: String, odometer: JSONObject): JSONObject {
            val command = JSONObject().put("schemaVersion", 1).put("workflowVersion", 2)
                .put("commandId", id).put("eventId", id).put("eventType", event)
                .put("originSurface", "native_overlay").put("transitionAt", at)
                .put("expectedPriorState", state).put("expectedRevision", revision).put("idempotencyKey", id)
                .put("odometer", odometer)
            DriverWorkflowStore.queue(db, command, java.time.Instant.parse(at))
            return DriverWorkflowStore.complete(db, id, gpsAt(at), java.time.Instant.parse(at).plusSeconds(1))
        }

        send("personal-gap-shift-1-start", "shift_start", "idle", 0, "2026-11-08T10:00:00.000Z",
            JSONObject().put("schemaVersion", 1).put("readingKm", 500))
        send("personal-gap-shift-1-end", "shift_end", "shift_active", 1, "2026-11-08T11:00:00.000Z",
            JSONObject().put("schemaVersion", 1).put("readingKm", 600).put("businessKm", 100))
        send("personal-gap-shift-2-start", "shift_start", "idle", 2, "2026-11-08T12:00:00.000Z",
            JSONObject().put("schemaVersion", 1).put("readingKm", 650)
                .put("previousConfirmedKm", 600).put("personalKm", 50))
        send("personal-gap-shift-2-end", "shift_end", "shift_active", 3, "2026-11-08T13:00:00.000Z",
            JSONObject().put("schemaVersion", 1).put("readingKm", 750).put("businessKm", 100))

        val operationalDate = DriverWorkflowStore.operationalDateAt("2026-11-08T10:00:00.000Z")
        val dailyId = "work:daily-business-km:" + java.net.URLEncoder.encode(vehicleId, "UTF-8") + ":" + operationalDate
        val dailyRow = db.records().get(dailyId)
        assertTrue("Both shifts must be represented in one operational-day projection", dailyRow != null)
        val daily = JSONObject(dailyRow!!.json).getJSONObject("data")
        val entries = daily.getJSONArray("entries")
        assertEquals(2, entries.length())
        assertEquals(100L, entries.getJSONObject(0).getLong("businessKm"))
        assertEquals(0L, entries.getJSONObject(0).getLong("personalKm"))
        assertEquals(100L, entries.getJSONObject(1).getLong("businessKm"))
        assertEquals(50L, entries.getJSONObject(1).getLong("personalKm"))
        assertEquals(200L, daily.getLong("totalBusinessKm"))
        assertEquals(0L, daily.getLong("unallocatedBusinessKm"))
        assertEquals(750L, DriverWorkflowStore.snapshot(db).getLong("lastConfirmedOdometerKm"))
    }

    @Test fun rejectsRotationWhenBoundaryIsNotTheNextExactFourAmInstant() {
        val id = "wrong-four-am-boundary"
        val startedAt = "2026-11-08T20:00:00Z"
        val transitionAt = "2026-11-08T22:33:00Z"
        val command = JSONObject().put("schemaVersion", 1).put("workflowVersion", 2)
            .put("commandId", id).put("eventId", id).put("eventType", "shift_rotate")
            .put("originSurface", "native_overlay").put("transitionAt", transitionAt)
            .put("expectedPriorState", "shift_active").put("expectedRevision", 0).put("idempotencyKey", id)
            .put("odometer", JSONObject().put("schemaVersion", 1).put("readingKm", 12050).put("businessKm", 50))
            .put("rotation", JSONObject().put("schemaVersion", 1).put("outgoingShiftId", "outgoing-shift")
                .put("outgoingShiftStartedAt", startedAt).put("outgoingStartOdometerKm", 12000)
                .put("boundaryAt", "2026-11-08T22:31:00Z"))

        val failure = runCatching {
            DriverWorkflowStore.queue(db, command, java.time.Instant.parse(transitionAt))
        }.exceptionOrNull()
        assertEquals("shift_rotation_boundary_mismatch", failure?.message)
        assertNull(db.records().get("driver-intent:$id"))
        assertTrue(DriverWorkflowStore.listEvents(db).isEmpty())
        assertTrue(db.records().list().none { it.id.startsWith("driver-outbox:") })
    }

    @Test fun defersFourAmRotationDuringActiveTripAndCommitsItOnceAfterTripCloses() {
        val startedAt="2026-11-08T20:00:00Z"
        val boundaryAt="2026-11-08T22:30:00Z"
        fun at(seconds:Long)=java.time.Instant.parse(boundaryAt).plusSeconds(seconds).toString()
        fun putFeatureRecord(id:String,data:JSONObject) {
            val created=java.time.Instant.parse(startedAt).minusSeconds(3600).toString()
            val envelope=JSONObject().put("id",id).put("schemaVersion",1).put("createdAt",created)
                .put("updatedAt",created).put("source","android").put("revision",1).put("data",data)
            db.records().put(StoredRecord(id,envelope.toString(),1,created))
        }
        putFeatureRecord("work:selected-driver",JSONObject().put("schemaVersion",1).put("driverId","deferred-driver"))
        DriverWorkflowIdentityTestFixtures.seed(db,"deferred-driver","deferred-person")
        putFeatureRecord("feature:driver-records:driver:deferred-driver",JSONObject().put("schemaVersion",1)
            .put("driverId","deferred-driver").put("name","Deferred Driver").put("lifecycleState","active"))
        putFeatureRecord("feature:driver-records:assignment:deferred-driver",JSONObject().put("schemaVersion",1)
            .put("driverId","deferred-driver").put("assignments",org.json.JSONArray().put(JSONObject()
                .put("assignmentId","deferred-assignment").put("vehicleId","feature:vehicle:MH01AB1234")
                .put("assignedAt",java.time.Instant.parse(startedAt).minusSeconds(3600).toString()))))
        putFeatureRecord("feature:vehicle:MH01AB1234",JSONObject().put("schemaVersion",1)
            .put("registrationNumber","MH01AB1234").put("make","Make").put("model","Model")
            .put("vehicleType","Sedan").put("fuelType","Petrol").put("yearOfManufacture",2024)
            .put("ownership","Owned").put("lifecycleState","active"))

        fun command(id:String,event:String,state:String,revision:Int,at:String,
            odometer:JSONObject?=null,rotation:JSONObject?=null)=JSONObject()
            .put("schemaVersion",1).put("workflowVersion",2).put("commandId",id).put("eventId",id)
            .put("eventType",event).put("originSurface","native_overlay").put("transitionAt",at)
            .put("expectedPriorState",state).put("expectedRevision",revision).put("idempotencyKey",id)
            .apply { if(odometer!=null)put("odometer",odometer);if(rotation!=null)put("rotation",rotation) }
        fun complete(id:String,event:String,state:String,revision:Int,at:String,
            odometer:JSONObject?=null,rotation:JSONObject?=null):JSONObject {
            DriverWorkflowStore.queue(db,command(id,event,state,revision,at,odometer,rotation),java.time.Instant.parse(at))
            val gps = if(event=="shift_rotate") null else JSONObject()
                .put("latitude",19.076).put("longitude",72.8777).put("horizontalAccuracyM",8)
                .put("fixAt",at).put("provider","deferred-boundary-test")
            return DriverWorkflowStore.complete(db,id,gps,java.time.Instant.parse(at).plusSeconds(1))
        }

        complete("boundary-shift-start","shift_start","idle",0,startedAt,
            JSONObject().put("schemaVersion",1).put("readingKm",45000))
        complete("boundary-trip-create","trip_create","shift_active",1,at(-120))
        complete("boundary-ride-start","start_ride","going_to_pickup",2,at(-60))
        val rotation=JSONObject().put("schemaVersion",1).put("outgoingShiftId","boundary-shift-start")
            .put("outgoingShiftStartedAt",startedAt).put("outgoingStartOdometerKm",45000).put("boundaryAt",boundaryAt)
        val blocked=command("boundary-rotation-deferred","shift_rotate","trip_active",3,at(60),
            JSONObject().put("schemaVersion",1).put("readingKm",45100).put("businessKm",100),rotation)
        val rejection=runCatching { DriverWorkflowStore.queue(db,blocked) }.exceptionOrNull()
        assertTrue("Rotation must remain blocked while the trip is active",rejection!=null)
        assertEquals("trip_active",DriverWorkflowStore.snapshot(db).getString("state"))
        assertNull(db.records().get("driver-intent:boundary-rotation-deferred"))

        complete("boundary-ride-end","end_ride","trip_active",3,at(120))
        val completedFare = JSONObject().put("farePaise", 0L)
        DriverTripFinancialStore.ensureDraft(db, "boundary-trip-create")
        DriverTripFinancialStore.updateDraft(db, "boundary-trip-create", completedFare)
        DriverTripFinancialStore.submit(db, "boundary-trip-create", completedFare)
        complete("boundary-shift-rotate","shift_rotate","shift_active",4,at(180),
            JSONObject().put("schemaVersion",1).put("readingKm",45100).put("businessKm",100),rotation)
        assertNull("04:00 shift rotation must not create GPS evidence",DriverWorkflowStore.getGpsEvidence(db,"boundary-shift-rotate"))
        val rotationEvent=DriverWorkflowStore.listEvents(db).first { it.optString("eventId")=="boundary-shift-rotate" }
        assertFalse("04:00 shift rotation must not carry GPS evidence status",rotationEvent.has("evidenceStatus"))
        val dailyId="work:daily-business-km:"+java.net.URLEncoder.encode("feature:vehicle:MH01AB1234","UTF-8")+":2026-11-08"
        val daily=JSONObject(db.records().get(dailyId)!!.json).getJSONObject("data")
        assertEquals(100,daily.getLong("totalBusinessKm"))
        assertEquals(0,daily.getLong("unallocatedBusinessKm"))
        assertEquals(1,daily.getJSONArray("entries").length())
        assertEquals("boundary-shift-rotate",daily.getJSONArray("entries").getJSONObject(0).getString("shiftEndEventId"))
        assertEquals(boundaryAt,daily.getJSONArray("entries").getJSONObject(0).getString("shiftEndedAt"))
        assertEquals("allocated",daily.getJSONArray("entries").getJSONObject(0).getString("allocationStatus"))
        assertEquals(5,DriverWorkflowStore.listEvents(db).size)
        assertEquals(5,db.records().list().count { it.id.startsWith("driver-outbox:") })
    }

    @Test fun dueOperationalBoundaryBlocksTripCreationAndManualShiftEndUntilRotation() {
        val startedAt = "2026-11-08T20:00:00.000Z"
        val boundaryAt = "2026-11-08T22:30:00.000Z"
        val current = JSONObject().put("schemaVersion", 1).put("revision", 3)
            .put("state", "shift_active").put("shiftStartedAt", startedAt)
            .put("shiftStartOdometerKm", 45000)
        assertFalse(WorkDailyBusinessKilometreStore.isBoundaryPending(
            current, java.time.Instant.parse("2026-11-08T22:29:59.999Z"),
        ))
        assertTrue(WorkDailyBusinessKilometreStore.isBoundaryPending(
            current, java.time.Instant.parse(boundaryAt),
        ))

        val beforeBoundary = JSONObject().put("workflowVersion", 2).put("eventType", "trip_create")
            .put("transitionAt", "2026-11-08T22:29:59.999Z")
        WorkDailyBusinessKilometreStore.validateTransition(current, beforeBoundary)

        val dueTrip = JSONObject().put("workflowVersion", 2).put("eventType", "trip_create")
            .put("transitionAt", boundaryAt)
        val tripFailure = runCatching {
            WorkDailyBusinessKilometreStore.validateTransition(current, dueTrip)
        }.exceptionOrNull()
        assertEquals("operational_boundary_confirmation_required", tripFailure?.message)

        val dueEnd = JSONObject().put("workflowVersion", 2).put("eventType", "shift_end")
            .put("transitionAt", boundaryAt)
            .put("odometer", JSONObject().put("schemaVersion", 1).put("readingKm", 45100).put("businessKm", 100))
        val endFailure = runCatching {
            WorkDailyBusinessKilometreStore.validateTransition(current, dueEnd)
        }.exceptionOrNull()
        assertEquals("operational_boundary_confirmation_required", endFailure?.message)

        val rotation = JSONObject().put("workflowVersion", 2).put("eventType", "shift_rotate")
            .put("transitionAt", boundaryAt)
            .put("odometer", JSONObject().put("schemaVersion", 1).put("readingKm", 45100).put("businessKm", 100))
        WorkDailyBusinessKilometreStore.validateTransition(current, rotation)
    }

    @Test fun nativeSwipeActionFollowsThePersistedWorkflowState() {
        assertEquals("trip_create", DriverTransitionPolicy.swipeEvent("shift_active"))
        assertEquals("start_ride", DriverTransitionPolicy.swipeEvent("going_to_pickup"))
        assertEquals("end_ride", DriverTransitionPolicy.swipeEvent("trip_active"))
        assertNull(DriverTransitionPolicy.swipeEvent("idle"))
        assertNull(DriverTransitionPolicy.swipeEvent("needs_attention"))
    }


}
