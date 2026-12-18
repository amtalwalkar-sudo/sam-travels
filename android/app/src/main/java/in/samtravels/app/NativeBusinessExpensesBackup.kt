package `in`.samtravels.app

import org.json.JSONObject
import java.time.Instant
import java.time.ZoneId
import java.util.UUID

/** Native backup/restore validation for the shared Business Expenses source records. */
internal object NativeBusinessExpensesBackup {
    private const val PARTICIPANT_ID = "business-expenses-records"
    private const val FEATURE_ID = "business-expenses"
    private const val PREFIX = "feature:business-expenses:"
    private const val FUEL_PREFIX = PREFIX + "fuel:"
    private const val ENTRY_PREFIX = PREFIX + "entry:"
    @Volatile private var processRegistration: AutoCloseable? = null

    @Synchronized
    fun ensureRegistered() {
        if (processRegistration == null || PARTICIPANT_ID !in NativeBackupCoverage.registeredParticipantIds()) {
            processRegistration = register()
        }
    }

    private fun integer(data: JSONObject, key: String, minimum: Long = 1L): Long {
        val value = data.opt(key)
        require(value is Number && value.toDouble() == value.toLong().toDouble() && value.toLong() >= minimum) {
            "business_expense_field_invalid:$key"
        }
        return value.toLong()
    }

    private fun validDate(value: String): Boolean =
        runCatching { java.time.LocalDate.parse(value).toString() == value }.getOrDefault(false)

    internal fun fuelBusinessDateFromInstant(value: String): String {
        return Instant.parse(value).atZone(ZoneId.of("Asia/Kolkata")).toLocalDate().toString()
    }

    internal fun operationalDateFromInstant(value: String): String {
        val local = Instant.parse(value).atZone(ZoneId.of("Asia/Kolkata"))
        return (if (local.hour < 4) local.toLocalDate().minusDays(1) else local.toLocalDate()).toString()
    }

    private fun validUuid(value: String): Boolean =
        runCatching { UUID.fromString(value).toString() == value.lowercase() }.getOrDefault(false)

    internal fun validateFuel(data: JSONObject, id: String) {
        val keys = setOf("schemaVersion", "kind", "id", "revision", "businessDate", "occurredAt",
            "vehicleId", "odometerKm", "pricePaisePerKg", "amountPaise", "partialRefill")
        val optional = setOf("locationEvidence")
        val actualKeys = data.keys().asSequence().toSet()
        require(actualKeys.containsAll(keys) && actualKeys.all { it in keys || it in optional } && data.optInt("schemaVersion", -1) == 1 &&
            data.optString("kind") == "fuel_purchase" && data.optString("id") == id &&
            id.startsWith(FUEL_PREFIX) && validUuid(id.removePrefix(FUEL_PREFIX)) &&
            integer(data, "revision") == 1L && validDate(data.optString("businessDate")) &&
            data.optString("vehicleId").startsWith("feature:vehicle:") &&
            data.opt("partialRefill") is Boolean) {
            "fuel_purchase_invalid"
        }
        val instant = Instant.parse(data.optString("occurredAt"))
        require(fuelBusinessDateFromInstant(instant.toString()) == data.optString("businessDate")) {
            "fuel_purchase_business_date_invalid"
        }
        integer(data, "odometerKm")
        integer(data, "pricePaisePerKg")
        integer(data, "amountPaise")
        if (data.has("locationEvidence")) {
            val evidence = data.getJSONObject("locationEvidence")
            require(evidence.keys().asSequence().toSet() == setOf("latitude", "longitude", "accuracyMeters", "capturedAt", "provider") &&
                evidence.optDouble("latitude", 999.0) in -90.0..90.0 &&
                evidence.optDouble("longitude", 999.0) in -180.0..180.0 &&
                evidence.optDouble("accuracyMeters", 0.0) > 0.0 &&
                evidence.optString("provider") == "device") { "fuel_location_evidence_invalid" }
            Instant.parse(evidence.optString("capturedAt"))
        }
    }

