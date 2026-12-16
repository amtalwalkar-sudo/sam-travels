package `in`.samtravels.app

import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** Protects the shared workflow engine boundary for native financial forms. */
class KotlinFinancialBoundaryTest {
    private fun findRepositoryRoot(): File {
        var current = File(System.getProperty("user.dir")).absoluteFile
        repeat(8) {
            if (File(current, "android/app/src/main/java/in/samtravels/app/DriverWorkflowEngine.kt").isFile) {
                return current
            }
            current = current.parentFile ?: return error("repository_root_not_found")
        }
        error("repository_root_not_found")
    }

    @Test
    fun financialPanelsDelegateDurableOperationsToSharedWorkflowEngine() {
        val root = findRepositoryRoot()
        val presentation = File(root, "android/app/src/main/java/in/samtravels/app/DriverOverlayPresentation.kt").readText()
        val tripPanel = File(root, "android/app/src/main/java/in/samtravels/app/DriverTripFinancialPanel.kt").readText()
        val cancellationPanel = File(root, "android/app/src/main/java/in/samtravels/app/DriverCancellationFeePanel.kt").readText()
        val engine = File(root, "android/app/src/main/java/in/samtravels/app/DriverWorkflowEngine.kt").readText()

        assertTrue("Overlay presentation must depend on the shared workflow engine, not Room",
            presentation.contains("private val workflow: DriverWorkflowEngine") &&
                !presentation.contains("private val db: LocalDatabase"))
        listOf(tripPanel to "trip financials", cancellationPanel to "cancellation fee").forEach { (panel, label) ->
            assertTrue("$label panel must not own a Room database", !panel.contains("LocalDatabase"))
            assertTrue("$label panel must not call persistence stores", !panel.contains("DriverTripFinancialStore.") &&
                !panel.contains("DriverCancellationFeeStore.") && !panel.contains("NativeStartupRecovery.ensure"))
        }
        assertTrue("Trip financial draft writes must be exposed by the shared engine",
            engine.contains("fun updateTripFinancialDraft(") && tripPanel.contains("workflow.updateTripFinancialDraft("))
        assertTrue("Trip financial submission must be exposed by the shared engine as one use case",
            engine.contains("fun submitTripFinancialForm(") && tripPanel.contains("workflow.submitTripFinancialForm("))
        assertTrue("Cancellation fee draft writes must be exposed by the shared engine",
            engine.contains("fun updateCancellationFeeDraft(") && cancellationPanel.contains("workflow.updateCancellationFeeDraft("))
        assertTrue("Cancellation fee submission must be exposed by the shared engine as one use case",
            engine.contains("fun submitCancellationFeeForm(") && cancellationPanel.contains("workflow.submitCancellationFeeForm("))

        val service = File(root, "android/app/src/main/java/in/samtravels/app/DriverOverlayService.kt").readText()
        assertTrue("Overlay service must not read cancellation-fee stores directly",
            !service.contains("DriverCancellationFeeStore."))
        assertTrue("Overlay service must not read completed-trip financial stores directly",
            !service.contains("DriverTripFinancialStore."))
        assertTrue("Shared engine must own durable financial obligation reads",
            engine.contains("fun pendingCancellationFeeObligation(") &&
                engine.contains("fun pendingTripFinancialObligations(") &&
                engine.contains("fun ensureCancellationFeeDraft(") &&
                engine.contains("fun ensureTripFinancialDraft("))

    }


}
