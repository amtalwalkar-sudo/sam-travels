package `in`.samtravels.app

import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import androidx.test.ext.junit.runners.AndroidJUnit4

/** Recovery-focused attached-window acceptance, kept separate from gesture presentation tests. */
@RunWith(AndroidJUnit4::class)
class DriverOverlayServiceRecoveryPresentationTest : DriverOverlayServicePresentationTestSupport() {
    @Test fun overlayStartupRecoveryRetainsExpiredPendingIntentForAttention() {
        val tripId = "overlay-startup-recovery-permission"
        withAttachedOverlay(tripId, { db, now ->
            DriverTripFinancialStore.createPendingObligation(db, tripId, "overlay-startup-financial-event", now, null)
            DriverTripFinancialStore.ensureDraft(db, tripId)
        }) { ui, db ->
            val transitionAt = java.time.Instant.now().minusSeconds(120).toString()
            val commandId = "overlay-startup-pending-trip"
            val command = JSONObject()
                .put("schemaVersion", 1).put("workflowVersion", 2)
                .put("commandId", commandId).put("eventId", commandId)
                .put("eventType", "trip_create").put("originSurface", "native_overlay")
                .put("transitionAt", transitionAt).put("expectedPriorState", "shift_active")
                .put("expectedRevision", DriverWorkflowStore.snapshot(db).optInt("revision"))
                .put("idempotencyKey", commandId)
            DriverWorkflowStore.queue(db, command)
            val revisionBefore = DriverWorkflowStore.snapshot(db).optInt("revision")
            val eventsBefore = DriverWorkflowStore.listEvents(db).size

            restartOverlayService(InstrumentationRegistry.getInstrumentation().targetContext)

            assertTrue("Native service startup must recover the pending intent and retain it for attention", waitUntil {
                val row = db.records().get("driver-intent:$commandId") ?: return@waitUntil false
                val intent = JSONObject(row.json)
                intent.optString("status") == "needs_attention" &&
                    intent.optString("reason") == "gps_recovery_window_expired"
            })
            assertEquals("Permission loss must not commit a trip transition", revisionBefore,
                DriverWorkflowStore.snapshot(db).optInt("revision"))
            assertEquals("Permission loss must not append a workflow event", eventsBefore,
                DriverWorkflowStore.listEvents(db).size)
            assertEquals("Pending intent must remain durable for later recovery", commandId,
                JSONObject(db.records().get("driver-intent:$commandId")!!.json)
                    .getJSONObject("command").getString("eventId"))
            db.records().remove("driver-intent:$commandId")
        }
    }

    @Test fun overlayRestartSurfacesPending0400BoundaryWithoutAutoRotating() {
        withAttachedOverlay(
            "overlay-boundary-recovery",
            { db, now ->
                val row = db.records().get("driver-state") ?: error("driver_state_missing")
                val envelope = JSONObject(row.json)
                val state = envelope.getJSONObject("value")
                state.put("shiftStartedAt", java.time.Instant.now().minusSeconds(26 * 60 * 60).toString())
                    .put("shiftStartOdometerKm", 45_000L)
                    .put("lastConfirmedOdometerKm", 45_000L)
                envelope.put("value", state)
                db.records().put(StoredRecord("driver-state", envelope.toString(), 1, now))
            },
            expectedFormLabel = null,
        ) { ui, db ->
            val revisionBefore = DriverWorkflowStore.snapshot(db).optInt("revision")
            val eventsBefore = DriverWorkflowStore.listEvents(db).size
            val intentsBefore = DriverWorkflowStore.listIntents(db).size

            assertTrue("Native overlay must surface a deferred 04:00 boundary after startup", waitUntil {
                findOverlayNode(ui) { it.text?.toString()?.contains("04:00 boundary confirmation required") == true } != null &&
                    findOverlayNode(ui) { it.text?.toString()?.contains("Confirm 04:00 odometer in app") == true } != null
            })
            val swipe = findOverlayNode(ui) {
                it.className?.toString() == "android.widget.SeekBar" &&
                    it.contentDescription?.toString()?.contains("Swipe to Going to pickup") == true
            }
            assertTrue("The normal shift swipe must be present for the active shift", swipe != null)
            assertTrue("Normal shift actions must remain disabled until odometer confirmation", !swipe!!.isEnabled)
            assertEquals("Boundary detection must not mutate workflow revision", revisionBefore,
                DriverWorkflowStore.snapshot(db).optInt("revision"))
            assertEquals("Boundary detection must not append a rotation event", eventsBefore,
                DriverWorkflowStore.listEvents(db).size)
            assertEquals("Boundary detection must not queue a synthetic intent", intentsBefore,
                DriverWorkflowStore.listIntents(db).size)
        }
    }

