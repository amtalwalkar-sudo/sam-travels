package `in`.samtravels.app

import org.json.JSONObject
import java.time.Instant
import java.util.UUID

/**
 * Durable application boundary shared by the PWA bridge and native overlay.
 *
 * This class owns command authorization, durable command creation, recovery
 * preparation, and committed workflow execution. Presentation hosts may
 * acquire platform location evidence, but they do not decide workflow rules.
 */
internal class DriverWorkflowEngine(private val db: LocalDatabase) {

    sealed interface Recovery {
        data object None : Recovery
        data class LocationRequired(val intent: JSONObject) : Recovery
        data class AttentionRequired(val intent: JSONObject, val reason: String) : Recovery
    }

    fun snapshot(): JSONObject {
        NativeStartupRecovery.ensure(db)
        return DriverWorkflowStore.snapshot(db)
    }

    /** Validated workflow read models; presentation adapters never query the store directly. */
    fun pendingIntents(): List<JSONObject> {
        NativeStartupRecovery.ensure(db)
        return DriverWorkflowStore.listPending(db)
    }

    fun intents(): List<JSONObject> {
        NativeStartupRecovery.ensure(db)
        return DriverWorkflowStore.listIntents(db)
    }

    fun events(): List<JSONObject> {
        NativeStartupRecovery.ensure(db)
        return DriverWorkflowStore.listEvents(db)
    }

    fun eventTypeForIntent(eventId: String): String {
        NativeStartupRecovery.ensure(db)
        return DriverWorkflowStore.eventTypeForIntent(db, eventId)
    }

    fun hasPendingRecovery(): Boolean {
        return pendingIntents().isNotEmpty()
    }

    /** Expired attention items are intentionally excluded from location retry readiness. */
    fun hasRecoverableLocation(): Boolean {
        NativeStartupRecovery.ensure(db)
        return DriverWorkflowStore.firstRecoverableIntent(db) != null
    }

    /**
     * Recover an already-authorised command regardless of which presentation
     * originally created it. This is deliberately separate from queueCommand:
     * recovery does not grant the overlay authority to originate shift commands.
     */
    fun prepareRecovery(originSurface: String? = null, retryAttention: Boolean = false): Recovery {
        NativeStartupRecovery.ensure(db)
        val eligible = DriverWorkflowStore.listPending(db).filter { intent ->
            originSurface == null ||
                intent.optJSONObject("command")?.optString("originSurface") == originSurface
        }
        val intent = eligible.firstOrNull { it.optString("status") == "pending_location" }
            ?: eligible.firstOrNull { it.optString("status") == "needs_attention" }
            ?: return Recovery.None
        val command = intent.optJSONObject("command") ?: error("pending_command_missing")
        val eventId = command.optString("eventId")
        require(eventId.isNotBlank()) { "pending_command_identity_missing" }

        if (intent.optString("status") == "needs_attention") {
            val reason = intent.optString("reason").ifBlank { "recovery_requires_attention" }
            if (reason == "gps_recovery_window_expired" || !retryAttention) {
                return Recovery.AttentionRequired(JSONObject(intent.toString()), reason)
            }
        }
        if (!isRecoveryWindowOpen(command.getString("transitionAt"))) {
            DriverWorkflowStore.markNeedsAttention(db, eventId, "gps_recovery_window_expired")
            val retained = DriverWorkflowStore.listIntents(db).first {
                it.optJSONObject("command")?.optString("eventId") == eventId
            }
            return Recovery.AttentionRequired(retained, "gps_recovery_window_expired")
        }

        // reactivate() is transactional and revision-checked. Replaying the
        // same event ID cannot create a second transition or financial write.
        return Recovery.LocationRequired(DriverWorkflowStore.reactivate(db, eventId))
    }

