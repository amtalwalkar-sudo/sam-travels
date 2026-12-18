package `in`.samtravels.app

import android.app.UiAutomation
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

/** Rendered Room failure/retry acceptance for both native financial form types. */
@RunWith(AndroidJUnit4::class)
class DriverOverlayFinancialDraftRetryPresentationTest : DriverOverlayServicePresentationTestSupport() {
    @Test fun completedTripDraftSurvivesRenderedPersistenceFailureAndRetriesWithoutLosingInput() {
        val tripId = "overlay-financial-draft-retry"
        withAttachedOverlay(tripId, { db, now ->
            DriverCancellationFeeStore.createPendingCompletedRideObligation(db, tripId, "overlay-financial-retry-event", now, null)
            DriverCancellationFeeStore.ensureCompletedTripFinancialDraft(db, tripId)
        }) { ui, db ->
            val copyId = "__sam_travels_form_working_copy__:work.trip-completed-financials:$tripId"
            db.openHelper.writableDatabase.execSQL(
                "CREATE TRIGGER fail_completed_financial_draft BEFORE INSERT ON records " +
                    "WHEN NEW.id = '$copyId' BEGIN SELECT RAISE(ABORT, 'simulated_draft_storage_unavailable'); END",
            )
            setText(ui, "Fare (₹)", "12.34")
            assertTrue("Rendered form must expose a failed autosave without discarding the edit", waitUntil {
                findNode(ui) { it.text?.toString()?.contains("Draft not saved") == true } != null
            })
            assertEquals("Failed Room write must not mutate the durable draft", 0L,
                JSONObject(db.records().get(copyId)!!.json).getJSONObject("data")
                    .getJSONObject("values").optLong("farePaise", 0L))
            db.openHelper.writableDatabase.execSQL("DROP TRIGGER fail_completed_financial_draft")

            setText(ui, "Fare (₹)", "12.35")
            assertTrue("A subsequent edit must retry and save the latest value", waitUntil {
                findNode(ui) { it.text?.toString() == "Draft saved" } != null &&
                    JSONObject(db.records().get(copyId)!!.json).getJSONObject("data")
                        .getJSONObject("values").optLong("farePaise", -1L) == 1235L
            })
            assertTrue("The successful retry must leave the form's latest value visible", findNode(ui) {
                it.contentDescription?.toString() == "Fare (₹)" && it.text?.toString() == "12.35"
            } != null)
        }
    }

    @Test fun cancellationFeeDraftSurvivesRenderedPersistenceFailureAndRetriesWithoutLosingInput() {
        val tripId = "overlay-cancel-draft-retry"
        withAttachedOverlay(tripId, { db, now ->
            DriverCancellationFeeStore.createPendingObligation(
                db, tripId, "overlay-cancel-retry-event", now,
                JSONObject().put("schemaVersion", 1).put("shiftId", "test-shift")
                    .put("driverId", "test-driver").put("assignmentId", "test-assignment")
                    .put("vehicleId", "feature:vehicle:test").put("operationalDate", "2026-12-15"),
            )
            DriverCancellationFeeStore.ensureCancellationFeeDraft(db, tripId)
        }, expectedFormLabel = "Cancellation fee required") { ui, db ->
            val copyId = "__sam_travels_form_working_copy__:work.trip-cancellation-fee:$tripId"
            db.openHelper.writableDatabase.execSQL(
                "CREATE TRIGGER fail_cancellation_fee_draft BEFORE INSERT ON records " +
                    "WHEN NEW.id = '$copyId' BEGIN SELECT RAISE(ABORT, 'simulated_draft_storage_unavailable'); END",
            )
            setText(ui, "Required cancellation fee in rupees", "9.87")
            assertTrue("Cancellation form must expose a failed autosave without discarding the edit", waitUntil {
                findNode(ui) { it.text?.toString()?.contains("Draft not saved") == true } != null
            })
            assertEquals("Failed Room write must not mutate the durable cancellation draft", 0L,
                JSONObject(db.records().get(copyId)!!.json).getJSONObject("data")
                    .getJSONObject("values").optLong("cancellationFeePaise", 0L))
            db.openHelper.writableDatabase.execSQL("DROP TRIGGER fail_cancellation_fee_draft")

            setText(ui, "Required cancellation fee in rupees", "9.88")
            assertTrue("A subsequent edit must retry and save the latest cancellation fee", waitUntil {
                findNode(ui) { it.text?.toString() == "Draft saved" } != null &&
                    JSONObject(db.records().get(copyId)!!.json).getJSONObject("data")
                        .getJSONObject("values").optLong("cancellationFeePaise", -1L) == 988L
            })
            assertTrue("The successful retry must leave the latest fee visible", findNode(ui) {
                it.contentDescription?.toString() == "Required cancellation fee in rupees" &&
                    it.text?.toString() == "9.88"
            } != null)
        }
    }

