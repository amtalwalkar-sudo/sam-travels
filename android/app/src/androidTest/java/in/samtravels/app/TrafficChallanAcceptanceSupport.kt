package `in`.samtravels.app

import org.json.JSONObject

internal object TrafficChallanAcceptanceSupport {
    fun awaitDurableDraft(db: LocalDatabase, vehicleId: String, description: String, reference: String): Boolean {
        val deadline = System.currentTimeMillis() + 15000
        while (System.currentTimeMillis() < deadline) {
            val ready = db.records().list().any { row ->
                if (!row.id.startsWith("__sam_travels_form_working_copy__:admin.traffic-challan:")) false else {
                    val data = JSONObject(row.json).getJSONObject("data")
                    val values = data.optJSONObject("values")
                    data.optString("status") == "in_progress" && values != null &&
                        values.optString("businessDate") == "2026-11-15" &&
                        values.optString("vehicleId") == vehicleId &&
                        values.optDouble("amountRupees") == 300.0 &&
                        values.optString("description") == description &&
                        values.optString("reference") == reference &&
                        values.optString("paymentStatus") == "paid"
                }
            }
            if (ready) return true
            Thread.sleep(100)
        }
        return false
    }
}
