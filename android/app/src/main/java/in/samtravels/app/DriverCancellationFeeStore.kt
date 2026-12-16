package `in`.samtravels.app

import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant
import java.util.UUID

/** Durable cancellation-fee obligation and the shared v1 form working-copy adapter. */
object DriverCancellationFeeStore {
    fun requireNoPendingObligation(db:LocalDatabase) {
        require(pendingObligation(db)==null) { "trip_cancellation_fee_required" }
    }

    fun pendingObligation(db:LocalDatabase):JSONObject? =
        db.records().list().firstOrNull { row ->
            row.id.startsWith("work:trip-financial-obligation:") &&
                JSONObject(row.json).optJSONObject("data")?.let {
                    it.optString("kind")=="cancellation_fee" && it.optString("status")=="pending"
                }==true
        }?.let { JSONObject(it.json) }

    fun createPendingObligation(db:LocalDatabase,tripId:String,eventId:String,now:String,tripContext:JSONObject?) {
        require(tripId.matches(Regex("[A-Za-z0-9_-]{1,128}"))) { "cancelled_trip_identity_missing" }
        require(tripContext != null) { "cancelled_trip_context_missing" }
        val id="work:trip-financial-obligation:$tripId"
        require(db.records().get(id)==null) { "trip_financial_obligation_already_exists" }
        val envelope=JSONObject().put("id",id).put("schemaVersion",1).put("createdAt",now).put("updatedAt",now)
            .put("source","android").put("revision",1)
            .put("data",JSONObject().put("schemaVersion",1).put("tripId",tripId)
                .put("kind","cancellation_fee").put("status","pending")
                .put("cancellationEventId",eventId).put("createdAt",now).put("tripContext",JSONObject(tripContext.toString())))
        db.records().put(StoredRecord(id,envelope.toString(),1,now))
    }

    private fun createFinancialContinuation(db:LocalDatabase,tripId:String,sourceKind:String,sourceEventId:String,now:String) {
        require(tripId.matches(Regex("[A-Za-z0-9_-]{1,128}"))) { "trip_id_invalid" }
        require(sourceKind in setOf("cancellation_fee","completed_ride_financials")) { "trip_financial_continuation_source_invalid" }
        require(sourceEventId.matches(Regex("[A-Za-z0-9_-]{1,128}"))) { "trip_financial_continuation_source_invalid" }
        val id="work:trip-financial-continuation:$tripId"
        require(db.records().get(id)==null) { "trip_financial_continuation_already_exists" }
        val data=JSONObject().put("schemaVersion",1).put("kind","trip_financial_continuation")
            .put("continuationId",id).put("tripId",tripId).put("sourceKind",sourceKind)
            .put("sourceObligationId","work:trip-financial-obligation:$tripId").put("sourceEventId",sourceEventId)
            .put("status","pending").put("createdAt",now).put("updatedAt",now)
        val envelope=JSONObject().put("id",id).put("schemaVersion",1).put("createdAt",now)
            .put("updatedAt",now).put("source","android").put("revision",1).put("data",data)
        db.records().put(StoredRecord(id,envelope.toString(),1,now))
    }

    private fun requireFinancialContinuation(db:LocalDatabase,tripId:String,sourceKind:String,sourceEventId:String) {
        val id="work:trip-financial-continuation:$tripId"
        val row=db.records().get(id)?:error("trip_financial_continuation_missing")
        val data=JSONObject(row.json).optJSONObject("data")?:error("trip_financial_continuation_invalid")
        require(data.optString("continuationId")==id&&data.optString("tripId")==tripId&&
            data.optString("sourceObligationId")=="work:trip-financial-obligation:$tripId"&&
            data.optString("sourceKind")==sourceKind&&data.optString("sourceEventId")==sourceEventId&&
            data.optString("status") in setOf("pending","attempting","completed")) {
            "trip_financial_continuation_invalid"
        }
    }

    private fun draftRecordId(tripId:String)="__sam_travels_form_working_copy__:work.trip-cancellation-fee:$tripId"