    @Test fun completedRideDraftSurvivesOverlayServiceRecreation() {
        val tripId = "overlay-service-restart-fare"
        withAttachedOverlay(tripId, { db, now ->
            DriverTripFinancialStore.createPendingObligation(db, tripId, "overlay-service-restart-event", now, null)
            DriverTripFinancialStore.ensureDraft(db, tripId)
        }) { ui, db ->
            clickText(ui, "Add Toll / Parking")
            setText(ui, "Fare (₹)", "31.25")
            setText(ui, "Toll (₹)", "4.50")
            choosePayer(ui, 0, "Customer")
            setText(ui, "Parking (₹)", "2.75")
            choosePayer(ui, 1, "Driver")
            assertTrue("Completed-ride working copy must commit the edited values before service recreation", waitUntil {
                val row = db.records().get("__sam_travels_form_working_copy__:work.trip-completed-financials:$tripId")
                    ?: return@waitUntil false
                val values = JSONObject(row.json).getJSONObject("data").getJSONObject("values")
                values.optLong("farePaise", -1L) == 3125L &&
                    values.optLong("tollPaise", -1L) == 450L &&
                    values.optString("tollPayer") == "customer" &&
                    values.optLong("parkingPaise", -1L) == 275L &&
                    values.optString("parkingPayer") == "driver"
            })
            val revisionBefore = DriverWorkflowStore.snapshot(db).optInt("revision")
            val eventsBefore = DriverWorkflowStore.listEvents(db).size
            val intentsBefore = DriverWorkflowStore.listIntents(db).size

            restartOverlayService(InstrumentationRegistry.getInstrumentation().targetContext)

            val restored = waitUntil {
                findNode(ui) { it.contentDescription?.toString() == "Fare (₹)" && it.text?.toString() == "31.25" } != null &&
                    findNode(ui) { it.contentDescription?.toString() == "Toll (₹)" && it.text?.toString() == "4.50" } != null &&
                    findNode(ui) { it.contentDescription?.toString() == "Parking (₹)" && it.text?.toString() == "2.75" } != null &&
                    findNode(ui) {
                        it.className?.toString() == "android.widget.CheckedTextView" &&
                            it.text?.toString()?.equals("Customer", ignoreCase = true) == true
                    } != null &&
                    findNode(ui) {
                        it.className?.toString() == "android.widget.CheckedTextView" &&
                            it.text?.toString()?.equals("Driver", ignoreCase = true) == true
                    } != null
            }
            assertTrue(
                "Recreated service must restore completed-ride draft; running=" +
                    isOverlayServiceRunning(InstrumentationRegistry.getInstrumentation().targetContext) +
                    " draft=" + db.records().get("__sam_travels_form_working_copy__:work.trip-completed-financials:$tripId")?.json +
                    " obligation=" + db.records().get("work:trip-financial-obligation:$tripId")?.json +
                    " hierarchy=" + describeNodes(ui) +
                    " logs=" + shell(ui, "logcat -d -v brief -s DriverOverlayService:I DriverOverlayService:E").takeLast(9000),
                restored,
            )
            assertEquals("Service recreation must not change workflow revision", revisionBefore,
                DriverWorkflowStore.snapshot(db).optInt("revision"))
            assertEquals("Service recreation must not append workflow events", eventsBefore,
                DriverWorkflowStore.listEvents(db).size)
            assertEquals("Service recreation must not queue workflow intents", intentsBefore,
                DriverWorkflowStore.listIntents(db).size)
            val obligation = JSONObject(db.records().get("work:trip-financial-obligation:$tripId")!!.json)
                .getJSONObject("data")
            assertEquals("pending", obligation.getString("status"))
        }
    }

