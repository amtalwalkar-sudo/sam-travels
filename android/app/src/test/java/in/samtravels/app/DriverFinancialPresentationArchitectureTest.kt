package `in`.samtravels.app

import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class DriverFinancialPresentationArchitectureTest {
    @Test
    fun financialPanelsUseApplicationActionsInsteadOfStorageGateways() {
        val root = generateSequence(File(System.getProperty("user.dir")).canonicalFile) { it.parentFile }
            .first { File(it, "android/app/src/main").isDirectory }
        val paths = listOf(
            "android/app/src/main/java/in/samtravels/app/DriverOverlayPresentation.kt",
            "android/app/src/main/java/in/samtravels/app/DriverTripFinancialPanel.kt",
            "android/app/src/main/java/in/samtravels/app/DriverCancellationFeePanel.kt",
        )
        val forbidden = listOf("LocalDatabase", "DriverTripFinancialStore", "DriverCancellationFeeStore",
            "DriverWorkflowStore", "NativeStartupRecovery", "java.util.concurrent.Executor")
        paths.forEach { relative ->
            val source = File(root, relative).readText()
            assertTrue("$relative must receive application actions", source.contains("DriverFinancialFormActions"))
            forbidden.forEach { dependency -> assertTrue("$relative must not depend on $dependency", !source.contains(dependency)) }
        }
        paths.drop(1).forEach { relative ->
            val source = File(root, relative).readText()
            assertTrue("$relative must use shared monetary policy", source.contains("DriverFinancialAmountPolicy"))
            assertTrue("$relative must not duplicate monetary conversion", !source.contains("BigDecimal") && !source.contains("movePointRight"))
        }
    }
}
