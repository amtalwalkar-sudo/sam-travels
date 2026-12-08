package `in`.samtravels.app

import java.math.BigDecimal

/** One monetary input policy shared by native driver financial forms. */
internal object DriverFinancialAmountPolicy {
    fun parsePaise(value: String): Long? {
        if (!value.matches(Regex("\\d+(\\.\\d{1,2})?"))) return null
        return runCatching { BigDecimal(value).movePointRight(2).longValueExact() }
            .getOrNull()
            ?.takeIf { it >= 0L }
    }

    fun formatPaise(value: Long): String =
        BigDecimal.valueOf(value, 2).setScale(2).toPlainString()
}
