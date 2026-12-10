package `in`.samtravels.app

import org.json.JSONObject
import java.time.Duration
import java.time.Instant
import java.time.LocalTime
import java.time.OffsetDateTime
import java.time.ZoneId

/** Native mirror of the persisted Work command, intent, state and Log Book event contracts. */
internal object DriverWorkflowContract {
    private val eventTypes = setOf("shift_start", "shift_end", "shift_rotate", "trip_start", "trip_end", "ride_cancel", "trip_create", "start_ride", "end_ride", "cancel_ride")
    private val states = setOf("idle", "shift_active", "going_to_pickup", "trip_active", "approach_active", "needs_attention")
    private val surfaces = setOf("pwa", "native_overlay")
    private val intentStatuses = setOf("pending_location", "needs_attention", "recorded", "rejected")

    fun validateCommand(command: JSONObject) {
        require(integer(command, "schemaVersion") == 1L) { "invalid_command" }
        val commandId = command.opt("commandId") as? String
        val eventId = command.opt("eventId") as? String
        val idempotencyKey = command.opt("idempotencyKey") as? String
        require(!commandId.isNullOrBlank() && commandId == commandId.trim() &&
            !eventId.isNullOrBlank() && eventId == eventId.trim() &&
            !idempotencyKey.isNullOrBlank() && idempotencyKey == idempotencyKey.trim()) { "invalid_command_identity" }
        val eventType = command.opt("eventType") as? String
        val surface = command.opt("originSurface") as? String
        val priorState = command.opt("expectedPriorState") as? String
        require(eventType != null && eventType in eventTypes) { "invalid_event_type" }
        require(surface != null && surface in surfaces) { "invalid_command_surface" }
        require(priorState != null && priorState in states) { "invalid_prior_state" }
        require(integer(command, "expectedRevision") >= 0L) { "invalid_revision" }
        parseInstant(command.optString("transitionAt"), "invalid_transition_timestamp")
        val workflowVersion=if(command.has("workflowVersion")) integer(command,"workflowVersion") else 1L
        require(workflowVersion==1L||workflowVersion==2L) { "invalid_workflow_version" }
        if(eventType in setOf("trip_create","start_ride","end_ride","cancel_ride"))require(workflowVersion==2L) { "invalid_workflow_version" }
        if(workflowVersion==2L)require(eventType in setOf("shift_start","shift_end","shift_rotate","trip_create","start_ride","end_ride","cancel_ride")) { "invalid_workflow_version" }
        if(workflowVersion==2L&&(eventType=="shift_start"||eventType=="shift_end"||eventType=="shift_rotate")) {
            val odometer=command.optJSONObject("odometer")?:error("shift_odometer_required")
            val allowed=setOf("schemaVersion","readingKm","previousConfirmedKm","personalKm","businessKm")
            require(odometer.keys().asSequence().toSet().all{it in allowed}&&odometer.optInt("schemaVersion",-1)==1) { "shift_odometer_invalid: schemaVersion=${odometer.opt("schemaVersion")}, keys=${odometer.keys().asSequence().toList().sorted()}" }
            fun validKm(key:String,required:Boolean=false):Long? {
                if(!odometer.has(key)) { require(!required){"shift_odometer_invalid"};return null }
                val value=odometer.opt(key) as? Number?:error("shift_odometer_invalid")
                val number=value.toDouble()
                require(number.isFinite()&&number%1.0==0.0&&number>=0.0&&number<=9_007_199_254_740_991.0) { "shift_odometer_invalid" }
                return number.toLong()
            }
            validKm("readingKm",true)
            if(eventType=="shift_start") { require(!odometer.has("businessKm")){"shift_start_odometer_invalid"};validKm("previousConfirmedKm");validKm("personalKm") }
            else { require(!odometer.has("previousConfirmedKm")&&!odometer.has("personalKm")){"shift_end_odometer_invalid"};validKm("businessKm",true) }
        } else require(!command.has("odometer")) { "unexpected_shift_odometer" }
        if(eventType=="shift_rotate") {
            val r=command.optJSONObject("rotation")?:error("invalid_shift_rotation")
            require(r.keys().asSequence().toSet()==setOf("schemaVersion","outgoingShiftId","outgoingShiftStartedAt","outgoingStartOdometerKm","boundaryAt")&&
                r.optInt("schemaVersion",-1)==1&&r.optString("outgoingShiftId").matches(Regex("[A-Za-z0-9_-]{1,128}"))&&
                r.optLong("outgoingStartOdometerKm",-1L)>=0L) { "invalid_shift_rotation" }
            val startedAt=parseInstant(r.optString("outgoingShiftStartedAt"),"invalid_shift_rotation")
            val boundaryAt=parseInstant(r.optString("boundaryAt"),"invalid_shift_rotation")
            require(boundaryAt==nextOperationalBoundaryAt(startedAt)) { "shift_rotation_boundary_mismatch" }
        } else require(!command.has("rotation")) { "unexpected_shift_rotation" }

        if (command.has("driverContext")) {
            require((eventType=="trip_start"&&workflowVersion==1L)||(eventType=="shift_start"&&workflowVersion==2L)) { "invalid_driver_context" }
            val driver=command.optJSONObject("driverContext")?:error("invalid_driver_context")
            val legacyBaseFields=setOf("driverId","assignmentId","vehicleId")
            val baseFields=setOf("schemaVersion","driverId","assignmentId","vehicleId")
            val revisionFields=setOf("selectionRevision","driverRevision","vehicleRevision","assignmentRevision")
            val fields=driver.keys().asSequence().toSet()
            val legacyShiftStart=eventType=="shift_start"&&workflowVersion==2L&&fields==legacyBaseFields
            require((legacyShiftStart||fields==baseFields||fields==baseFields+revisionFields)&&
                (legacyShiftStart||driver.optInt("schemaVersion",-1)==1)&&
                driver.optString("driverId").matches(Regex("[A-Za-z0-9_-]{1,128}"))&&
                driver.optString("assignmentId").matches(Regex("[A-Za-z0-9_-]{1,128}"))&&
                driver.optString("vehicleId").matches(Regex("feature:vehicle:[A-Za-z0-9_-]{1,128}"))&&
                (legacyShiftStart||fields==baseFields||revisionFields.all { field -> integer(driver,field)>=1L })) { "invalid_driver_context" }
        }
        if(command.has("tripContext")) {
            require(eventType=="trip_create"&&workflowVersion==2L) { "invalid_trip_context" }
            val trip=command.optJSONObject("tripContext")?:error("invalid_trip_context")
            require(trip.keys().asSequence().toSet()==setOf("schemaVersion","shiftId","driverId","assignmentId","vehicleId","operationalDate")&&
                trip.optInt("schemaVersion",-1)==1&&trip.optString("shiftId").matches(Regex("[A-Za-z0-9_-]{1,128}"))&&
                trip.optString("driverId").matches(Regex("[A-Za-z0-9_-]{1,128}"))&&trip.optString("assignmentId").matches(Regex("[A-Za-z0-9_-]{1,128}"))&&
                trip.optString("vehicleId").matches(Regex("feature:vehicle:[A-Za-z0-9_-]{1,128}"))&&
                trip.optString("operationalDate").matches(Regex("\\d{4}-\\d{2}-\\d{2}"))) { "invalid_trip_context" }
        }
    }