    @Test fun cancellationFeeDraftSurvivesOverlayServiceRecreation() {
        val tripId = "overlay-service-restart-cancel"
        withAttachedOverlay(tripId, { db, now ->
            DriverCancellationFeeStore.createPendingObligation(db, tripId, "overlay-service-restart-cancel-event", now, org.json.JSONObject().put("schemaVersion",1).put("shiftId","test-shift").put("driverId","test-driver").put("assignmentId","test-assignment").put("vehicleId","feature:vehicle:test").put("operationalDate","2026-11-14"))
            DriverCancellationFeeStore.ensureCancellationFeeDraft(db, tripId)
        }) { ui, db ->
            setText(ui, "Required cancellation fee in rupees", "18.60")
            assertTrue("Cancellation-fee working copy must commit the edited value before service recreation", waitUntil {
                val row = db.records().get("__sam_travels_form_working_copy__:work.trip-cancellation-fee:$tripId")
                    ?: return@waitUntil false
                val values = JSONObject(row.json).getJSONObject("data").getJSONObject("values")
                values.optLong("cancellationFeePaise", -1L) == 1860L
            })
            val revisionBefore = DriverWorkflowStore.snapshot(db).optInt("revision")
            val eventsBefore = DriverWorkflowStore.listEvents(db).size
            val intentsBefore = DriverWorkflowStore.listIntents(db).size

            restartOverlayService(InstrumentationRegistry.getInstrumentation().targetContext)

            val restored = waitUntil {
                findNode(ui) { it.text?.toString()?.contains("Cancellation fee required") == true } != null &&
                    findNode(ui) {
                        it.contentDescription?.toString() == "Required cancellation fee in rupees" &&
                            it.text?.toString() == "18.60"
                    } != null
            }
            assertTrue(
                "Recreated service must restore cancellation-fee draft; running=" +
                    isOverlayServiceRunning(InstrumentationRegistry.getInstrumentation().targetContext) +
                    " draft=" + db.records().get("__sam_travels_form_working_copy__:work.trip-cancellation-fee:$tripId")?.json +
                    " obligation=" + db.records().get("work:trip-financial-obligation:$tripId")?.json +
                    " hierarchy=" + describeNodes(ui) +
                    " logs=" + shell(ui, "logcat -d -v brief -s DriverOverlayService:I DriverOverlayService:E").takeLast(9000),
                restored,
            )
            assertEquals("Service recreation must not change workflow revision", revisionBefore,
                DriverWorkflowStore.snapshot(db).optInt("revision"))
            assertEquals("Service recreation must not append workflow events", eventsBefore,
                DriverWorkflowStore.listEvents(db).size)
            assertEquals("Service recreation must not queue workflow intents", intentsBefore,
                DriverWorkflowStore.listIntents(db).size)
            val obligation = JSONObject(db.records().get("work:trip-financial-obligation:$tripId")!!.json)
                .getJSONObject("data")
            assertEquals("pending", obligation.getString("status"))
        }
    }



    @Test fun overlayStartupRecoveryRetainsExpiredShiftEndIntentWithoutPartialWrites() {
        assertExpiredShiftCommandRetainedOnOverlayRestart("shift_end", "overlay-startup-shift-end")
    }

    @Test fun overlayStartupRecoveryRetainsExpiredShiftRotateIntentWithoutPartialWrites() {
        assertExpiredShiftCommandRetainedOnOverlayRestart("shift_rotate", "overlay-startup-shift-rotate")
    }

