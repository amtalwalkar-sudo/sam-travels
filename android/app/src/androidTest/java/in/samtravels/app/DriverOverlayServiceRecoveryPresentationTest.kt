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
    @Test fun overlayStartupCommitsExpiredPendingTripAndFailsOnlyItsEvidenceSidecar() {
        val tripId = "overlay-startup-recovery-permission"
        withAttachedOverlay(tripId, { db, now ->
            DriverCancellationFeeStore.createPendingCompletedRideObligation(db, tripId, "overlay-startup-financial-event", now, null)
            DriverCancellationFeeStore.ensureCompletedTripFinancialDraft(db, tripId)
        }) { _, db ->
            val transitionAt = java.time.Instant.now().minusSeconds(180).toString()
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
            val obligationsBefore = db.records().list()
                .filter { it.id.startsWith("work:trip-financial-obligation:") }.size

            restartOverlayService(InstrumentationRegistry.getInstrumentation().targetContext)

            assertTrue("Startup must commit the authorised trip action exactly once", waitUntil(15_000) {
                DriverWorkflowStore.listEvents(db).any { it.optString("eventId") == commandId } &&
                    DriverWorkflowStore.listIntents(db).any {
                        it.optJSONObject("command")?.optString("eventId") == commandId &&
                            it.optString("status") == "recorded"
                    }
            })
            assertTrue("Expired GPS must fail only the independent evidence sidecar", waitUntil(15_000) {
                LocationEvidenceStore.getDriverEvent(db, commandId)?.let {
                    it.optString("status") == "failed" &&
                        it.optString("reason") == "gps_recovery_window_expired"
                } == true
            })
            assertEquals("going_to_pickup", DriverWorkflowStore.snapshot(db).getString("state"))
            assertEquals(revisionBefore + 1, DriverWorkflowStore.snapshot(db).optInt("revision"))
            assertEquals(eventsBefore + 1, DriverWorkflowStore.listEvents(db).size)
            val event = DriverWorkflowStore.listEvents(db).single { it.optString("eventId") == commandId }
            assertFalse("GPS evidence must not be copied into the immutable Work event", event.has("gps"))
            assertEquals("recorded", DriverWorkflowStore.listIntents(db).single {
                it.optJSONObject("command")?.optString("eventId") == commandId
            }.getString("status"))
            assertEquals("Pending financial obligation must remain independent of GPS recovery",
                obligationsBefore, db.records().list().count { it.id.startsWith("work:trip-financial-obligation:") })
            assertTrue("A recorded business event must not be replayed",
                DriverWorkflowEngine(db).prepareRecovery() is DriverWorkflowEngine.Recovery.None)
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
            DriverCancellationFeeStore.createPendingCompletedRideObligation(db, tripId, "overlay-service-restart-event", now, null)
            DriverCancellationFeeStore.ensureCompletedTripFinancialDraft(db, tripId)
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



    @Test fun overlayStartupRecoveryCommitsExpiredShiftEndAndFailsOnlyEvidence() {
        assertExpiredShiftCommandRetainedOnOverlayRestart("shift_end", "overlay-startup-shift-end")
    }

    @Test fun overlayStartupRecoveryRetainsExpiredShiftRotateIntentWithoutPartialWrites() {
        assertExpiredShiftCommandRetainedOnOverlayRestart("shift_rotate", "overlay-startup-shift-rotate")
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
            java.time.Instant.now().minusSeconds(180)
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

            if (eventType == "shift_rotate") {
                assertTrue("GPS-independent shift rotation must recover and commit once", waitUntil {
                    DriverWorkflowStore.listEvents(db).any { it.optString("eventId") == commandId }
                })
                val committed = DriverWorkflowStore.listEvents(db).single { it.optString("eventId") == commandId }
                assertEquals("shift_rotate", committed.getJSONObject("command").getString("eventType"))
                assertEquals("recorded", DriverWorkflowStore.listIntents(db).single {
                    it.optJSONObject("command")?.optString("eventId") == commandId
                }.getString("status"))
                assertEquals(revisionBefore + 1, DriverWorkflowStore.snapshot(db).optInt("revision"))
                assertTrue("GPS-independent rotation must not create a GPS evidence sidecar",
                    LocationEvidenceStore.getDriverEvent(db, commandId) == null)
                assertEquals("Rotation must append exactly one outbox row", outboxBefore.size + 1,
                    db.records().list().count { it.id.startsWith("driver-outbox:") })
                db.records().remove("driver-intent:$commandId")
                return@withAttachedOverlay
            }
            assertTrue("Expired shift_end action must commit once while its GPS sidecar fails", waitUntil(15_000) {
                DriverWorkflowStore.listEvents(db).any { it.optString("eventId") == commandId } &&
                    DriverWorkflowStore.listIntents(db).any {
                        it.optJSONObject("command")?.optString("eventId") == commandId &&
                            it.optString("status") == "recorded"
                    } && LocationEvidenceStore.getDriverEvent(db, commandId)?.let {
                        it.optString("status") == "failed" &&
                            it.optString("reason") == "gps_recovery_window_expired"
                    } == true
            })
            val committed = DriverWorkflowStore.listEvents(db).single { it.optString("eventId") == commandId }
            assertEquals("shift_end", committed.getJSONObject("command").getString("eventType"))
            assertFalse("Expired GPS must not be copied into the immutable shift event", committed.has("gps"))
            assertEquals("idle", DriverWorkflowStore.snapshot(db).getString("state"))
            assertEquals(revisionBefore + 1, DriverWorkflowStore.snapshot(db).optInt("revision"))
            assertEquals(eventsBefore.size + 1, DriverWorkflowStore.listEvents(db).size)
            assertEquals(outboxBefore.size + 1,
                db.records().list().count { it.id.startsWith("driver-outbox:") })
            val dailyDistanceAfter = db.records().list()
                .filter { it.id.startsWith("work:daily-business-km:") }
                .associate { it.id to it.json }
            assertTrue("Shift-end projection must be written with the business event",
                dailyDistanceAfter != dailyDistanceBefore)
            val selected = JSONObject(db.records().get("work:selected-driver")!!.json).getJSONObject("data")
            assertTrue("Shift-end commit must release the outgoing shift lock",
                !selected.has("lockedShiftId") || selected.isNull("lockedShiftId"))
            assertTrue("A recorded shift_end must not be replayed",
                DriverWorkflowEngine(db).prepareRecovery() is DriverWorkflowEngine.Recovery.None)
        }
    }



}
