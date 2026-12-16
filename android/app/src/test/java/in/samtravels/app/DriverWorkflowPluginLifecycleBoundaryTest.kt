package `in`.samtravels.app

import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** Static regression checks for plugin work admission and GPS teardown ordering. */
class DriverWorkflowPluginLifecycleBoundaryTest {
    private fun pluginSource(): String {
        var root = File(System.getProperty("user.dir")).canonicalFile
        while (root.parentFile != null) {
            val source = File(root, "android/app/src/main/java/in/samtravels/app/DriverWorkflowPlugin.kt")
            if (source.isFile) return source.readText()
            root = root.parentFile
        }
        error("Could not locate DriverWorkflowPlugin.kt")
    }

    @Test
    fun destructionClosesWorkAdmissionAndReleasesGpsBeforeDatabaseShutdown() {
        val plugin = pluginSource()
        val destroy = plugin.substringAfter("override fun handleOnDestroy(){")
            .substringBefore("super.handleOnDestroy()")
        assertTrue(destroy.indexOf("destroyed=true") in 0 until destroy.indexOf("gpsCoordinator.releaseAll()"))
        assertTrue(destroy.indexOf("gpsCoordinator.releaseAll()") in 0 until destroy.indexOf("executor.shutdown()"))
        assertTrue(destroy.indexOf("executor.shutdown()") in 0 until destroy.indexOf("db.close()"))
        assertTrue(destroy.contains("if(gpsCoordinatorDelegate.isInitialized())runCatching{gpsCoordinator.releaseAll()}"))
    }

    @Test
    fun queuedBridgeAndBackgroundWorkAreRejectedAfterDestruction() {
        val plugin = pluginSource()
        val execute = plugin.substringAfter("private fun execute(call:PluginCall, task:()->Unit){")
            .substringBefore("private fun executeBackground")
        assertTrue(execute.indexOf("if(destroyed||executor.isShutdown)") in 0 until execute.indexOf("executor.execute(task)"))

        val background = plugin.substringAfter("private fun executeBackground(task:()->Unit){")
            .substringBefore("private val db by lazy")
        assertTrue(background.indexOf("if(destroyed||executor.isShutdown)return") in 0 until background.indexOf("executor.execute(task)"))
    }

    @Test
    fun queuedGpsAcquisitionChecksDestructionBeforeInitializingCoordinator() {
        val plugin = pluginSource()
        val request = plugin.substringAfter("private fun requestReliableFix(")
            .substringBefore("private fun reconcileOverlayForCommittedState")
        assertTrue(request.indexOf("if(destroyed){") in 0 until request.indexOf("gpsCoordinator.acquire("))
        assertTrue(request.contains("PLUGIN_DESTROYED"))
    }

    @Test
    fun activePluginBackgroundRejectionAndObserverFailuresAreObservable() {
        val plugin = pluginSource()
        val background = plugin.substringAfter("private fun executeBackground(task:()->Unit){")
            .substringBefore("private val db by lazy")
        assertTrue("Unexpected rejection while active must be logged",
            background.contains("if(!destroyed)android.util.Log.e("))
        assertTrue("Background executor must not silently swallow rejection",
            !background.contains("catch(_:RejectedExecutionException){}"))

        val load = plugin.substringAfter("override fun load(){")
            .substringBefore("override fun handleOnDestroy()")
        assertTrue("Observer registration failures must be logged",
            load.contains("Unable to register durable workflow observer"))
        assertTrue("Observer registration failures must be recorded",
            load.contains("observer_registration_failed"))
        assertTrue("Listener publication failures must be logged",
            load.contains("Unable to publish durable workflow invalidation"))
        assertTrue("Listener publication failures must be recorded",
            load.contains("notification_failed"))
    }

}
