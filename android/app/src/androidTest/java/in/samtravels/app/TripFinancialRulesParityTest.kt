package `in`.samtravels.app

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class TripFinancialRulesParityTest {
    private val fixture by lazy {
        JSONObject(InstrumentationRegistry.getInstrumentation().context.assets
            .open("trip-financial-facts-v1.json").bufferedReader().use { it.readText() })
    }

    @Test fun completedFinancialValidationMatchesSharedFixture() {
        val rows = fixture.getJSONArray("completedFinancialCases")
        for (index in 0 until rows.length()) {
            val row = rows.getJSONObject(index)
            val valid = runCatching {
                TripFinancialRules.validateCompletedFinancialValues(
                    JSONObject(row.getJSONObject("values").toString()),
                    "trip-fixture-1",
                    allowMissingFare = false,
                    enforcePayers = true,
                )
            }.isSuccess
            assertEquals(row.getString("id"), row.getBoolean("valid"), valid)
        }
    }

    @Test fun cancellationFeeValidationMatchesSharedFixture() {
        val rows = fixture.getJSONArray("cancellationFeeCases")
        for (index in 0 until rows.length()) {
            val row = rows.getJSONObject(index)
            val valid = runCatching {
                TripFinancialRules.validateCancellationFee(row.getLong("feePaise"))
            }.isSuccess
            assertEquals(row.getString("id"), row.getBoolean("valid"), valid)
        }
    }

    @Test fun safeIntegerPaiseBoundaryMatchesSharedFixture() {
        assertEquals(fixture.getLong("maxSafeIntegerPaise"), TripFinancialRules.MAX_SAFE_INTEGER_PAISE)
    }
}
