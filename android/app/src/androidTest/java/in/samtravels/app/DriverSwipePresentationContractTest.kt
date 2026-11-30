package `in`.samtravels.app

import android.view.View
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assert.assertNotNull
import org.junit.Test
import org.junit.runner.RunWith
import java.util.concurrent.atomic.AtomicInteger

@RunWith(AndroidJUnit4::class)
class DriverSwipePresentationContractTest {
    @Test
    fun nativeOverlayUsesTheVersionedSharedActionLabelsAndGesturePolicy() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val contract = DriverSwipePresentationContract.fromAssets(context)

        assertEquals(95, contract.completionPercent)
        assertEquals(24, contract.minimumIntentTravelDp)
        assertEquals("Confirm Start trip", contract.buttonAlternativeLabel("Start trip"))
        assertEquals("Going to pickup", contract.action("shift_active")?.label)
        assertEquals("trip_create", contract.action("shift_active")?.eventType)
        assertEquals("Start trip", contract.action("going_to_pickup")?.label)
        assertEquals("start_ride", contract.action("going_to_pickup")?.eventType)
        assertEquals("End trip", contract.action("trip_active")?.label)
        assertEquals("end_ride", contract.action("trip_active")?.eventType)
        assertNotNull(contract.secondaryAction("going_to_pickup"))
        assertEquals("Cancel ride", contract.secondaryAction("going_to_pickup")?.label)
        assertEquals("cancel_ride", contract.secondaryAction("going_to_pickup")?.eventType)
        assertEquals(null, contract.action("idle"))
        assertEquals(null, contract.action("needs_attention"))
    }

    @Test
    fun nativeAccessibleAlternativeInvokesTheSameActionOnceAndLocks() {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val context = instrumentation.targetContext
        val visual = DriverPresentationContract.fromAssets(context)
        val contract = DriverSwipePresentationContract.fromAssets(context)
        val calls = AtomicInteger()

        instrumentation.runOnMainSync {
            val alternative = DriverOverlaySwipeAlternativeButton(context, visual, contract) {
                calls.incrementAndGet()
            }
            alternative.render(contract.action("trip_active"), true)
            assertEquals("Confirm End trip", alternative.view.text.toString())
            assertEquals(View.VISIBLE, alternative.view.visibility)
            assertTrue(alternative.view.isEnabled)

            alternative.view.performClick()
            assertEquals(1, calls.get())
            assertFalse(alternative.view.isEnabled)
            alternative.view.performClick()
            assertEquals("a repeated tap while disabled must not dispatch again", 1, calls.get())

            alternative.render(null, false)
            assertEquals(View.GONE, alternative.view.visibility)
        }
    }
}