    /**
     * Apply the same durable working-copy shape checks as RecordFormWorkingCopyRepository.
     * Room and Dexie must reject corrupt copies rather than normalizing them during a read.
     */
    private fun validateFinancialWorkingCopy(
        copy: JSONObject,
        formId: String,
        tripId: String,
        allowedStatuses: Set<String>,
    ) {
        val revision = copy.opt("revision")
        val values = copy.optJSONObject("values")
        require(
            copy.optString("formId") == formId &&
                copy.optInt("formVersion", -1) == 1 &&
                copy.optString("instanceId") == tripId &&
                revision is Number && revision.toDouble() >= 0.0 &&
                revision.toDouble() == revision.toLong().toDouble() &&
                copy.optString("status") in allowedStatuses &&
                copy.optString("operationId").isNotBlank() &&
                values != null && values.optString("tripId") == tripId
        ) { "form_working_copy_invalid" }

        if (copy.optString("status") == "pending") {
            val submission = copy.optJSONObject("submission")
            require(
                submission != null &&
                    submission.optString("action") in setOf("save", "submit") &&
                    submission.optString("payloadFingerprint").isNotBlank() &&
                    submission.optString("submittedAt").isNotBlank() &&
                    submission.optJSONObject("values") != null
            ) { "form_working_copy_invalid" }
        }
    }

    private fun canonicalJson(value:Any?):String = when(value) {
        null, JSONObject.NULL -> "null"
        is JSONObject -> value.keys().asSequence().toList().sorted().joinToString(prefix="{",postfix="}") { key ->
            JSONObject.quote(key)+":"+canonicalJson(value.get(key))
        }
        is JSONArray -> (0 until value.length()).joinToString(prefix="[",postfix="]") { index ->
            canonicalJson(value.get(index))
        }
        is String -> JSONObject.quote(value)
        is Number -> JSONObject.numberToString(value)
        is Boolean -> value.toString()
        else -> error("form_submission_payload_invalid")
    }

    /** Verify the exact immutable PWA intent before Room resumes its submission. */
    private fun pendingSubmissionAt(copy:JSONObject,formId:String,tripId:String,values:JSONObject):String {
        val submission=copy.optJSONObject("submission")?:error("form_submission_pending_invalid")
        require(submission.optString("action")=="submit") { "form_submission_pending_conflict" }
        val submittedAt=submission.optString("submittedAt")
        require(submittedAt.isNotBlank()) { "form_submission_pending_invalid" }
        val submittedValues=submission.optJSONObject("values")?:error("form_submission_pending_invalid")
        val expectedValues=JSONObject(values.toString()).put("tripId",tripId)
        require(canonicalJson(submittedValues)==canonicalJson(expectedValues)) {
            "form_copy_pending_payload_conflict"
        }
        val payload=JSONObject().put("formId",formId).put("formVersion",1)
            .put("instanceId",tripId).put("action","submit").put("values",expectedValues)
        require(submission.optString("payloadFingerprint")==canonicalJson(payload)) {
            "form_submission_payload_identity_invalid"
        }
        return submittedAt
    }

    fun ensureCancellationFeeDraft(db:LocalDatabase,tripId:String):JSONObject {
        require(tripId.matches(Regex("[A-Za-z0-9_-]{1,128}"))) { "trip_id_invalid" }
        var result:JSONObject?=null
        db.runInTransaction {
            val id=draftRecordId(tripId)
            val existing=db.records().get(id)
            if(existing!=null) {
                val envelope=JSONObject(existing.json)
                val copy=envelope.optJSONObject("data")?:error("form_working_copy_invalid")
                validateFinancialWorkingCopy(copy,"work.trip-cancellation-fee",tripId,setOf("in_progress","pending","submitted"))
                result=copy
            } else {
                val now=Instant.now().toString()
                val copy=JSONObject().put("formId","work.trip-cancellation-fee").put("formVersion",1)
                    .put("instanceId",tripId).put("revision",0).put("status","in_progress")
                    .put("values",JSONObject().put("tripId",tripId)).put("operationId",UUID.randomUUID().toString())
                    .put("updatedAt",now)
                val envelope=JSONObject().put("id",id).put("schemaVersion",1).put("createdAt",now).put("updatedAt",now)
                    .put("source","android").put("revision",1).put("data",copy)
                db.records().put(StoredRecord(id,envelope.toString(),1,now))
                result=copy
            }
        }
        return result?:error("form_working_copy_unavailable")
    }

    fun updateCancellationFeeDraft(db:LocalDatabase,tripId:String,feePaise:Long?,expectedRevision:Int?=null):Int {
        require(feePaise==null||TripFinancialRules.isValidPaise(feePaise)) { "cancellation_fee_must_be_non_negative_integer_paise" }
        var savedRevision=-1
        db.runInTransaction {
            val id=draftRecordId(tripId)
            val row=db.records().get(id)?:error("form_working_copy_missing")
            val envelope=JSONObject(row.json)
            val copy=envelope.optJSONObject("data")?:error("form_working_copy_invalid")
            validateFinancialWorkingCopy(copy,"work.trip-cancellation-fee",tripId,setOf("in_progress"))
            if(expectedRevision!=null) require(copy.optInt("revision",-1)==expectedRevision) { "form_copy_revision_conflict" }
            val values=JSONObject(copy.optJSONObject("values")?.toString()?: "{}").put("tripId",tripId)
            if(feePaise==null)values.remove("cancellationFeePaise") else values.put("cancellationFeePaise",feePaise)
            val now=Instant.now().toString()
            copy.put("revision",copy.optInt("revision")+1).put("values",values).put("updatedAt",now)
            envelope.put("revision",envelope.optInt("revision")+1).put("updatedAt",now).put("data",copy)
            db.records().put(StoredRecord(id,envelope.toString(),row.schemaVersion,now))
            savedRevision=copy.optInt("revision")
        }
        return savedRevision
    }

