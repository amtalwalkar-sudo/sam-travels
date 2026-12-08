package `in`.samtravels.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class DriverFinancialAmountPolicyTest {
    @Test fun parsesRupeesIntoExactPaise() {
        assertEquals(12345L, DriverFinancialAmountPolicy.parsePaise("123.45"))
        assertEquals(1200L, DriverFinancialAmountPolicy.parsePaise("12"))
        assertEquals(0L, DriverFinancialAmountPolicy.parsePaise("0"))
    }

    @Test fun rejectsInvalidOrOverPrecisionAmounts() {
        listOf("", ".", "-1", "1.234", "1.", " 1", "1 ").forEach {
            assertNull("Expected '$it' to be rejected", DriverFinancialAmountPolicy.parsePaise(it))
        }
    }

    @Test fun formatsPaiseWithTwoDecimalPlaces() {
        assertEquals("123.45", DriverFinancialAmountPolicy.formatPaise(12345L))
        assertEquals("0.00", DriverFinancialAmountPolicy.formatPaise(0L))
    }
}