    internal fun validateExpense(data: JSONObject, id: String) {
        val required = setOf("schemaVersion", "kind", "id", "revision", "sourceKind", "businessDate",
            "amountPaise", "currencyCode", "effect")
        val optional = setOf("reversesSourceId", "vehicleId", "driverId", "category", "description",
            "reference", "alreadyNettedFromIncome", "paymentStatus", "tripExpenseTreatment",
            "tripFinancialSourceId", "tripFinancialComponent")
        val keys = data.keys().asSequence().toSet()
        require(keys.containsAll(required) && keys.all { it in required || it in optional } &&
            data.optInt("schemaVersion", -1) == 1 && data.optString("kind") == "business_expense" &&
            data.optString("id") == id && id.startsWith(ENTRY_PREFIX) &&
            validUuid(id.removePrefix(ENTRY_PREFIX)) && integer(data, "revision") == 1L &&
            data.optString("sourceKind") in setOf("platform_fee", "traffic_challan", "miscellaneous") &&
            validDate(data.optString("businessDate")) && integer(data, "amountPaise") > 0L &&
            data.optString("currencyCode") == "INR" && data.optString("effect") in setOf("charge", "reversal")) {
            "business_expense_entry_invalid"
        }
        if (data.optString("effect") == "reversal") {
            require(data.optString("reversesSourceId").startsWith(ENTRY_PREFIX)) {
                "business_expense_reversal_link_invalid"
            }
        } else require(!data.has("reversesSourceId")) { "business_expense_entry_invalid" }
        val hasTripSource = data.has("tripFinancialSourceId")
        val hasTripComponent = data.has("tripFinancialComponent")
        val treatment = data.optString("tripExpenseTreatment")
        if (data.has("tripExpenseTreatment")) require(treatment in setOf("standalone", "already-in-trip-closeout")) {
            "business_expense_toll_parking_treatment_invalid"
        }
        if (treatment == "standalone") require(!hasTripSource && !hasTripComponent) {
            "business_expense_standalone_must_not_link_trip_source"
        }
        if (treatment == "already-in-trip-closeout" || hasTripSource || hasTripComponent) {
            require(data.optString("sourceKind") == "miscellaneous" &&
                treatment == "already-in-trip-closeout" &&
                data.optString("tripFinancialSourceId").startsWith("work:trip-financial-obligation:") &&
                data.optString("tripFinancialComponent") in setOf("toll", "parking", "combined")) {
                "business_expense_trip_financial_link_invalid"
            }
        }
        if (data.has("vehicleId")) require(data.optString("vehicleId").startsWith("feature:vehicle:")) {
            "business_expense_entry_invalid"
        }
        if (data.has("driverId")) require(data.optString("driverId").startsWith("feature:driver-records:driver:")) {
            "business_expense_driver_not_found"
        }
        when (data.optString("sourceKind")) {
            "platform_fee" -> require(data.optString("reference").isNotBlank() &&
                data.optString("vehicleId").startsWith("feature:vehicle:")) {
                "platform_fee_source_reference_required"
            }
            "traffic_challan" -> require(data.optString("vehicleId").isNotBlank() &&
                (data.optString("description").isNotBlank() || data.optString("reference").isNotBlank())) { "traffic_challan_vehicle_required" }
            "miscellaneous" -> require(data.optString("category").isNotBlank()) { "miscellaneous_expense_category_required" }
        }
        if (data.has("alreadyNettedFromIncome")) require(data.opt("alreadyNettedFromIncome") is Boolean && data.optString("sourceKind") == "platform_fee") {
            "business_expense_income_treatment_not_applicable"
        }
        if (data.optString("sourceKind") == "platform_fee") require(!data.optBoolean("alreadyNettedFromIncome", false)) {
            "business_expense_platform_fee_netting_not_supported"
        }
        if (data.has("paymentStatus")) require(data.optString("sourceKind") == "traffic_challan" && data.optString("paymentStatus") in setOf("unpaid", "paid")) {
            "traffic_challan_payment_status_invalid"
        }
        if (data.optString("sourceKind") == "traffic_challan") require(data.has("paymentStatus")) {
            "traffic_challan_payment_status_required"
        }
        if (data.has("paymentStatus")) require(data.optString("sourceKind") == "traffic_challan" && data.optString("paymentStatus") in setOf("unpaid", "paid")) {
            "traffic_challan_payment_status_invalid"
        }
        if (data.optString("sourceKind") == "traffic_challan") require(data.has("paymentStatus")) {
            "traffic_challan_payment_status_required"
        }
    }

    internal fun validateCorrectedProjection(data: JSONObject, id: String) {
        when (data.optString("kind")) {
            "fuel_purchase" -> validateFuel(data, id)
            "business_expense" -> validateExpense(data, id)
            else -> error("business_expense_correction_backup_kind_invalid")
        }
    }

