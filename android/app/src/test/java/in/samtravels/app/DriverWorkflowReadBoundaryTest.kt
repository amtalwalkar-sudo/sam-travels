package `in`.samtravels.app

import java.io.File
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Presentation adapters consume validated workflow read models only through the shared engine. */
class DriverWorkflowReadBoundaryTest {
    private fun repositoryRoot(): File {
        var candidate = File(System.getProperty("user.dir")).canonicalFile
        while (candidate.parentFile != null) {
            if (File(candidate, "docs/ARCHITECTURE_FOUNDATION_CONTRACT.md").isFile &&
                File(candidate, "android/app/src/main").isDirectory
            ) return candidate
            candidate = candidate.parentFile
        }
        error("Could not locate Sam Travels repository root")
    }

    @Test fun nativeAdaptersDoNotReadWorkflowStoreDirectly() {
        val root = repositoryRoot()
        val service = File(root, "android/app/src/main/java/in/samtravels/app/DriverOverlayService.kt").readText()
        val plugin = File(root, "android/app/src/main/java/in/samtravels/app/DriverWorkflowPlugin.kt").readText()

        assertFalse("Overlay service must obtain pending intents through the shared engine",
            service.contains("DriverWorkflowStore."))
        assertFalse("Capacitor plugin must obtain pending intents and event history through the shared engine",
            plugin.contains("DriverWorkflowStore."))
        assertTrue("Overlay service must use engine-owned intent read models",
            service.contains("workflow.pendingIntents()") && service.contains("workflow.intents()"))
        assertTrue("Overlay service must use engine-owned event history",
            service.contains("workflow.events()"))
        assertTrue("Plugin must use engine-owned pending and event history read models",
            plugin.contains("workflow.pendingIntents()") && plugin.contains("workflow.events()"))
        assertTrue("Plugin must resolve committed event type through the shared engine",
            plugin.contains("workflow.eventTypeForIntent(eventId)"))

        val presentation = File(root, "android/app/src/main/java/in/samtravels/app/DriverOverlayPresentation.kt").readText()
        val tripPanel = File(root, "android/app/src/main/java/in/samtravels/app/DriverTripFinancialPanel.kt").readText()
        val cancellationPanel = File(root, "android/app/src/main/java/in/samtravels/app/DriverCancellationFeePanel.kt").readText()
        assertFalse("Overlay presentation must not read workflow persistence directly",
            presentation.contains("DriverWorkflowStore.") || presentation.contains("DriverTripFinancialStore.") ||
                presentation.contains("DriverCancellationFeeStore."))
        assertFalse("Trip financial panel must use application use cases, not persistence stores",
            tripPanel.contains("DriverTripFinancialStore.") || tripPanel.contains("DriverCancellationFeeStore."))
        assertFalse("Cancellation fee panel must use application use cases, not persistence stores",
            cancellationPanel.contains("DriverCancellationFeeStore.") || cancellationPanel.contains("DriverTripFinancialStore."))
        assertFalse("Trip financial panel must not own financial parsing or validation rules",
            tripPanel.contains("TripFinancialRules.") || tripPanel.contains("Regex("))
        assertFalse("Cancellation fee panel must not own financial parsing or validation rules",
            cancellationPanel.contains("TripFinancialRules.") || cancellationPanel.contains("Regex("))
        assertTrue("Trip financial input conversion and submission validation must use the engine",
            tripPanel.contains("workflow.parseFinancialAmountToPaise(value)") &&
                tripPanel.contains("workflow.canSubmitTripFinancials(tripId, values())"))
        assertTrue("Cancellation fee input conversion must use the engine",
            cancellationPanel.contains("workflow.parseCancellationFeeToPaise(value)"))
    }

    @Test fun sharedEngineOwnsFinancialApplicationUseCases() {
        val root = repositoryRoot()
        val engine = File(root, "android/app/src/main/java/in/samtravels/app/DriverWorkflowEngine.kt").readText()
        val rules = File(root, "android/app/src/main/java/in/samtravels/app/TripFinancialRules.kt").readText()
        assertTrue(engine.contains("fun parseFinancialAmountToPaise(input: String): Long?"))
        assertTrue(engine.contains("fun parseCancellationFeeToPaise(input: String): Long?"))
        assertTrue(engine.contains("fun canSubmitTripFinancials(tripId: String, values: JSONObject): Boolean"))
        assertTrue(engine.contains("TripFinancialRules.validateCompletedFinancialValues(values, tripId, false, true)"))
        assertTrue(engine.contains("TripFinancialRules.validateCancellationFee(feePaise)"))
        assertTrue(rules.contains("fun parseRupeesToPaise(value: String): Long?"))
    }

    @Test fun sharedEngineOwnsValidatedWorkflowReadGateway() {
        val root = repositoryRoot()
        val engine = File(root, "android/app/src/main/java/in/samtravels/app/DriverWorkflowEngine.kt").readText()
        assertTrue(engine.contains("fun pendingIntents(): List<JSONObject>"))
        assertTrue(engine.contains("fun intents(): List<JSONObject>"))
        assertTrue(engine.contains("fun events(): List<JSONObject>"))
        assertTrue(engine.contains("fun eventTypeForIntent(eventId: String): String"))
        assertTrue(engine.contains("DriverWorkflowStore.listPending(db)"))
        assertTrue(engine.contains("DriverWorkflowStore.listIntents(db)"))
        assertTrue(engine.contains("DriverWorkflowStore.listEvents(db)"))
        assertTrue(engine.contains("DriverWorkflowStore.eventTypeForIntent(db, eventId)"))
    }
}
