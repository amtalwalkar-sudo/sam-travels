package `in`.samtravels.app

import android.content.Context
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Before
import org.junit.Test

class NativeBusinessExpensesRoomBackupTest {
    @Before fun registerOwners() {
        NativeBusinessSettingsBackup.ensureRegistered(); NativeVehicleBackup.ensureRegistered()
        NativeDriverRecordsBackup.ensureRegistered(); NativeComplianceBackup.ensureRegistered()
        NativeMaintenanceBackup.ensureRegistered(); NativeFinanceBackup.ensureRegistered()
        NativeBusinessExpensesBackup.ensureRegistered()
    }
    private fun record(id: String, data: JSONObject, at: String) = StoredRecord(id, JSONObject()
        .put("id", id).put("schemaVersion", 1).put("createdAt", at).put("updatedAt", at)
        .put("source", "web").put("revision", 1).put("data", data).toString(), 1, at)

    @Test fun fuelAndExpenseOwnersRoundTripThroughRoomBackup() {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val db = Room.inMemoryDatabaseBuilder(context, LocalDatabase::class.java).allowMainThreadQueries().build()
        val at = "2026-11-15T05:00:00.000Z"
        val vehicleId = "feature:vehicle:MH01AB1234"
        try {
            val driverId = "feature:driver-records:driver:driver-room"
            db.records().put(record(driverId, JSONObject().put("schemaVersion", 1)
                .put("driverId", "driver-room").put("name", "Synthetic Room Driver")
                .put("lifecycleState", "active"), at))
            db.records().put(record(vehicleId, JSONObject().put("schemaVersion", 1).put("registrationNumber", "MH01AB1234").put("make", "Tata").put("model", "Ace").put("vehicleType", "LCV").put("fuelType", "CNG").put("yearOfManufacture", 2022).put("ownership", "Owned").put("lifecycleState", "active"), at))
            val fuelId = "feature:business-expenses:fuel:123e4567-e89b-42d3-a456-426614174000"
            val correctionId = "historical-correction:android-fuel-amount-fix"
            val chainId = "historical-correction-chain:" +
                java.net.URLEncoder.encode(fuelId, "UTF-8").replace("+", "%20")
            db.records().put(record(fuelId, JSONObject().put("schemaVersion", 1).put("kind", "fuel_purchase").put("id", fuelId).put("revision", 1).put("businessDate", "2026-11-15").put("occurredAt", at).put("vehicleId", vehicleId).put("odometerKm", 45000).put("pricePaisePerKg", 9000).put("amountPaise", 18000).put("partialRefill", false), at))
            // Fuel GPS evidence is a separate generic Timeline record. It must
            // travel through the same encrypted Room snapshot without being
            // mistaken for part of the immutable purchase payload.
            val fuelEvidenceId = "timeline-enrichment:fuel:" + fuelId
            val fuelEvidence = record(fuelEvidenceId, JSONObject()
                .put("eventId", "fuel:" + fuelId).put("status", "pending")
                .put("captureStatus", "captured").put("captureTiming", "late")
                .put("capturePolicyVersion", "fuel-submit-fix-v1")
                .put("captureRetryCount", 1).put("previousCaptureStatus", "permission_denied")
                .put("latitude", 19.076).put("longitude", 72.8777)
                .put("accuracyMeters", 8).put("fixAt", "2026-11-15T05:00:02.000Z")
                .put("gpsProvider", "device").put("provider", "geoapify")
                .put("createdAt", at).put("attempts", 0), at)
            db.records().put(fuelEvidence)
            val fuelEventId = "fuel:" + fuelId
            val fuelEvidenceSidecarId = "location-evidence:fuel_entry:" + fuelEventId
            val fuelEvidenceSidecar = record(fuelEvidenceSidecarId, JSONObject()
                .put("schemaVersion", 1).put("subjectType", "fuel_entry")
                .put("subjectId", fuelEventId).put("transitionAt", at)
                .put("status", "pending").put("policyVersion", "location-evidence.v1")
                .put("createdAt", at).put("updatedAt", at), at)
            db.records().put(fuelEvidenceSidecar)
            val actor = JSONObject().put("role", "admin").put("actorId", "admin-room")
            val correctionData = JSONObject().put("schemaVersion", 1)
                .put("correctionId", "android-fuel-amount-fix").put("targetRecordId", fuelId)
                .put("targetRecordRevision", 1).put("featureId", "business-expenses")
                .put("chainRevision", 1).put("fieldPath", "amountPaise")
                .put("beforeValue", 18000).put("afterValue", 25000)
                .put("reason", "Corrected against the original fuel receipt")
                .put("actor", actor).put("recordedAt", at).put("businessEffectiveDate", "2026-11-15")
            val correctionEnvelope = JSONObject().put("id", correctionId).put("schemaVersion", 1)
                .put("createdAt", at).put("updatedAt", at).put("businessDate", "2026-11-15")
                .put("source", "web").put("revision", 1)
                .put("createdBy", JSONObject().put("personId", "admin-room").put("role", "admin"))
                .put("data", correctionData)
            db.records().put(StoredRecord(correctionId, correctionEnvelope.toString(), 1, at))
            val secondCorrectionId = "historical-correction:android-fuel-amount-fix-2"
            val secondCorrectionData = JSONObject().put("schemaVersion", 1)
                .put("correctionId", "android-fuel-amount-fix-2").put("targetRecordId", fuelId)
                .put("targetRecordRevision", 1).put("featureId", "business-expenses")
                .put("chainRevision", 2).put("fieldPath", "amountPaise")
                .put("beforeValue", 25000).put("afterValue", 27000)
                .put("supersedesCorrectionId", "android-fuel-amount-fix")
                .put("reason", "Second receipt verification").put("actor", actor)
                .put("recordedAt", at).put("businessEffectiveDate", "2026-11-15")
            val secondCorrectionEnvelope = JSONObject().put("id", secondCorrectionId).put("schemaVersion", 1)
                .put("createdAt", at).put("updatedAt", at).put("businessDate", "2026-11-15")
                .put("source", "web").put("revision", 1)
                .put("createdBy", JSONObject().put("personId", "admin-room").put("role", "admin"))
                .put("data", secondCorrectionData)
            db.records().put(StoredRecord(secondCorrectionId, secondCorrectionEnvelope.toString(), 1, at))
            val chainEnvelope = JSONObject().put("id", chainId).put("schemaVersion", 1)
                .put("createdAt", at).put("updatedAt", at).put("source", "web").put("revision", 2)
                .put("data", JSONObject().put("schemaVersion", 1).put("targetRecordId", fuelId)
                    .put("chainRevision", 2).put("headCorrectionId", "android-fuel-amount-fix-2"))
            db.records().put(StoredRecord(chainId, chainEnvelope.toString(), 1, at))
            fun expense(id: String, kind: String, extra: JSONObject) = record(id, JSONObject().put("schemaVersion", 1).put("kind", "business_expense").put("id", id).put("revision", 1).put("sourceKind", kind).put("businessDate", "2026-11-15").put("amountPaise", 1200).put("currencyCode", "INR").put("effect", "charge").put("vehicleId", vehicleId).put("description", "Backup acceptance").also { data -> extra.keys().asSequence().forEach { key -> data.put(key, extra.get(key)) } }, at)
            val platform = "feature:business-expenses:entry:123e4567-e89b-42d3-a456-426614174001"
            val misc = "feature:business-expenses:entry:123e4567-e89b-42d3-a456-426614174002"
            val challan = "feature:business-expenses:entry:123e4567-e89b-42d3-a456-426614174003"
            db.records().put(expense(platform, "platform_fee", JSONObject().put("reference", "settlement-1").put("alreadyNettedFromIncome", false)))
            db.records().put(expense(misc, "miscellaneous", JSONObject().put("category", "Parking").put("tripExpenseTreatment", "standalone").put("driverId", driverId)))
            db.records().put(expense(challan, "traffic_challan", JSONObject().put("paymentStatus", "unpaid")))
            val snapshot = NativeBackupCoverage.exportBusinessRecords(db) { false }
            NativeBackupCoverage.validateBusinessRecords(snapshot, requireExplicitOwnerTags = true)
            NativeBackupCoverage.replaceBusinessRecords(db, JSONArray())
            assertNull(db.records().get(fuelId)); assertNull(db.records().get(platform))
            NativeBackupCoverage.replaceBusinessRecords(db, snapshot)
            assertNotNull(db.records().get(fuelId)); assertNotNull(db.records().get(platform))
            assertNotNull(db.records().get(fuelEvidenceId))
            assertEquals(fuelEvidence.json, db.records().get(fuelEvidenceId)!!.json)
            assertNotNull(db.records().get(fuelEvidenceSidecarId))
            assertEquals(fuelEvidenceSidecar.json, db.records().get(fuelEvidenceSidecarId)!!.json)
            val restoredEvidenceSidecar = JSONObject(db.records().get(fuelEvidenceSidecarId)!!.json).getJSONObject("data")
            assertEquals("fuel_entry", restoredEvidenceSidecar.getString("subjectType"))
            assertEquals(fuelEventId, restoredEvidenceSidecar.getString("subjectId"))
            assertEquals("pending", restoredEvidenceSidecar.getString("status"))
            val restoredFuelEvidence = JSONObject(db.records().get(fuelEvidenceId)!!.json).getJSONObject("data")
            assertEquals("captured", restoredFuelEvidence.getString("captureStatus"))
            assertEquals("permission_denied", restoredFuelEvidence.getString("previousCaptureStatus"))
            assertEquals(19.076, restoredFuelEvidence.getDouble("latitude"), 0.000001)
            assertEquals("2026-11-15T05:00:02.000Z", restoredFuelEvidence.getString("fixAt"))
            assertNotNull(db.records().get(correctionId)); assertNotNull(db.records().get(secondCorrectionId))
            assertNotNull(db.records().get(chainId))
            val restoredFuel = JSONObject(db.records().get(fuelId)!!.json).getJSONObject("data")
            assertEquals(18000, restoredFuel.getInt("amountPaise"))
            val restoredCorrection = JSONObject(db.records().get(correctionId)!!.json).getJSONObject("data")
            assertEquals(25000, restoredCorrection.getInt("afterValue"))
            val restoredSecondCorrection = JSONObject(db.records().get(secondCorrectionId)!!.json).getJSONObject("data")
            assertEquals(27000, restoredSecondCorrection.getInt("afterValue"))
            assertNotNull(db.records().get(misc)); assertNotNull(db.records().get(challan))
            assertNotNull(db.records().get(driverId))
            NativeBackupCoverage.validateBusinessRecords(NativeBackupCoverage.exportBusinessRecords(db) { false }, requireExplicitOwnerTags = true)
        } finally { db.close() }
    }
}