    fun validateIntent(intent: JSONObject) {
        validateCommand(intent.optJSONObject("command") ?: error("invalid_driver_intent"))
        val status = intent.opt("status") as? String
        require(status != null && status in intentStatuses) { "invalid_driver_intent_status" }
        val createdAt = parseInstant(intent.optString("createdAt"), "invalid_driver_intent_timestamp")
        val updatedAt = parseInstant(intent.optString("updatedAt"), "invalid_driver_intent_timestamp")
        require(!updatedAt.isBefore(createdAt)) { "invalid_driver_intent_timestamp" }
        require(!intent.has("reason") || intent.isNull("reason") || intent.opt("reason") is String) {
            "invalid_driver_intent_reason"
        }
    }

    fun validateState(state: JSONObject) {
        require(state.optInt("schemaVersion", -1) == 1 && integer(state, "revision") >= 0L &&
            state.optString("state") in states) { "invalid_driver_state" }
        listOf("shiftStartedAt", "tripStartedAt", "approachStartedAt").forEach { key ->
            if (state.has(key)) parseInstant(state.opt(key) as? String ?: "", "invalid_driver_state_timestamp")
        }
        if(state.has("shiftId"))require(state.optString("shiftId").matches(Regex("[A-Za-z0-9_-]{1,128}"))) { "invalid_driver_state_shift_id" }
        if(state.has("activeTripId"))require(state.optString("activeTripId").matches(Regex("[A-Za-z0-9_-]{1,128}"))) { "invalid_driver_state_trip_id" }
        listOf("shiftStartOdometerKm","lastConfirmedOdometerKm").forEach { key ->
            if(state.has(key)) {
                val value=state.opt(key) as? Number?:error("invalid_driver_state_odometer")
                require(value.toDouble().isFinite()&&value.toDouble()%1.0==0.0&&value.toDouble()>=0.0) { "invalid_driver_state_odometer" }
            }
        }

        if (state.has("shiftAuthor")) {
            val author = state.optJSONObject("shiftAuthor") ?: error("invalid_driver_state_author")
            val personAuthor = author.keys().asSequence().toSet() == setOf("personId", "role") &&
                author.optString("personId").matches(Regex("[A-Za-z0-9_-]{1,128}"))
            val driverAuthor = author.keys().asSequence().toSet() == setOf("driverId", "role") &&
                author.optString("driverId").matches(Regex("[A-Za-z0-9_-]{1,128}"))
            require((personAuthor || driverAuthor) && author.optString("role") == "driver" &&
                state.optString("state") != "idle") { "invalid_driver_state_author" }
        }
        if(state.has("shiftContext")) {
            val c=state.optJSONObject("shiftContext")?:error("invalid_driver_state_context")
            val baseFields=setOf("schemaVersion","driverId","assignmentId","vehicleId")
            val revisionFields=setOf("selectionRevision","driverRevision","vehicleRevision","assignmentRevision")
            val fields=c.keys().asSequence().toSet()
            require((fields==baseFields||fields==baseFields+revisionFields)&&c.optInt("schemaVersion",-1)==1&&
                c.optString("driverId").matches(Regex("[A-Za-z0-9_-]{1,128}"))&&c.optString("assignmentId").matches(Regex("[A-Za-z0-9_-]{1,128}"))&&
                c.optString("vehicleId").matches(Regex("feature:vehicle:[A-Za-z0-9_-]{1,128}"))&&
                (fields==baseFields||revisionFields.all { field -> integer(c,field)>=0L })) { "invalid_driver_state_context" }
        }
        if(state.has("tripContext")) {
            val c=state.optJSONObject("tripContext")?:error("invalid_driver_state_trip_context")
            require(c.keys().asSequence().toSet()==setOf("schemaVersion","shiftId","driverId","assignmentId","vehicleId","operationalDate")&&
                c.optInt("schemaVersion",-1)==1&&c.optString("shiftId").matches(Regex("[A-Za-z0-9_-]{1,128}"))&&
                c.optString("driverId").matches(Regex("[A-Za-z0-9_-]{1,128}"))&&c.optString("assignmentId").matches(Regex("[A-Za-z0-9_-]{1,128}"))&&
                c.optString("vehicleId").matches(Regex("feature:vehicle:[A-Za-z0-9_-]{1,128}"))&&
                c.optString("operationalDate").matches(Regex("\\d{4}-\\d{2}-\\d{2}"))) { "invalid_driver_state_trip_context" }
        }
        if (state.has("lastEventId")) require((state.opt("lastEventId") as? String)?.isNotBlank() == true) {
            "invalid_driver_state_event_id"
        }
    }

