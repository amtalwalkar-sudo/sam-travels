package `in`.samtravels.app

import java.io.File
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** The service refreshes durable state from Room and ticks only the elapsed label on a timer. */
class DriverOverlayServiceRefreshBoundaryTest {
    private fun serviceSource(): String {
        var root = File(System.getProperty("user.dir")).canonicalFile
        while (root.parentFile != null) {
            val source = File(root, "android/app/src/main/java/in/samtravels/app/DriverOverlayService.kt")
            if (source.isFile) return source.readText()
            root = root.parentFile
        }
        error("Could not locate DriverOverlayService.kt")
    }

    @Test
    fun roomInvalidationOwnsWorkflowRefreshAndTimerOnlyUpdatesElapsedLabel() {
        val service = serviceSource()
        val timer = service.substringAfter("private val timerPulse=object:Runnable{")
            .substringBefore(" @Volatile")
        assertTrue(timer.contains("presentation.updateTimer(elapsedInterval())"))
        assertFalse("Timer ticks must not rebuild workflow and financial state", timer.contains("refresh("))
        assertTrue("Room record invalidations must refresh the durable overlay projection",
            service.contains("InvalidationTracker.Observer(\"records\"){override fun onInvalidated(tables:Set<String>){refresh();recoverPendingFinancialContinuation()}}"))
        assertTrue(service.contains("main.postDelayed(timerPulse,1_000L)"))
        assertTrue(service.contains("main.removeCallbacks(timerPulse)"))
        assertFalse("The old database polling loop must not return", service.contains("roomRefreshPulse"))
    }

    @Test
    fun serviceWorkRejectionIsExplicitAndLifecycleAware() {
        val service = serviceSource()
        assertTrue(service.contains("ThreadPoolExecutor.AbortPolicy()"))
        assertTrue(service.contains("private val presentationExecutor=Executor{task->submitServiceWork(propagateRejection=true){task.run()}}"))
        val submit = service.substringAfter("private fun submitServiceWork(propagateRejection:Boolean=false,task:()->Unit){")
            .substringBefore(" private val db by lazy")
        assertTrue(submit.contains("if(serviceDestroyed)return") && submit.contains("if(executor.isShutdown)throw RejectedExecutionException"))
        assertTrue(submit.contains("catch(error:RejectedExecutionException)"))
        assertTrue(submit.contains("Required work rejected while service is active"))
        assertFalse("Rejected tasks must not be silently discarded", service.contains("},{_->})"))
    }
}
