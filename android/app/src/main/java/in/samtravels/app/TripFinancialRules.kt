package `in`.samtravels.app

import org.json.JSONObject

/** Pure Kotlin mirror of the language-neutral trip financial facts contract. */
internal object TripFinancialRules {
    const val MAX_SAFE_INTEGER_PAISE = 9_007_199_254_740_991L

    fun isValidPaise(value: Long): Boolean = value in 0L..MAX_SAFE_INTEGER_PAISE

    /** Shared rupee input parser. UI adapters pass raw text; the engine owns conversion rules. */
    fun parseRupeesToPaise(value: String): Long? {
        if (!value.matches(Regex("\\d+(\\.\\d{1,2})?"))) return null
        return runCatching { java.math.BigDecimal(value).movePointRight(2).longValueExact() }
            .getOrNull()?.takeIf(::isValidPaise)
    }

    fun validateCancellationFee(value: Long) {
        require(isValidPaise(value)) { "cancellation_fee_must_be_non_negative_integer_paise" }
    }

    fun validateCompletedFinancialValues(
        values: JSONObject,
        tripId: String,
        allowMissingFare: Boolean,
        enforcePayers: Boolean,
    ) {
        require(tripId.matches(Regex("[A-Za-z0-9_-]{1,128}"))) { "trip_id_invalid" }
        if (!allowMissingFare) require(values.has("farePaise")) { "fare_required_non_negative_integer_paise" }
        if (values.has("farePaise")) {
            require(isValidPaiseValue(values.opt("farePaise"))) { "fare_required_non_negative_integer_paise" }
        }
        listOf("toll", "parking").forEach { kind ->
            val amountKey = kind + "Paise"
            val payerKey = kind + "Payer"
            if (values.has(amountKey)) {
                require(isValidPaiseValue(values.opt(amountKey))) {
                    kind + "_must_be_non_negative_integer_paise"
                }
                if (enforcePayers) require(values.optString(payerKey) in setOf("driver", "customer")) {
                    kind + "_payer_required"
                }
                if (values.has(payerKey)) require(values.optString(payerKey) in setOf("driver", "customer")) {
                    kind + "_payer_invalid"
                }
            } else require(!values.has(payerKey)) { kind + "_payer_without_amount" }
        }
    }

    private fun isValidPaiseValue(value: Any?): Boolean {
        val number = value as? Number ?: return false
        val numeric = number.toDouble()
        return numeric.isFinite() && numeric >= 0.0 &&
            numeric <= MAX_SAFE_INTEGER_PAISE.toDouble() && numeric % 1.0 == 0.0
    }
}