    @Test fun overlayStartupRecoveryRetainsExpiredStartRideIntentWithoutPartialWrites() {
        assertExpiredRideCommandRetainedOnOverlayRestart("start_ride", "overlay-startup-start-ride")
    }

    @Test fun overlayStartupRecoveryRetainsExpiredEndRideIntentWithoutPartialWrites() {
        assertExpiredRideCommandRetainedOnOverlayRestart("end_ride", "overlay-startup-end-ride")
    }

    @Test fun overlayStartupRecoveryRetainsExpiredCancelRideIntentWithoutPartialWrites() {
        assertExpiredRideCommandRetainedOnOverlayRestart("cancel_ride", "overlay-startup-cancel-ride")
    }

    private fun assertExpiredShiftCommandRetainedOnOverlayRestart(eventType: String, tripId: String) {
        require(eventType == "shift_end" || eventType == "shift_rotate")
        val shiftId = "overlay-shift-$tripId"
        val startedAt = if (eventType == "shift_rotate") {
            java.time.Instant.now().minusSeconds(36 * 60 * 60)
        } else {
            java.time.Instant.now().minusSeconds(60 * 60)
        }
        val boundaryAt = OperationalBoundaryPolicy.nextBoundaryAt(startedAt.toString())
        val transitionAt = if (eventType == "shift_rotate") {
            boundaryAt.plusSeconds(120)
        } else {
            java.time.Instant.now().minusSeconds(120)
        }
        val commandId = "overlay-startup-$eventType"

        withAttachedOverlay(
            tripId,
            { db, now ->
                val row = db.records().get("driver-state") ?: error("driver_state_missing")
                val envelope = JSONObject(row.json)
                val state = envelope.getJSONObject("value")
                state.put("shiftStartedAt", startedAt.toString())
                    .put("shiftStartOdometerKm", 45_000L)
                    .put("lastConfirmedOdometerKm", 45_000L)
                envelope.put("value", state)
                db.records().put(StoredRecord("driver-state", envelope.toString(), 1, now))

                val selectedRow = db.records().get("work:selected-driver") ?: error("selected_driver_missing")
                val selectedEnvelope = JSONObject(selectedRow.json)
                val selected = selectedEnvelope.optJSONObject("data") ?: error("selected_driver_data_missing")
                selected.put("lockedShiftId", shiftId)
                selectedEnvelope.put("data", selected)
                    .put("revision", selectedEnvelope.optInt("revision", 0) + 1)
                    .put("updatedAt", now)
                db.records().put(StoredRecord(selectedRow.id, selectedEnvelope.toString(), selectedRow.schemaVersion, now))
            },
            expectedFormLabel = null,
        ) { _, db ->
            val stateBefore = DriverWorkflowStore.snapshot(db).toString()
            val revisionBefore = DriverWorkflowStore.snapshot(db).optInt("revision")
            val eventsBefore = DriverWorkflowStore.listEvents(db).map { it.toString() }
            val outboxBefore = db.records().list()
                .filter { it.id.startsWith("driver-outbox:") }
                .associate { it.id to it.json }
            val dailyDistanceBefore = db.records().list()
                .filter { it.id.startsWith("work:daily-business-km:") }
                .associate { it.id to it.json }
            val selectedBefore = db.records().get("work:selected-driver")!!.json

            val command = JSONObject()
                .put("schemaVersion", 1).put("workflowVersion", 2)
                .put("commandId", commandId).put("eventId", commandId)
                .put("eventType", eventType).put("originSurface", "native_overlay")
                .put("transitionAt", transitionAt.toString())
                .put("expectedPriorState", "shift_active")
                .put("expectedRevision", revisionBefore)
                .put("idempotencyKey", commandId)
                .put("odometer", JSONObject().put("schemaVersion", 1)
                    .put("readingKm", 45_010L).put("businessKm", 10L))

            if (eventType == "shift_rotate") {
                command.put("rotation", JSONObject()
                    .put("schemaVersion", 1)
                    .put("outgoingShiftId", shiftId)
                    .put("outgoingShiftStartedAt", startedAt.toString())
                    .put("outgoingStartOdometerKm", 45_000L)
                    .put("boundaryAt", boundaryAt.toString()))
            }

            DriverWorkflowStore.queue(db, command)
            assertEquals("Pending shift command must not commit an event before recovery",
                eventsBefore, DriverWorkflowStore.listEvents(db).map { it.toString() })
            assertEquals("Pending shift command must not write an outbox entry",
                outboxBefore, db.records().list().filter { it.id.startsWith("driver-outbox:") }
                    .associate { it.id to it.json })

            restartOverlayService(InstrumentationRegistry.getInstrumentation().targetContext)

            assertTrue("Native startup must retain expired $eventType for attention", waitUntil {
                val row = db.records().get("driver-intent:$commandId") ?: return@waitUntil false
                val intent = JSONObject(row.json)
                intent.optString("status") == "needs_attention" &&
                    intent.optString("reason") == "gps_recovery_window_expired"
            })
            val recoveredIntent = JSONObject(db.records().get("driver-intent:$commandId")!!.json)
            assertEquals(eventType, recoveredIntent.getJSONObject("command").getString("eventType"))
            assertEquals(commandId, recoveredIntent.getJSONObject("command").getString("eventId"))
            assertEquals("needs_attention", recoveredIntent.getString("status"))
            assertEquals("gps_recovery_window_expired", recoveredIntent.getString("reason"))
            assertEquals("Expired GPS evidence must not change the active shift snapshot",
                stateBefore, DriverWorkflowStore.snapshot(db).toString())
            assertEquals("Expired GPS evidence must not advance the workflow revision",
                revisionBefore, DriverWorkflowStore.snapshot(db).optInt("revision"))
            assertEquals("Expired GPS evidence must not append a workflow event",
                eventsBefore, DriverWorkflowStore.listEvents(db).map { it.toString() })
            assertEquals("Expired GPS evidence must not create an outbox entry",
                outboxBefore, db.records().list().filter { it.id.startsWith("driver-outbox:") }
                    .associate { it.id to it.json })
            assertEquals("Expired GPS evidence must not project daily business kilometres",
                dailyDistanceBefore, db.records().list()
                    .filter { it.id.startsWith("work:daily-business-km:") }
                    .associate { it.id to it.json })
            assertEquals("Expired GPS evidence must not change the selected-driver shift lock",
                selectedBefore, db.records().get("work:selected-driver")!!.json)
            db.records().remove("driver-intent:$commandId")
        }
    }