    private fun validateRecords(rows: List<JSONObject>, allRows: List<JSONObject>) {
        val entries = mutableMapOf<String, JSONObject>()
        rows.forEach { row ->
            val id = row.optString("id")
            val envelope = JSONObject(row.getString("json"))
            RecordEnvelopeContract.validate(envelope)
            require(envelope.optString("id") == id) { "business_expense_record_identity_invalid" }
            val data = envelope.getJSONObject("data")
            when (data.optString("kind")) {
                "fuel_purchase" -> validateFuel(data, id)
                "business_expense" -> validateExpense(data, id)
                else -> error("business_expense_record_kind_invalid")
            }
            require(entries.put(id, data) == null) { "business_expense_backup_duplicate_identity" }
            val vehicleId = data.optString("vehicleId")
            if (vehicleId.isNotBlank()) require(allRows.any {
                it.optString("participantId") == "vehicle-records" && it.optString("id") == vehicleId
            }) { "business_expense_vehicle_not_found" }
            val driverId = data.optString("driverId")
            if (driverId.isNotBlank()) require(allRows.any {
                it.optString("participantId") == "driver-records" && it.optString("id") == driverId
            }) { "business_expense_driver_not_found" }
        }
        entries.values.filter { it.optString("kind") == "business_expense" && it.has("tripFinancialSourceId") }
            .forEach { expense ->
                val tripId = expense.optString("tripFinancialSourceId")
                val tripRow = allRows.firstOrNull { it.optString("id") == tripId }
                    ?: error("business_expense_trip_financial_link_invalid")
                val tripEnvelope = JSONObject(tripRow.getString("json"))
                val trip = tripEnvelope.getJSONObject("data")
                val component = expense.optString("tripFinancialComponent")
                val expectedAmount = when (component) {
                    "toll" -> if (trip.optString("tollPayer") == "driver") trip.optLong("tollPaise", 0L) else 0L
                    "parking" -> if (trip.optString("parkingPayer") == "driver") trip.optLong("parkingPaise", 0L) else 0L
                    "combined" ->
                        (if (trip.optString("tollPayer") == "driver") trip.optLong("tollPaise", 0L) else 0L) +
                        (if (trip.optString("parkingPayer") == "driver") trip.optLong("parkingPaise", 0L) else 0L)
                    else -> 0L
                }
                val tripContext = trip.optJSONObject("tripContext")
                val tripDate = tripContext?.optString("operationalDate")
                val linkedOriginal = if (expense.optString("effect") == "reversal")
                    entries[expense.optString("reversesSourceId")] else expense
                require(tripEnvelope.optString("id") == tripId &&
                    tripId == "work:trip-financial-obligation:" + trip.optString("tripId") &&
                    trip.optInt("schemaVersion", -1) == 1 && trip.optString("endRideEventId").isNotBlank() &&
                    tripContext?.optString("vehicleId") == expense.optString("vehicleId") &&
                    expense.optString("driverId") == "feature:driver-records:driver:" + tripContext.optString("driverId") &&
                    expense.optString("tripExpenseTreatment") == "already-in-trip-closeout" &&
                    trip.optString("kind") == "completed_ride_financials" &&
                    trip.optString("status") == "submitted" && expectedAmount > 0L &&
                    integer(expense, "amountPaise") == expectedAmount &&
                    linkedOriginal != null &&
                    linkedOriginal.optString("tripFinancialSourceId") == tripId &&
                    linkedOriginal.optString("tripFinancialComponent") == component &&
                    linkedOriginal.optString("businessDate") == tripDate &&
                    (expense.optString("effect") == "reversal" ||
                        expense.optString("businessDate") == tripDate)) {
                    "business_expense_trip_financial_link_invalid"
                }
            }
        val reversed = mutableSetOf<String>()
        entries.values.filter { it.optString("kind") == "business_expense" && it.optString("effect") == "reversal" }
            .forEach { reversal ->
                val originalId = reversal.optString("reversesSourceId")
                require(reversed.add(originalId)) { "business_expense_reversal_link_invalid" }
                val original = entries[originalId]
                    ?: error("business_expense_reversal_link_invalid")
                require(original.optString("kind") == "business_expense" &&
                    original.optString("effect") == "charge" &&
                    original.optString("sourceKind") == reversal.optString("sourceKind") &&
                    integer(original, "amountPaise") == integer(reversal, "amountPaise") &&
                    original.optString("businessDate") <= reversal.optString("businessDate") &&
                    original.optBoolean("alreadyNettedFromIncome") == reversal.optBoolean("alreadyNettedFromIncome") &&
                    original.optString("paymentStatus") == reversal.optString("paymentStatus") &&
                    original.optString("tripExpenseTreatment") == reversal.optString("tripExpenseTreatment") &&
                    original.optString("tripFinancialSourceId") == reversal.optString("tripFinancialSourceId") &&
                    original.optString("tripFinancialComponent") == reversal.optString("tripFinancialComponent")) {
                    "business_expense_reversal_link_invalid"
                }
            }
        NativeBusinessExpenseCorrectionBackup.validate(rows, allRows)
    }

    internal fun register(): AutoCloseable = NativeBackupCoverage.registerFeatureRecordParticipant(
        id = PARTICIPANT_ID,
        featureId = FEATURE_ID,
        snapshotVersion = 1,
        recordIdPrefix = PREFIX,
        validateRelationships = ::validateRecords,
    )
}
