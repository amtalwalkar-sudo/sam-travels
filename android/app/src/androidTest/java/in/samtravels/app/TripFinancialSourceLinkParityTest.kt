package `in`.samtravels.app

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class TripFinancialSourceLinkParityTest {
    private val fixture by lazy {
        JSONObject(InstrumentationRegistry.getInstrumentation().context.assets
            .open("trip-financial-source-link-v1.json").bufferedReader().use { it.readText() })
    }

    @Test fun sourceLinkClassificationMatchesSharedFixture() {
        val rows = fixture.getJSONArray("cases")
        for (index in 0 until rows.length()) {
            val row = rows.getJSONObject(index)
            val obligation = JSONObject().put("schemaVersion", 1)
                .put("tripId", row.getString("tripId")).put("kind", row.getString("kind"))
            if (row.getString("kind") == "completed_ride_financials") {
                obligation.put("endRideEventId", row.getString("terminalEventId"))
            } else {
                obligation.put("cancellationEventId", row.getString("terminalEventId"))
            }
            if (row.has("tripContext") && !row.isNull("tripContext")) {
                obligation.put("tripContext", JSONObject(row.getJSONObject("tripContext").toString()))
            }
            val sourceRows = row.getJSONArray("events")
            val events = (0 until sourceRows.length()).map { eventIndex ->
                JSONObject(sourceRows.getJSONObject(eventIndex).toString())
            }
            assertEquals(row.getString("id"), row.getString("expected"),
                TripFinancialBackupValidator.classify(obligation, events))
        }
    }
}
