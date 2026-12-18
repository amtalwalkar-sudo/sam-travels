package `in`.samtravels.app

import androidx.test.ext.junit.runners.AndroidJUnit4
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class WorkDistanceRulesParityTest {
    private val fixture by lazy {
        JSONObject(androidx.test.platform.app.InstrumentationRegistry.getInstrumentation()
            .context.assets.open("work-distance-rules-v1.json").bufferedReader().use { it.readText() })
    }

    @Test fun shiftStartRulesMatchSharedFixture() {
        val rows = fixture.getJSONArray("shiftStartCases")
        for (index in 0 until rows.length()) {
            val row = rows.getJSONObject(index)
            val previous = row.optLongOrNull("previousConfirmedKm")
            val providedPrevious = row.optLongOrNull("providedPreviousKm")
            val providedPersonal = row.optLongOrNull("providedPersonalKm")
            assertEquals(row.getString("id"), row.getBoolean("valid"),
                WorkDistanceRules.isValidShiftStart(previous, row.getLong("readingKm"), providedPrevious, providedPersonal))
        }
    }

    @Test fun shiftEndRulesMatchSharedFixture() {
        val rows = fixture.getJSONArray("shiftEndCases")
        for (index in 0 until rows.length()) {
            val row = rows.getJSONObject(index)
            val result = WorkDistanceRules.calculateShiftBusinessKm(
                row.getLong("startOdometerKm"), row.getLong("readingKm"), row.getLong("providedBusinessKm"),
            )
            assertEquals(row.getString("id"), row.getBoolean("valid"), result != null)
            if (row.getBoolean("valid")) assertEquals(row.getLong("businessKm"), result)
        }
    }

    @Test fun allocationRulesMatchSharedFixture() {
        val rows = fixture.getJSONArray("allocationCases")
        for (index in 0 until rows.length()) {
            val row = rows.getJSONObject(index)
            assertEquals(row.getString("id"), row.getString("expected"), WorkDistanceRules.classifyAllocation(
                row.getString("startOperationalDate"), row.getString("endOperationalDate"), row.getBoolean("rotation"),
            ))
        }
    }

    @Test fun dailyTotalsRulesMatchSharedFixture() {
        val rows = fixture.getJSONArray("aggregateCases")
        for (index in 0 until rows.length()) {
            val row = rows.getJSONObject(index)
            val entries = row.getJSONArray("entries")
            val values = (0 until entries.length()).map { index ->
                val entry = entries.getJSONObject(index)
                entry.getLong("businessKm") to entry.getString("allocationStatus")
            }
            val totals = WorkDistanceRules.reconcileDailyDistance(values)
            assertEquals(row.getLong("expectedTotalBusinessKm"), totals.totalBusinessKm)
            assertEquals(row.getLong("expectedUnallocatedBusinessKm"), totals.unallocatedBusinessKm)
            assertEquals(row.getBoolean("fullyAllocated"), totals.fullyAllocated)
        }
    }

    private fun JSONObject.optLongOrNull(key: String): Long? =
        if (!has(key) || isNull(key)) null else getLong(key)
}