    @Test fun malformedCompletedTripAmountDoesNotOverwriteTheLastValidRoomDraft() {
        val tripId = "overlay-financial-invalid-input"
        withAttachedOverlay(tripId, { db, now ->
            DriverCancellationFeeStore.createPendingCompletedRideObligation(db, tripId, "overlay-financial-invalid-event", now, null)
            DriverCancellationFeeStore.ensureCompletedTripFinancialDraft(db, tripId)
            DriverCancellationFeeStore.updateCompletedTripFinancialDraft(db, tripId, JSONObject().put("farePaise", 1234L))
        }) { ui, db ->
            val copyId = "__sam_travels_form_working_copy__:work.trip-completed-financials:$tripId"
            setText(ui, "Fare (₹)", "1.234")
            assertTrue("Malformed non-empty Fare must be reported without saving an incomplete replacement", waitUntil {
                findNode(ui) { it.text?.toString()?.contains("Invalid amount") == true } != null
            })
            assertEquals("The last valid Fare must remain durable", 1234L,
                JSONObject(db.records().get(copyId)!!.json).getJSONObject("data")
                    .getJSONObject("values").getLong("farePaise"))
            assertTrue("The driver's malformed edit must remain visible for correction", findNode(ui) {
                it.contentDescription?.toString() == "Fare (₹)" && it.text?.toString() == "1.234"
            } != null)
        }
    }

    @Test fun malformedCancellationFeeDoesNotClearTheLastValidRoomDraft() {
        val tripId = "overlay-cancel-invalid-input"
        withAttachedOverlay(tripId, { db, now ->
            DriverCancellationFeeStore.createPendingObligation(
                db, tripId, "overlay-cancel-invalid-event", now,
                JSONObject().put("schemaVersion", 1).put("shiftId", "test-shift")
                    .put("driverId", "test-driver").put("assignmentId", "test-assignment")
                    .put("vehicleId", "feature:vehicle:test").put("operationalDate", "2026-12-15"),
            )
            DriverCancellationFeeStore.ensureCancellationFeeDraft(db, tripId)
            DriverCancellationFeeStore.updateCancellationFeeDraft(db, tripId, 1234L)
        }, expectedFormLabel = "Cancellation fee required") { ui, db ->
            val copyId = "__sam_travels_form_working_copy__:work.trip-cancellation-fee:$tripId"
            setText(ui, "Required cancellation fee in rupees", "1.234")
            assertTrue("Malformed non-empty cancellation fee must be reported without clearing the saved value", waitUntil {
                findNode(ui) { it.text?.toString()?.contains("Invalid fee") == true } != null
            })
            assertEquals("The last valid cancellation fee must remain durable", 1234L,
                JSONObject(db.records().get(copyId)!!.json).getJSONObject("data")
                    .getJSONObject("values").getLong("cancellationFeePaise"))
            assertTrue("The driver's malformed fee edit must remain visible for correction", findNode(ui) {
                it.contentDescription?.toString() == "Required cancellation fee in rupees" &&
                    it.text?.toString() == "1.234"
            } != null)
        }
    }


    @Test fun genuinelyBlankTripFinancialFieldCanStillBeCleared() {
        val tripId = "overlay-financial-clear-input"
        withAttachedOverlay(tripId, { db, now ->
            DriverCancellationFeeStore.createPendingCompletedRideObligation(db, tripId, "overlay-financial-clear-event", now, null)
            DriverCancellationFeeStore.ensureCompletedTripFinancialDraft(db, tripId)
            DriverCancellationFeeStore.updateCompletedTripFinancialDraft(db, tripId, JSONObject().put("farePaise", 1234L))
        }) { ui, db ->
            val copyId = "__sam_travels_form_working_copy__:work.trip-completed-financials:$tripId"
            setText(ui, "Fare (₹)", "")
            assertTrue("A genuinely blank field must still save as a cleared draft value", waitUntil {
                val values = JSONObject(db.records().get(copyId)!!.json).getJSONObject("data")
                    .getJSONObject("values")
                !values.has("farePaise") && findNode(ui) {
                    it.text?.toString() == "Draft saved"
                } != null
            })
        }
    }

    @Test fun genuinelyBlankCancellationFeeCanStillClearItsDraftValue() {
        val tripId = "overlay-cancel-clear-input"
        withAttachedOverlay(tripId, { db, now ->
            DriverCancellationFeeStore.createPendingObligation(
                db, tripId, "overlay-cancel-clear-event", now,
                JSONObject().put("schemaVersion", 1).put("shiftId", "test-shift")
                    .put("driverId", "test-driver").put("assignmentId", "test-assignment")
                    .put("vehicleId", "feature:vehicle:test").put("operationalDate", "2026-12-15"),
            )
            DriverCancellationFeeStore.ensureCancellationFeeDraft(db, tripId)
            DriverCancellationFeeStore.updateCancellationFeeDraft(db, tripId, 1234L)
        }, expectedFormLabel = "Cancellation fee required") { ui, db ->
            val copyId = "__sam_travels_form_working_copy__:work.trip-cancellation-fee:$tripId"
            setText(ui, "Required cancellation fee in rupees", "")
            assertTrue("A genuinely blank cancellation fee must still clear the draft value", waitUntil {
                val values = JSONObject(db.records().get(copyId)!!.json).getJSONObject("data")
                    .getJSONObject("values")
                !values.has("cancellationFeePaise") && findNode(ui) {
                    it.text?.toString() == "Draft saved"
                } != null
            })
        }
    }

}