    fun submitCancellationFee(db:LocalDatabase,tripId:String,feePaise:Long):JSONObject {
        require(tripId.matches(Regex("[A-Za-z0-9_-]{1,128}"))) { "trip_id_invalid" }
        TripFinancialRules.validateCancellationFee(feePaise)
        ensureCancellationFeeDraft(db,tripId)
        var result:JSONObject?=null
        db.runInTransaction {
            val obligationId="work:trip-financial-obligation:$tripId"
            val obligationRow=db.records().get(obligationId)?:error("cancellation_fee_obligation_missing")
            val envelope=JSONObject(obligationRow.json)
            val data=envelope.optJSONObject("data")?:error("cancellation_fee_obligation_invalid")
            require(data.optString("kind")=="cancellation_fee"&&data.optString("tripId")==tripId) { "cancellation_fee_obligation_invalid" }
            val copyId=draftRecordId(tripId)
            val copyRow=db.records().get(copyId)?:error("form_working_copy_missing")
            val copyEnvelope=JSONObject(copyRow.json)
            val copy=copyEnvelope.optJSONObject("data")?:error("form_working_copy_invalid")
            validateFinancialWorkingCopy(copy,"work.trip-cancellation-fee",tripId,setOf("in_progress","pending","submitted"))
            val operationId=copy.optString("operationId")
            require(operationId.matches(Regex("[A-Za-z0-9_-]{1,128}"))) { "form_operation_identity_invalid" }
            val submittedValues=JSONObject().put("cancellationFeePaise",feePaise)
            val values=copy.optJSONObject("values")?:error("form_working_copy_invalid")
            require(values.has("cancellationFeePaise")&&values.optLong("cancellationFeePaise",-1L)==feePaise) { "cancellation_fee_draft_mismatch" }
            val copyStatus=copy.optString("status")
            require(copyStatus in setOf("in_progress","pending","submitted")) { "form_working_copy_invalid" }
            val pendingSubmittedAt=if(copyStatus=="pending")
                pendingSubmissionAt(copy,"work.trip-cancellation-fee",tripId,submittedValues) else null
            if(data.optString("status")=="submitted") {
                require(data.optLong("feePaise",-1L)==feePaise&&data.optString("operationId")==operationId) { "cancellation_fee_already_submitted" }
                requireFinancialContinuation(db,tripId,"cancellation_fee",data.optString("cancellationEventId"))
                if(copyStatus!="submitted") {
                    val now=Instant.now().toString()
                    copy.put("status","submitted").put("revision",copy.optInt("revision")+1).put("updatedAt",now)
                    copyEnvelope.put("revision",copyEnvelope.optInt("revision")+1).put("updatedAt",now).put("data",copy)
                    db.records().put(StoredRecord(copyId,copyEnvelope.toString(),copyRow.schemaVersion,now))
                }
                result=envelope
                return@runInTransaction
            }
            require(data.optString("status")=="pending") { "cancellation_fee_obligation_invalid" }
            require(copyStatus!="submitted") { "form_working_copy_invalid" }
            val createdBy = DriverWorkflowIdentity.resolveDriverAuthor(db, JSONObject(), DriverWorkflowStore.snapshot(db))
            val now=pendingSubmittedAt?:Instant.now().toString()
            data.put("status","submitted").put("feePaise",feePaise).put("operationId",operationId).put("submittedAt",now)
            if (!envelope.has("createdBy") || envelope.isNull("createdBy")) envelope.put("createdBy", createdBy)
            envelope.put("updatedBy", createdBy)
            envelope.put("revision",envelope.optInt("revision")+1).put("updatedAt",now).put("data",data)
            copy.put("status","submitted").put("revision",copy.optInt("revision")+1).put("updatedAt",now)
            copyEnvelope.put("revision",copyEnvelope.optInt("revision")+1).put("updatedAt",now).put("data",copy)
            db.records().put(StoredRecord(obligationId,envelope.toString(),obligationRow.schemaVersion,now))
            db.records().put(StoredRecord(copyId,copyEnvelope.toString(),copyRow.schemaVersion,now))
            createFinancialContinuation(db,tripId,"cancellation_fee",data.optString("cancellationEventId"),now)
            result=envelope
        }
        return result?:error("cancellation_fee_not_submitted")
    }

