package `in`.samtravels.app

import org.json.JSONArray
import org.json.JSONObject

/** Deterministic mirror of the language-neutral offline command conflict policy. */
internal object OperationalTruthPolicy {
    data class KnownCommand(val command: JSONObject, val status: String, val reason: String? = null)

    fun classify(
        incoming: JSONObject,
        known: List<KnownCommand>,
        currentRevision: Int,
        currentState: String,
    ): String {
        val eventId = incoming.optString("eventId")
        val sameEvent = known.firstOrNull { it.command.optString("eventId") == eventId }
        if (sameEvent != null) {
            return if (canonical(sameEvent.command) == canonical(incoming)) "idempotent_replay" else "identity_conflict"
        }
        if (known.any {
                it.command.optString("commandId") == incoming.optString("commandId") ||
                    it.command.optString("idempotencyKey") == incoming.optString("idempotencyKey")
            }) return "identity_conflict"
        if (incoming.optInt("expectedRevision", -1) != currentRevision ||
            incoming.optString("expectedPriorState") != currentState) return "stale_revision"
        if (known.any {
                it.command.optInt("expectedRevision", -1) == incoming.optInt("expectedRevision", -2) &&
                    (it.status == "pending_location" || (it.status == "needs_attention" && it.reason != "gps_recovery_window_expired"))
            }) return "competing_revision_conflict"
        return "accept"
    }

    fun canonicalPayload(value: Any?): String = canonical(value)

    private fun canonical(value: Any?): String = when (value) {
        null, JSONObject.NULL -> "null"
        is JSONObject -> {
            val keys = value.keys().asSequence().toList().sorted()
            keys.joinToString(prefix = "{", postfix = "}") { key ->
                JSONObject.quote(key) + ":" + canonical(value.opt(key))
            }
        }
        is JSONArray -> (0 until value.length()).joinToString(prefix = "[", postfix = "]") {
            canonical(value.opt(it))
        }
        is String -> JSONObject.quote(value)
        is Number, is Boolean -> value.toString()
        else -> JSONObject.quote(value.toString())
    }
}
