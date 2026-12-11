package `in`.samtravels.app

import org.json.JSONObject

/** Presentation-facing actions; implementations own scheduling, recovery, and persistence. */
internal interface DriverFinancialFormActions {
    fun updateTripDraft(tripId: String, values: JSONObject)
    fun submitTripFinancials(tripId: String, values: JSONObject, onComplete: (String) -> Unit)
    fun updateCancellationFeeDraft(tripId: String, feePaise: Long?)
    fun submitCancellationFee(tripId: String, feePaise: Long, onComplete: (String) -> Unit)
}