    fun createPendingCompletedRideObligation(db:LocalDatabase,tripId:String,eventId:String,now:String,tripContext:JSONObject?) {
        require(tripId.matches(Regex("[A-Za-z0-9_-]{1,128}"))) { "completed_trip_identity_missing" }
        val id="work:trip-financial-obligation:$tripId"
        require(db.records().get(id)==null) { "trip_financial_obligation_already_exists" }
        val data=JSONObject().put("schemaVersion",1).put("tripId",tripId).put("kind","completed_ride_financials")
            .put("status","pending").put("endRideEventId",eventId).put("createdAt",now)
        tripContext?.let { data.put("tripContext",JSONObject(it.toString())) }
        val envelope=JSONObject().put("id",id).put("schemaVersion",1).put("createdAt",now).put("updatedAt",now)
            .put("source","android").put("revision",1).put("data",data)
        db.records().put(StoredRecord(id,envelope.toString(),1,now))
    }

    fun pendingCompletedRideFinancialObligations(db:LocalDatabase):List<JSONObject> =
        db.records().list().filter { row ->
            row.id.startsWith("work:trip-financial-obligation:") &&
                JSONObject(row.json).optJSONObject("data")?.let {
                    it.optString("kind")=="completed_ride_financials" && it.optString("status")=="pending"
                }==true
        }.map { JSONObject(it.json) }

    fun ensureCompletedTripFinancialDraft(db:LocalDatabase,tripId:String):JSONObject {
        require(tripId.matches(Regex("[A-Za-z0-9_-]{1,128}"))) { "trip_id_invalid" }
        var result:JSONObject?=null
        db.runInTransaction {
            val id="__sam_travels_form_working_copy__:work.trip-completed-financials:$tripId"
            val existing=db.records().get(id)
            if(existing!=null) {
                val copy=JSONObject(existing.json).optJSONObject("data")?:error("form_working_copy_invalid")
                validateFinancialWorkingCopy(copy,"work.trip-completed-financials",tripId,setOf("in_progress","pending","submitted"))
                result=copy
            } else {
                val now=Instant.now().toString()
                val copy=JSONObject().put("formId","work.trip-completed-financials").put("formVersion",1)
                    .put("instanceId",tripId).put("revision",0).put("status","in_progress")
                    .put("values",JSONObject().put("tripId",tripId)).put("operationId",UUID.randomUUID().toString())
                    .put("updatedAt",now)
                val envelope=JSONObject().put("id",id).put("schemaVersion",1).put("createdAt",now).put("updatedAt",now)
                    .put("source","android").put("revision",1).put("data",copy)
                db.records().put(StoredRecord(id,envelope.toString(),1,now))
                result=copy
            }
        }
        return result?:error("form_working_copy_unavailable")
    }

    fun updateCompletedTripFinancialDraft(db:LocalDatabase,tripId:String,values:JSONObject,expectedRevision:Int?=null):Int {
        TripFinancialRules.validateCompletedFinancialValues(values,tripId,true,false)
        var savedRevision=-1
        db.runInTransaction {
            val id="__sam_travels_form_working_copy__:work.trip-completed-financials:$tripId"
            val row=db.records().get(id)?:error("form_working_copy_missing")
            val envelope=JSONObject(row.json)
            val copy=envelope.optJSONObject("data")?:error("form_working_copy_invalid")
            validateFinancialWorkingCopy(copy,"work.trip-completed-financials",tripId,setOf("in_progress"))
            if(expectedRevision!=null) require(copy.optInt("revision",-1)==expectedRevision) { "form_copy_revision_conflict" }
            val now=Instant.now().toString()
            copy.put("revision",copy.optInt("revision")+1).put("values",JSONObject(values.toString()).put("tripId",tripId)).put("updatedAt",now)
            envelope.put("revision",envelope.optInt("revision")+1).put("updatedAt",now).put("data",copy)
            db.records().put(StoredRecord(id,envelope.toString(),row.schemaVersion,now))
            savedRevision=copy.optInt("revision")
        }
        return savedRevision
    }