    private fun assertExpiredRideCommandRetainedOnOverlayRestart(eventType: String, tripId: String) {
        require(eventType in setOf("start_ride", "end_ride", "cancel_ride"))
        val commandId = "overlay-startup-$eventType"
        val priorState = if (eventType == "end_ride") "trip_active" else "going_to_pickup"
        val tripIdForState = "overlay-active-trip-$tripId"

        withAttachedOverlay(
            tripId,
            { db, now ->
                val row = db.records().get("driver-state") ?: error("driver_state_missing")
                val envelope = JSONObject(row.json)
                val state = envelope.getJSONObject("value")
                state.put("state", priorState)
                    .put("activeTripId", tripIdForState)
                    .put("tripContext", JSONObject()
                        .put("schemaVersion", 1)
                        .put("shiftId", "overlay-shift-$tripId")
                        .put("driverId", "overlay-driver")
                        .put("assignmentId", "overlay-assignment")
                        .put("vehicleId", "feature:vehicle:MH01OV1234")
                        .put("operationalDate", java.time.LocalDate.now(java.time.ZoneOffset.UTC).toString()))
                if (eventType == "end_ride") {
                    state.put("tripStartedAt", java.time.Instant.now().minusSeconds(600).toString())
                } else {
                    state.remove("tripStartedAt")
                }
                envelope.put("value", state)
                db.records().put(StoredRecord("driver-state", envelope.toString(), 1, now))
            },
            expectedFormLabel = null,
        ) { _, db ->
            val stateBefore = DriverWorkflowStore.snapshot(db).toString()
            val revisionBefore = DriverWorkflowStore.snapshot(db).optInt("revision")
            val eventsBefore = DriverWorkflowStore.listEvents(db).map { it.toString() }
            val outboxBefore = db.records().list()
                .filter { it.id.startsWith("driver-outbox:") }
                .associate { it.id to it.json }
            val tripObligationsBefore = db.records().list()
                .filter { it.id.startsWith("work:trip-financial-obligation:") }
                .associate { it.id to it.json }
            val cancellationObligationsBefore = db.records().list()
                .filter { it.id.startsWith("work:cancellation-fee-obligation:") }
                .associate { it.id to it.json }

            val transitionAt = java.time.Instant.now().minusSeconds(120)
            val command = JSONObject()
                .put("schemaVersion", 1).put("workflowVersion", 2)
                .put("commandId", commandId).put("eventId", commandId)
                .put("eventType", eventType).put("originSurface", "native_overlay")
                .put("transitionAt", transitionAt.toString())
                .put("expectedPriorState", priorState)
                .put("expectedRevision", revisionBefore)
                .put("idempotencyKey", commandId)

            DriverWorkflowStore.queue(db, command)
            assertEquals("Pending ride command must not commit an event before recovery",
                eventsBefore, DriverWorkflowStore.listEvents(db).map { it.toString() })
            assertEquals("Pending ride command must not write an outbox entry",
                outboxBefore, db.records().list().filter { it.id.startsWith("driver-outbox:") }
                    .associate { it.id to it.json })

            restartOverlayService(InstrumentationRegistry.getInstrumentation().targetContext)

            assertTrue("Native startup must retain expired $eventType for attention", waitUntil {
                val row = db.records().get("driver-intent:$commandId") ?: return@waitUntil false
                val intent = JSONObject(row.json)
                intent.optString("status") == "needs_attention" &&
                    intent.optString("reason") == "gps_recovery_window_expired"
            })
            val recoveredIntent = JSONObject(db.records().get("driver-intent:$commandId")!!.json)
            assertEquals(eventType, recoveredIntent.getJSONObject("command").getString("eventType"))
            assertEquals(commandId, recoveredIntent.getJSONObject("command").getString("eventId"))
            assertEquals("needs_attention", recoveredIntent.getString("status"))
            assertEquals("gps_recovery_window_expired", recoveredIntent.getString("reason"))
            assertEquals("Expired GPS evidence must not change the active ride snapshot",
                stateBefore, DriverWorkflowStore.snapshot(db).toString())
            assertEquals("Expired GPS evidence must not advance the workflow revision",
                revisionBefore, DriverWorkflowStore.snapshot(db).optInt("revision"))
            assertEquals("Expired GPS evidence must not append a workflow event",
                eventsBefore, DriverWorkflowStore.listEvents(db).map { it.toString() })
            assertEquals("Expired GPS evidence must not create an outbox entry",
                outboxBefore, db.records().list().filter { it.id.startsWith("driver-outbox:") }
                    .associate { it.id to it.json })
            assertEquals("Expired GPS evidence must not create a completed-ride financial obligation",
                tripObligationsBefore, db.records().list()
                    .filter { it.id.startsWith("work:trip-financial-obligation:") }
                    .associate { it.id to it.json })
            assertEquals("Expired GPS evidence must not create a cancellation-fee obligation",
                cancellationObligationsBefore, db.records().list()
                    .filter { it.id.startsWith("work:cancellation-fee-obligation:") }
                    .associate { it.id to it.json })
            db.records().remove("driver-intent:$commandId")
        }
    }

}
