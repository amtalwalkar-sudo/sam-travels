package `in`.samtravels.app

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import androidx.test.ext.junit.runners.AndroidJUnit4

@RunWith(AndroidJUnit4::class)
class NativeBackupManifestCompatibilityTest {
    @Before fun registerFeatureParticipants() {
        ensureAllNativeFeatureBackupParticipantsRegistered()
    }

    @Test fun canonicalInterchangeManifestFailsClosedForOmittedFeatureRows() {
        val manifest = NativeFeatureBackupManifestCompatibility.canonicalParticipantManifest()
        assertEquals(11, manifest.length())
        // Keep the canonical interchange owner -> feature -> validator contract explicit.
        // This catches a renamed, orphaned or incorrectly attributed participant even when
        // the manifest count and uniqueness checks still happen to pass.
        val expectedOwners = mapOf(
            "business-settings-records" to ("business-settings" to "business-settings-records-v1"),
            "vehicle-records" to ("vehicle" to "vehicle-records-v1"),
            "driver-records" to ("driver-records" to "driver-records-v1"),
            "compliance-records" to ("compliance" to "compliance-records-v1"),
            "maintenance-records" to ("maintenance" to "maintenance-records-v1"),
            "finance-records" to ("finance" to "finance-records-v1"),
            "business-expenses-records" to ("business-expenses" to "business-expenses-records-v1"),
            "performance-records" to ("performance" to "performance-records-v1"),
            "work-driver-state" to ("work" to "work-driver-state-v1"),
            "logbook-events" to ("logbook" to "logbook-events-v1"),
            "platform-records" to ("platform" to "platform-records-v1"),
        )
        val actualOwners = (0 until manifest.length()).associate { index ->
            val owner = manifest.getJSONObject(index)
            owner.getString("id") to (owner.getString("featureId") to owner.getString("restoreValidatorId"))
        }
        assertEquals("Every canonical owner maps to its feature and restore validator", expectedOwners, actualOwners)
        val ownerIds = mutableSetOf<String>()
        val validatorIds = mutableSetOf<String>()
        for (index in 0 until manifest.length()) {
            val owner = manifest.getJSONObject(index)
            assertTrue("Manifest owner id is non-empty", owner.getString("id").isNotBlank())
            assertTrue("Manifest feature id is non-empty", owner.getString("featureId").isNotBlank())
            assertTrue("Manifest snapshot version is positive", owner.getInt("snapshotVersion") >= 1)
            assertTrue("Manifest restore validator is non-empty", owner.getString("restoreValidatorId").isNotBlank())
            assertTrue("Manifest owner ids are unique", ownerIds.add(owner.getString("id")))
            assertTrue("Manifest restore validator ids are unique", validatorIds.add(owner.getString("restoreValidatorId")))
        }
        assertEquals("Canonical finance owner has one explicit validator", "finance-records-v1",
            manifest.getJSONObject((0 until manifest.length()).first {
                manifest.getJSONObject(it).getString("id") == "finance-records"
            }).getString("restoreValidatorId"))

        val withoutBusinessExpenses = JSONArray()
        for (index in 0 until manifest.length()) {
            val participant = manifest.getJSONObject(index)
            if (participant.getString("id") != "business-expenses-records") {
                withoutBusinessExpenses.put(JSONObject(participant.toString()))
            }
        }

        // Empty feature participants may be omitted for backward compatibility,
        // but a snapshot containing their records must never pass validation.
        NativeFeatureBackupManifestCompatibility.validate(withoutBusinessExpenses, JSONArray())
        val liveBusinessExpense = JSONArray().put(JSONObject()
            .put("id", "feature:business-expenses:expense:inventory-proof")
            .put("json", "{}")
            .put("schemaVersion", 1)
            .put("updatedAt", "2026-11-06T00:00:00.000Z")
            .put("participantId", "business-expenses-records"))
        assertEquals("backup_participant_manifest_mismatch",
            runCatching {
                NativeFeatureBackupManifestCompatibility.validate(withoutBusinessExpenses, liveBusinessExpense)
            }.exceptionOrNull()?.message)
    }

    @Test fun canonicalFinanceInterchangeRoundTripsToPreciseRoomOwners() {
        val roomRecords = JSONArray()
            .put(JSONObject().put("id", "feature:finance:payments:payment-1")
                .put("participantId", "finance-payment-records"))
            .put(JSONObject().put("id", "feature:finance:prepayments:prepayment-1")
                .put("participantId", "finance-prepayment-records"))
        val canonical = NativeFeatureBackupManifestCompatibility.toCanonicalInterchangeRecords(roomRecords)
        assertEquals("finance-records", canonical.getJSONObject(0).getString("participantId"))
        assertEquals("finance-records", canonical.getJSONObject(1).getString("participantId"))
        val restored = NativeFeatureBackupManifestCompatibility.normalizeCanonicalInterchangeRecords(canonical)
        assertEquals("finance-payment-records", restored.getJSONObject(0).getString("participantId"))
        assertEquals("finance-prepayment-records", restored.getJSONObject(1).getString("participantId"))
    }
}