    fun submitCompletedTripFinancials(db:LocalDatabase,tripId:String,values:JSONObject):JSONObject {
        TripFinancialRules.validateCompletedFinancialValues(values,tripId,false,true)
        ensureCompletedTripFinancialDraft(db,tripId)
        var result:JSONObject?=null
        db.runInTransaction {
            val id="work:trip-financial-obligation:$tripId"
            val row=db.records().get(id)?:error("completed_trip_financial_obligation_missing")
            val envelope=JSONObject(row.json)
            val data=envelope.optJSONObject("data")?:error("completed_trip_financial_obligation_invalid")
            require(data.optString("kind")=="completed_ride_financials"&&data.optString("tripId")==tripId) { "completed_trip_financial_obligation_invalid" }
            val copyId="__sam_travels_form_working_copy__:work.trip-completed-financials:$tripId"
            val copyRow=db.records().get(copyId)?:error("form_working_copy_missing")
            val copyEnvelope=JSONObject(copyRow.json)
            val copy=copyEnvelope.optJSONObject("data")?:error("form_working_copy_invalid")
            validateFinancialWorkingCopy(copy,"work.trip-completed-financials",tripId,setOf("in_progress","pending","submitted"))
            val copyValues=copy.optJSONObject("values")?:error("form_working_copy_invalid")
            val operationId=copy.optString("operationId")
            require(operationId.matches(Regex("[A-Za-z0-9_-]{1,128}"))) { "form_operation_identity_invalid" }
            val expectedFormValues=JSONObject(values.toString())
            val copyStatus=copy.optString("status")
            require(copyStatus in setOf("in_progress","pending","submitted")) { "form_working_copy_invalid" }
            val pendingSubmittedAt=if(copyStatus=="pending")
                pendingSubmissionAt(copy,"work.trip-completed-financials",tripId,expectedFormValues) else null
            if(data.optString("status")=="submitted") {
                require(data.optString("operationId")==operationId&&sameCompletedTripFinancialValues(data,values)) { "completed_trip_financials_already_submitted" }
                requireFinancialContinuation(db,tripId,"completed_ride_financials",data.optString("endRideEventId"))
                if(copyStatus!="submitted") {
                    require(sameCompletedTripFinancialValues(copyValues,values)) { "completed_trip_financial_draft_mismatch" }
                    val now=Instant.now().toString()
                    copy.put("status","submitted").put("revision",copy.optInt("revision")+1).put("updatedAt",now)
                    copyEnvelope.put("revision",copyEnvelope.optInt("revision")+1).put("updatedAt",now).put("data",copy)
                    db.records().put(StoredRecord(copyId,copyEnvelope.toString(),copyRow.schemaVersion,now))
                }
                result=envelope
                return@runInTransaction
            }
            require(data.optString("status")=="pending") { "completed_trip_financial_obligation_invalid" }
            require(copyStatus!="submitted") { "form_working_copy_invalid" }
            val createdBy = DriverWorkflowIdentity.resolveDriverAuthor(db, JSONObject(), DriverWorkflowStore.snapshot(db))
            require(sameCompletedTripFinancialValues(copyValues,values)) { "completed_trip_financial_draft_mismatch" }
            val now=pendingSubmittedAt?:Instant.now().toString()
            listOf("farePaise","tollPaise","tollPayer","parkingPaise","parkingPayer").forEach { key ->
                if(values.has(key))data.put(key,values.get(key)) else data.remove(key)
            }
            data.put("status","submitted").put("operationId",operationId).put("submittedAt",now)
            if (!envelope.has("createdBy") || envelope.isNull("createdBy")) envelope.put("createdBy", createdBy)
            envelope.put("updatedBy", createdBy)
            envelope.put("revision",envelope.optInt("revision")+1).put("updatedAt",now).put("data",data)
            copy.put("status","submitted").put("revision",copy.optInt("revision")+1).put("updatedAt",now)
            copyEnvelope.put("revision",copyEnvelope.optInt("revision")+1).put("updatedAt",now).put("data",copy)
            db.records().put(StoredRecord(id,envelope.toString(),row.schemaVersion,now))
            db.records().put(StoredRecord(copyId,copyEnvelope.toString(),copyRow.schemaVersion,now))
            createFinancialContinuation(db,tripId,"completed_ride_financials",data.optString("endRideEventId"),now)
            result=envelope
        }
        return result?:error("completed_trip_financials_not_submitted")
    }

    private fun sameCompletedTripFinancialValues(left:JSONObject,right:JSONObject):Boolean =
        listOf("farePaise","tollPaise","tollPayer","parkingPaise","parkingPayer").all { key ->
            if(left.has(key)!=right.has(key)) false else !left.has(key)||left.opt(key).toString()==right.opt(key).toString()
        }


}