    fun validateEvent(event: JSONObject) {
        val command = event.optJSONObject("command") ?: error("invalid_driver_event")
        validateCommand(command)
        if(command.optInt("workflowVersion",1)==2)require(
            (command.optString("eventType")!="shift_start"||command.has("driverContext"))&&
            (command.optString("eventType")!="trip_create"||command.has("tripContext"))) { "missing_lifecycle_snapshot" }
        require((event.opt("eventId") as? String) == command.optString("eventId")) { "driver_event_identity_mismatch" }
        if (event.has("createdBy")) {
            val author = event.optJSONObject("createdBy") ?: error("invalid_driver_event_author")
            val personAuthor = author.keys().asSequence().toSet() == setOf("personId", "role") &&
                author.optString("personId").matches(Regex("[A-Za-z0-9_-]{1,128}"))
            val driverAuthor = author.keys().asSequence().toSet() == setOf("driverId", "role") &&
                author.optString("driverId").matches(Regex("[A-Za-z0-9_-]{1,128}"))
            require((personAuthor || driverAuthor) && author.optString("role") == "driver") {
                "invalid_driver_event_author"
            }
        }
        val revision = integer(event, "revision")
        require(revision == integer(command, "expectedRevision") + 1L) { "driver_event_revision_mismatch" }
        parseInstant(event.optString("committedAt"), "invalid_driver_event_timestamp")
        val evidenceStatus = event.optString("evidenceStatus")
        val gps = event.optJSONObject("gps")
        val gpsRequired = DriverTransitionPolicy.requiresGpsEvidence(command.optString("eventType"))
        // Read historical shift_rotate rows written by older builds without rewriting them.
        // New commits are held to the stricter rule in validateNewlyCommittedEvent.
        if (gps == null) {
            if (gpsRequired) {
                require(evidenceStatus == "pending" || evidenceStatus == "failed") {
                    "invalid_driver_event_evidence"
                }
            } else {
                require(evidenceStatus.isBlank() || evidenceStatus == "pending" || evidenceStatus == "failed") {
                    "invalid_driver_event_evidence"
                }
            }
        } else {
            val latitude = number(gps, "latitude")
            val longitude = number(gps, "longitude")
            val accuracy = number(gps, "horizontalAccuracyM")
            require(latitude in -90.0..90.0 && longitude in -180.0..180.0 &&
                accuracy > 0.0 && accuracy <= LocationEvidencePolicy.MAX_ACCURACY_METERS &&
                gps.optString("provider").isNotBlank()) {
                "invalid_driver_event_gps"
            }
            val fixAt = parseInstant(gps.optString("fixAt"), "invalid_driver_event_gps")
            val transitionAt = parseInstant(command.optString("transitionAt"), "invalid_driver_event_gps")
            val committedAt = parseInstant(event.optString("committedAt"), "invalid_driver_event_gps")
            require(evidenceStatus.isBlank() || evidenceStatus == "verified") { "invalid_driver_event_evidence" }
            require(kotlin.math.abs(Duration.between(transitionAt, fixAt).toMillis()) <=
                LocationEvidencePolicy.DRIVER_EVENT_WINDOW_MILLIS &&
                kotlin.math.abs(Duration.between(transitionAt, committedAt).toMillis()) <=
                LocationEvidencePolicy.DRIVER_EVENT_WINDOW_MILLIS &&
                !fixAt.isAfter(committedAt)) {
                "invalid_driver_event_gps"
            }
        }
    }