    fun queueCommand(command: JSONObject, continuationId: String? = null): JSONObject {
        val eventType = command.optString("eventType")
        val origin = command.optString("originSurface")
        when {
            eventType in SHIFT_EVENTS -> require(origin == "pwa") { "shift_command_requires_pwa_origin" }
            origin == "native_overlay" -> require(eventType in TRIP_EVENTS) {
                "overlay_may_only_originate_trip_commands"
            }
        }
        NativeStartupRecovery.ensure(db)
        return DriverWorkflowStore.queue(db, command, continuationId = continuationId)
    }

    /** Creates and durably queues a permitted overlay trip command from current committed state. */
    fun queueOverlayTripTransition(eventType: String): JSONObject {
        require(eventType in TRIP_EVENTS) { "overlay_may_only_originate_trip_commands" }
        NativeStartupRecovery.ensure(db)
        if (eventType == "trip_create") {
            val outstandingContinuations = DriverFinancialContinuationStore.list(db)
                .filter { it.optJSONObject("data")?.optString("status") != "completed" }
            if (outstandingContinuations.isNotEmpty()) {
                // This method is reached only from an explicit overlay gesture.
                // The store binds the trip_create to the submitted obligation,
                // preserves an in-flight event ID for retry, and records the
                // attempt before GPS acquisition begins.
                return DriverFinancialContinuationStore.prepareNextAttempt(db)
                    ?: error("trip_financial_continuation_not_ready")
            }
        }
        val current = snapshot()
        val id = UUID.randomUUID().toString()
        val command = JSONObject()
            .put("schemaVersion", 1)
            .put("commandId", id)
            .put("eventId", id)
            .put("eventType", eventType)
            .put("originSurface", "native_overlay")
            .put("transitionAt", Instant.now().toString())
            .put("expectedPriorState", current.optString("state"))
            .put("expectedRevision", current.optInt("revision"))
            .put("idempotencyKey", id)
            .put("workflowVersion", 2)
        return queueCommand(command)
    }

    /** Shared GPS acquisition deadline derived from the original gesture timestamp. */
    fun remainingLocationWindowMillis(transitionAt: String, now: Instant = Instant.now()): Long =
        DriverRecoveryPolicy.remainingGpsWindowMillis(transitionAt, now)

    /** Shared evidence gate used by every presentation host before committing a command. */
    fun acceptsLocationEvidence(gps: JSONObject, transitionAt: String, now: Instant = Instant.now()): Boolean =
        DriverTransitionPolicy.isAcceptableGpsEvidence(gps, transitionAt, now)

    /** Recovery and live capture use the same original-event evidence window. */
    fun isRecoveryWindowOpen(transitionAt: String, now: Instant = Instant.now()): Boolean =
        DriverRecoveryPolicy.isWithinGpsWindow(transitionAt, now)

    /** Returns only after DriverWorkflowStore's Room transaction commits. */
    fun complete(eventId: String, gps: JSONObject): JSONObject {
        NativeStartupRecovery.ensure(db)
        return DriverWorkflowStore.complete(db, eventId, gps)
    }

    fun retry(eventId: String): JSONObject {
        NativeStartupRecovery.ensure(db)
        return DriverWorkflowStore.reactivate(db, eventId)
    }

    fun markNeedsAttention(eventId: String, reason: String) {
        NativeStartupRecovery.ensure(db)
        DriverWorkflowStore.markNeedsAttention(db, eventId, reason)
    }

    /** Read durable obligations and initialize form working copies through the application boundary. */
    fun pendingCancellationFeeObligation(): JSONObject? {
        NativeStartupRecovery.ensure(db)
        return DriverCancellationFeeStore.pendingObligation(db)
    }

    fun ensureCancellationFeeDraft(tripId: String): JSONObject {
        NativeStartupRecovery.ensure(db)
        return DriverCancellationFeeStore.ensureCancellationFeeDraft(db, tripId)
    }

    fun pendingTripFinancialObligations(): List<JSONObject> {
        NativeStartupRecovery.ensure(db)
        return DriverCancellationFeeStore.pendingCompletedRideFinancialObligations(db)
    }

