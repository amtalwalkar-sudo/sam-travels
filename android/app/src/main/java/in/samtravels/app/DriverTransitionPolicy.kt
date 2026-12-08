package `in`.samtravels.app

import org.json.JSONObject
import java.time.Instant

/** Pure driver transition and GPS policy shared by native persistence callers. */
object DriverTransitionPolicy {
    fun swipeEvent(state: String): String? = when (state) {
        "shift_active" -> "trip_create"
        "going_to_pickup" -> "start_ride"
        "trip_active" -> "end_ride"
        else -> null
    }

    fun target(state: String, event: String): String? = when (event) {
        "shift_start" -> if (state == "idle") "shift_active" else null
        "shift_end" -> if (state == "shift_active") "idle" else null
        "shift_rotate" -> if (state == "shift_active") "shift_active" else null
        "trip_create" -> if (state == "shift_active") "going_to_pickup" else null
        "start_ride" -> if (state == "going_to_pickup") "trip_active" else null
        "end_ride" -> if (state == "trip_active") "shift_active" else null
        "cancel_ride" -> if (state == "going_to_pickup") "shift_active" else null
        "trip_start" -> if (state == "shift_active" || state == "approach_active") "trip_active" else null
        "trip_end", "ride_cancel" -> if (state == "trip_active" || state == "approach_active") "shift_active" else null
        else -> null
    }

    fun validateGpsEvidence(gps: JSONObject, transitionAtValue: String, now: Instant = Instant.now()) {
        val latitude = gps.optDouble("latitude", Double.NaN)
        val longitude = gps.optDouble("longitude", Double.NaN)
        val accuracy = gps.optDouble("horizontalAccuracyM", Double.NaN)
        require(gps.optString("provider").isNotBlank()) { "invalid_gps_provider" }
        val fixAt = runCatching { Instant.parse(gps.getString("fixAt")).toEpochMilli() }.getOrElse {
            throw IllegalArgumentException("invalid_gps_timestamp")
        }
        val reason = LocationEvidencePolicy.failureReason(
            latitude, longitude, accuracy, fixAt, transitionAtValue, now.toEpochMilli(),
        )
        val error = when (reason) {
            "invalid_coordinates" -> "invalid_gps_coordinates"
            "invalid_accuracy", "accuracy_exceeds_50m" -> "gps_accuracy_exceeds_50m"
            "fix_from_future" -> "gps_fix_from_future"
            "fix_outside_30s_window" -> "gps_fix_outside_30s_window"
            "invalid_transition_timestamp" -> "invalid_transition_timestamp"
            null -> null
            else -> "invalid_gps_evidence"
        }
        require(error == null) { error ?: "invalid_gps_evidence" }
    }

    /** Candidate fixes are sampled repeatedly; only evidence satisfying the event policy may finish acquisition. */
    fun isAcceptableGpsEvidence(gps: JSONObject, transitionAtValue: String, now: Instant = Instant.now()): Boolean =
        runCatching {
            validateGpsEvidence(gps, transitionAtValue, now)
            true
        }.getOrDefault(false)

}