    /** New commits must be attributable; legacy command rows remain readable through validateStoredEvent. */
    fun validateNewlyCommittedEvent(event: JSONObject) {
        validateEvent(event)
        val command = event.getJSONObject("command")
        if (!DriverTransitionPolicy.requiresGpsEvidence(command.optString("eventType"))) {
            require(!event.has("gps") && !event.has("evidenceStatus")) { "unexpected_driver_event_gps_evidence" }
        }
        require(event.has("createdBy")) { "driver_event_author_required" }
    }

    /** Legacy v1 Log Book rows predate the command/GPS event envelope and remain immutable source history. */
    fun validateStoredEvent(event: JSONObject) {
        if (event.has("command")) {
            validateEvent(event)
            return
        }
        require(event.optString("eventId").isNotBlank() && event.optString("kind").isNotBlank()) {
            "invalid_legacy_logbook_event"
        }
    }

    fun validateOutbox(row: JSONObject) {
        val revision = integer(row, "revision")
        require(row.optString("id") == "driver-state:" + revision && row.optString("eventId").isNotBlank() &&
            revision >= 1L && row.optString("integrationId") == "logbook.work-driver-events.v1" &&
            integer(row, "contractVersion") == 1L &&
            row.optString("eventName") == "work.driver-event-committed" &&
            integer(row, "payloadVersion") == 1L && row.opt("delivered") is Boolean) {
            "invalid_driver_outbox"
        }
        parseInstant(row.optString("createdAt"), "invalid_driver_outbox_timestamp")
    }

    private fun integer(json: JSONObject, key: String): Long {
        val value = json.opt(key) as? Number ?: throw IllegalArgumentException("invalid_" + key)
        val number = value.toDouble()
        require(number.isFinite() && number % 1.0 == 0.0 && number in 0.0..9_007_199_254_740_991.0) {
            "invalid_" + key
        }
        return number.toLong()
    }

    private fun number(json: JSONObject, key: String): Double {
        val value = json.opt(key) as? Number ?: throw IllegalArgumentException("invalid_" + key)
        return value.toDouble().also {
            require(it.isFinite()) { "invalid_" + key }
        }
    }

    /** Next 04:00 Asia/Kolkata boundary strictly after the outgoing shift start. */
    private fun nextOperationalBoundaryAt(startedAt: Instant): Instant {
        val zone = ZoneId.of("Asia/Kolkata")
        val localDate = startedAt.atZone(zone).toLocalDate()
        var boundary = localDate.atTime(LocalTime.of(4, 0)).atZone(zone).toInstant()
        if (!boundary.isAfter(startedAt)) {
            boundary = localDate.plusDays(1).atTime(LocalTime.of(4, 0)).atZone(zone).toInstant()
        }
        return boundary
    }

    private fun parseInstant(value: String, errorCode: String) =
        runCatching { OffsetDateTime.parse(value).toInstant() }
            .getOrElse { throw IllegalArgumentException(errorCode) }
}
