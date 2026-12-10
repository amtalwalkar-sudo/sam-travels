package `in`.samtravels.app

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test
import java.time.Instant

class DriverTransitionPolicyTest {
    @Test fun legalTransitionsAreOwnedByPolicy() {
        assertEquals("shift_active", DriverTransitionPolicy.target("idle", "shift_start"))
        assertEquals("going_to_pickup", DriverTransitionPolicy.target("shift_active", "trip_create"))
        assertEquals("trip_active", DriverTransitionPolicy.target("going_to_pickup", "start_ride"))
        assertEquals("shift_active", DriverTransitionPolicy.target("trip_active", "end_ride"))
        assertEquals("shift_active", DriverTransitionPolicy.target("going_to_pickup", "cancel_ride"))
        assertEquals("trip_active", DriverTransitionPolicy.target("shift_active", "trip_start"))
        assertEquals("shift_active", DriverTransitionPolicy.target("trip_active", "ride_cancel"))
        assertEquals("idle", DriverTransitionPolicy.target("shift_active", "shift_end"))
        assertEquals(null, DriverTransitionPolicy.target("idle", "trip_start"))
    }

    @Test fun gpsPolicyAcceptsBoundaryAccuracyAndAge() {
        val transitionAt = Instant.parse("2026-11-03T10:00:00Z")
        val fix = JSONObject()
            .put("latitude", 19.076)
            .put("longitude", 72.8777)
            .put("horizontalAccuracyM", 50.0)
            .put("fixAt", transitionAt.plusMillis(30_000).toString())
            .put("provider", "android-test")
        DriverTransitionPolicy.validateGpsEvidence(fix, transitionAt.toString(), transitionAt.plusSeconds(30))
    }

    @Test fun gpsPolicyAcceptsReliableFixThroughoutTwoMinuteWindow() {
        val transitionAt = Instant.parse("2026-11-03T10:00:00Z")
        val fix = JSONObject()
            .put("latitude", 19.076)
            .put("longitude", 72.8777)
            .put("horizontalAccuracyM", 12.0)
            .put("fixAt", transitionAt.plusSeconds(119).toString())
            .put("provider", "android-test")
        DriverTransitionPolicy.validateGpsEvidence(fix, transitionAt.toString(), transitionAt.plusSeconds(119))
    }

    @Test fun gpsPolicyAcceptsExact120SecondBoundary() {
        val transitionAt = Instant.parse("2026-11-03T10:00:00Z")
        val fix = JSONObject()
            .put("latitude", 19.076)
            .put("longitude", 72.8777)
            .put("horizontalAccuracyM", 50.0)
            .put("fixAt", transitionAt.plusSeconds(120).toString())
            .put("provider", "android-test")
        DriverTransitionPolicy.validateGpsEvidence(fix, transitionAt.toString(), transitionAt.plusSeconds(120))
    }


    @Test fun legacyV1EvidenceKeepsThirtySecondBoundaryWhileNewV2UsesTwoMinutes() {
        val transitionAt = Instant.parse("2026-11-03T10:00:00Z")
        val lateV1 = JSONObject()
            .put("latitude", 19.076)
            .put("longitude", 72.8777)
            .put("horizontalAccuracyM", 12.0)
            .put("fixAt", transitionAt.plusMillis(30_001).toString())
            .put("provider", "android-test")
        val error = assertThrows(IllegalArgumentException::class.java) {
            DriverTransitionPolicy.validateGpsEvidence(
                lateV1, transitionAt.toString(), transitionAt.plusMillis(30_001), LocationEvidencePolicy.VERSION,
            )
        }
        assertEquals("fix_outside_event_window", error.message)

        val v2 = JSONObject(lateV1.toString()).put("fixAt", transitionAt.plusSeconds(119).toString())
        DriverTransitionPolicy.validateGpsEvidence(
            v2, transitionAt.toString(), transitionAt.plusSeconds(119), LocationEvidencePolicy.DRIVER_EVENT_VERSION,
        )
    }

    @Test fun gpsPolicyRejectsInaccurateEvidence() {
        val fix = JSONObject()
            .put("latitude", 19.076)
            .put("longitude", 72.8777)
            .put("horizontalAccuracyM", 50.1)
            .put("fixAt", "2026-11-03T10:00:00Z")
            .put("provider", "android-test")
        val error = assertThrows(IllegalArgumentException::class.java) {
            DriverTransitionPolicy.validateGpsEvidence(fix, "2026-11-03T10:00:00Z")
        }
        assertEquals("accuracy_exceeds_50m", error.message)
    }

    @Test fun gpsPolicyRejectsEvidenceOutsideEventWindow() {
        val fix = JSONObject()
            .put("latitude", 19.076)
            .put("longitude", 72.8777)
            .put("horizontalAccuracyM", 10.0)
            .put("fixAt", "2026-11-03T10:02:00.001Z")
            .put("provider", "android-test")
        val error = assertThrows(IllegalArgumentException::class.java) {
            DriverTransitionPolicy.validateGpsEvidence(fix, "2026-11-03T10:00:00Z")
        }
        assertEquals("fix_outside_event_window", error.message)
    }

    @Test fun candidateSamplingRejectsPoorFixesAndAcceptsLaterReliableFix() {
        val transitionAt = Instant.parse("2026-11-03T10:00:00Z")
        val inaccurate = JSONObject()
            .put("latitude", 19.076)
            .put("longitude", 72.8777)
            .put("horizontalAccuracyM", 82.0)
            .put("fixAt", transitionAt.plusSeconds(4).toString())
            .put("provider", "android-test")
        val stale = JSONObject()
            .put("latitude", 19.076)
            .put("longitude", 72.8777)
            .put("horizontalAccuracyM", 12.0)
            .put("fixAt", transitionAt.minusSeconds(121).toString())
            .put("provider", "android-test")
        val reliable = JSONObject()
            .put("latitude", 19.076)
            .put("longitude", 72.8777)
            .put("horizontalAccuracyM", 18.0)
            .put("fixAt", transitionAt.plusSeconds(12).toString())
            .put("provider", "android-test")

        assertEquals(false, DriverTransitionPolicy.isAcceptableGpsEvidence(inaccurate, transitionAt.toString(), transitionAt.plusSeconds(4)))
        assertEquals(false, DriverTransitionPolicy.isAcceptableGpsEvidence(stale, transitionAt.toString(), transitionAt.plusSeconds(4)))
        assertEquals(true, DriverTransitionPolicy.isAcceptableGpsEvidence(reliable, transitionAt.toString(), transitionAt.plusSeconds(12)))
    }
}