    /** Reconcile only already-committed trip continuations; never create a trip during recovery. */
    fun reconcileFinancialContinuations() {
        NativeStartupRecovery.ensure(db)
        DriverFinancialContinuationStore.reconcileCommittedAttempts(db)
    }

    fun ensureTripFinancialDraft(tripId: String): JSONObject {
        NativeStartupRecovery.ensure(db)
        return DriverCancellationFeeStore.ensureCompletedTripFinancialDraft(db, tripId)
    }

    /** Shared form input conversion and submission validation; presentation clients never duplicate rules. */
    fun parseFinancialAmountToPaise(input: String): Long? =
        TripFinancialRules.parseRupeesToPaise(input)

    fun parseCancellationFeeToPaise(input: String): Long? =
        parseFinancialAmountToPaise(input)?.takeIf { fee ->
            runCatching { TripFinancialRules.validateCancellationFee(fee) }.isSuccess
        }

    fun canSubmitTripFinancials(tripId: String, values: JSONObject): Boolean =
        runCatching {
            TripFinancialRules.validateCompletedFinancialValues(values, tripId, false, true)
        }.isSuccess

    /** Durable trip-financial form operations; store checks remain as persistence-boundary defence. */
    fun updateTripFinancialDraft(tripId: String, values: JSONObject, expectedRevision: Int? = null): Int {
        NativeStartupRecovery.ensure(db)
        TripFinancialRules.validateCompletedFinancialValues(values, tripId, true, false)
        return DriverCancellationFeeStore.updateCompletedTripFinancialDraft(db, tripId, values, expectedRevision)
    }

    fun submitTripFinancials(tripId: String, values: JSONObject): JSONObject {
        NativeStartupRecovery.ensure(db)
        TripFinancialRules.validateCompletedFinancialValues(values, tripId, false, true)
        return DriverCancellationFeeStore.submitCompletedTripFinancials(db, tripId, values)
    }

    /**
     * Complete the native form submission through one application use case.
     * The draft write intentionally precedes the store's atomic submit transaction:
     * if submission is rejected, the driver's latest valid working copy remains recoverable.
     */
    fun submitTripFinancialForm(
        tripId: String,
        values: JSONObject,
        expectedDraftRevision: Int? = null,
    ): JSONObject {
        val currentDraft = ensureTripFinancialDraft(tripId)
        if (currentDraft.optString("status") == "in_progress") {
            updateTripFinancialDraft(tripId, values, expectedDraftRevision)
        }
        return submitTripFinancials(tripId, values)
    }

    fun updateCancellationFeeDraft(tripId: String, feePaise: Long?, expectedRevision: Int? = null): Int {
        NativeStartupRecovery.ensure(db)
        require(feePaise == null || TripFinancialRules.isValidPaise(feePaise)) {
            "cancellation_fee_must_be_non_negative_integer_paise"
        }
        return DriverCancellationFeeStore.updateCancellationFeeDraft(db, tripId, feePaise, expectedRevision)
    }

    fun submitCancellationFee(tripId: String, feePaise: Long): JSONObject {
        NativeStartupRecovery.ensure(db)
        TripFinancialRules.validateCancellationFee(feePaise)
        return DriverCancellationFeeStore.submitCancellationFee(db, tripId, feePaise)
    }

    /** Save the current cancellation-fee value and submit it through the application boundary. */
    fun submitCancellationFeeForm(
        tripId: String,
        feePaise: Long,
        expectedDraftRevision: Int? = null,
    ): JSONObject {
        val currentDraft = ensureCancellationFeeDraft(tripId)
        if (currentDraft.optString("status") == "in_progress") {
            updateCancellationFeeDraft(tripId, feePaise, expectedDraftRevision)
        }
        return submitCancellationFee(tripId, feePaise)
    }

    companion object {
        private val SHIFT_EVENTS = setOf("shift_start", "shift_end", "shift_rotate")
        private val TRIP_EVENTS = setOf(
            "trip_start", "trip_end", "ride_cancel",
            "trip_create", "start_ride", "end_ride", "cancel_ride",
        )
    }
}
