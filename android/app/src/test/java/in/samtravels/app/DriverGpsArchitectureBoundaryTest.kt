package `in`.samtravels.app

import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** Android GPS listener lifecycle and main-looper ownership regressions. */
class DriverGpsArchitectureBoundaryTest {
    private fun findRepositoryRoot(): File {
        var candidate = File(System.getProperty("user.dir")).canonicalFile
        while (candidate.parentFile != null) {
            if (File(candidate, "docs/ARCHITECTURE_FOUNDATION_CONTRACT.md").isFile &&
                File(candidate, "android/app/src/main").isDirectory
            ) return candidate
            candidate = candidate.parentFile
        }
        error("Could not locate Sam Travels repository root from ${System.getProperty("user.dir")}")
    }

    @Test
    fun overlayLocationRequestLifecycleIsConfinedToMainThread() {
        val root = findRepositoryRoot()
        val service = File(root, "android/app/src/main/java/in/samtravels/app/DriverOverlayService.kt").readText()
        assertTrue("Background callers must marshal location acquisition to main", service.contains(
            "if(Looper.myLooper()!=Looper.getMainLooper()){"
        ))
        assertTrue("Overlay transition handoff must return to the main looper", service.contains(
            "main.post{runTransition(event)}"
        ))
        assertTrue("The overlay must schedule durable GPS capture independently of its lifecycle", service.contains(
            "DriverLocationCaptureScheduler.schedule(applicationContext,id)"
        ))
        assertTrue("Service teardown must be main-thread-owned", service.contains(
            "service_destroy_must_run_on_main_thread"
        ))
        assertTrue("Database completion must remain delegated through the lifecycle-aware executor boundary", Regex(
            "private\\s+fun\\s+complete\\s*\\([^)]*\\)\\s*\\{\\s*submitServiceWork"
        ).containsMatchIn(service))
        assertTrue("The lifecycle-aware executor boundary must own actual executor submission", Regex(
            "private\\s+fun\\s+submitServiceWork\\s*\\([\\s\\S]*?\\)\\s*\\{[\\s\\S]*?executor\\.execute"
        ).containsMatchIn(service))

        val coordinator = File(root, "android/app/src/main/java/in/samtravels/app/DriverGpsAcquisitionCoordinator.kt").readText()
        assertTrue("Shared coordinator must register platform updates on the main looper", coordinator.contains(
            "source.requestLocationUpdates(provider, listener, Looper.getMainLooper())"
        ))
        assertTrue("Shared coordinator must unregister the active listener", coordinator.contains(
            "source.removeUpdates(listener)"
        ))
        assertTrue("Location completion must remain on main", coordinator.contains(
            "location_finish_must_run_on_main_thread"
        ))
        assertTrue("Coordinator must remove its timeout during cleanup", coordinator.contains(
            "main.removeCallbacks(timeout)"
        ))
        assertTrue("Coordinator must release the GPS wake lock during cleanup", coordinator.contains(
            "wakeLock.release()"
        ))
        assertTrue("Completed requests must retire from the shared request registry", coordinator.contains(
            "onFinished()"
        ))

        val plugin = File(root, "android/app/src/main/java/in/samtravels/app/DriverWorkflowPlugin.kt").readText()
        assertTrue("Plugin destruction must be main-thread-owned", plugin.contains(
            "plugin_destroy_must_run_on_main_thread"
        ))
        assertTrue("Plugin must not initialize an unused GPS coordinator during teardown", plugin.contains(
            "if(gpsCoordinatorDelegate.isInitialized())runCatching{gpsCoordinator.releaseAll()}"
        ))
        val pluginDestroy = plugin.substringAfter("override fun handleOnDestroy(){")
            .substringBefore("super.handleOnDestroy()")
        assertTrue("Plugin GPS requests must be released synchronously before executor shutdown",
            pluginDestroy.indexOf("gpsCoordinator.releaseAll()") in 0 until pluginDestroy.indexOf("executor.shutdown()"))
        assertTrue("Plugin database must remain open until GPS request cleanup completes",
            pluginDestroy.indexOf("gpsCoordinator.releaseAll()") in 0 until pluginDestroy.indexOf("db.close()"))
        val locationSource = File(root, "android/app/src/main/java/in/samtravels/app/DriverOverlayRuntimeFactories.kt").readText()
        assertTrue("The platform adapter must forward the supplied main looper to LocationManager", locationSource.contains(
            "manager.requestLocationUpdates(provider, 0L, 0f, listener, requireNotNull(looper) { \"location_looper_required\" })"
        ))
    }
}
