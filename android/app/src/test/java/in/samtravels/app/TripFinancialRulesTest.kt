package `in`.samtravels.app

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class TripFinancialRulesTest {
    @Test fun rupeeParserConvertsOnlyNonNegativePaisePrecision() {
        assertEquals(0L, TripFinancialRules.parseRupeesToPaise("0"))
        assertEquals(1230L, TripFinancialRules.parseRupeesToPaise("12.3"))
        assertEquals(1234L, TripFinancialRules.parseRupeesToPaise("12.34"))
        assertEquals(0L, TripFinancialRules.parseRupeesToPaise("0.00"))
        listOf("", "-1", "+1", ".50", "1.", "1.234", "1e2", " 1", "90071992547409.92")
            .forEach { value -> assertEquals("must reject '$value'", null, TripFinancialRules.parseRupeesToPaise(value)) }
    }

    @Test fun completedTripSubmissionRulesRequireFareAndOptionalPayers() {
        assertTrue(runCatching {
            TripFinancialRules.validateCompletedFinancialValues(JSONObject().put("farePaise", 0L), "trip_1", false, true)
        }.isSuccess)
        assertFalse(runCatching {
            TripFinancialRules.validateCompletedFinancialValues(JSONObject(), "trip_1", false, true)
        }.isSuccess)
        assertFalse(runCatching {
            TripFinancialRules.validateCompletedFinancialValues(
                JSONObject().put("farePaise", 100L).put("tollPaise", 50L), "trip_1", false, true,
            )
        }.isSuccess)
        assertTrue(runCatching {
            TripFinancialRules.validateCompletedFinancialValues(
                JSONObject().put("farePaise", 100L).put("tollPaise", 50L).put("tollPayer", "customer"),
                "trip_1", false, true,
            )
        }.isSuccess)
    }

    @Test fun cancellationFeeUsesSamePaiseBoundsIncludingZero() {
        assertTrue(runCatching { TripFinancialRules.validateCancellationFee(0L) }.isSuccess)
        assertTrue(runCatching { TripFinancialRules.validateCancellationFee(TripFinancialRules.MAX_SAFE_INTEGER_PAISE) }.isSuccess)
        assertFalse(runCatching { TripFinancialRules.validateCancellationFee(-1L) }.isSuccess)
        assertFalse(runCatching { TripFinancialRules.validateCancellationFee(TripFinancialRules.MAX_SAFE_INTEGER_PAISE + 1L) }.isSuccess)
    }
}
