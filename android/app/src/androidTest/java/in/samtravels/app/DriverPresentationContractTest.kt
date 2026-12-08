package `in`.samtravels.app

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assert.assertFalse
import android.graphics.PixelFormat
import android.view.WindowManager
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class DriverPresentationContractTest {
    @Test
    fun nativeOverlayConsumesSharedTokensAndAllowsCompactLayout() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val contract = DriverPresentationContract.fromAssets(context)
        assertEquals(13, contract.cardRadius)
        assertEquals(10, contract.fieldRadius)
        assertEquals(48, contract.fieldHeight)
        assertEquals(270, contract.overlayWidth)
        assertEquals(560, contract.overlayMaxHeight)
        assertEquals(14, contract.overlayPanelPadding)
        assertEquals(10, contract.overlayCompactPadding)
        assertTrue(contract.disabledOpacity in 0f..1f)
        assertEquals(0xFFF6F9FA.toInt(), contract.surface)
        assertEquals(0xFF234B60.toInt(), contract.textStrong)
        assertEquals(0xFFEDF2F5.toInt(), contract.state("pending").surface)
        assertEquals(0xFFA34840.toInt(), contract.state("error").text)
        assertEquals(120, contract.motionDurationMs)
        assertEquals(160, contract.completionDurationMs)
        assertEquals(0xFFEDF2F5.toInt(), contract.state("pending").surface)
        assertEquals(0xFFA34840.toInt(), contract.state("error").text)
        assertEquals(120, contract.motionDurationMs)
    }
    @Test
    fun overlayWindowEnablesImeFocusOnlyForFormsAndRequestsResize() {
        val params = WindowManager.LayoutParams(
            WindowManager.LayoutParams.WRAP_CONTENT, WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
            PixelFormat.TRANSLUCENT,
        )
        DriverOverlayWindowPolicy.applyInputFocus(params, inputAvailable = true)
        assertFalse(params.flags and WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE != 0)
        assertFalse(params.flags and WindowManager.LayoutParams.FLAG_ALT_FOCUSABLE_IM != 0)
        assertTrue(params.flags and WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN != 0)
        assertEquals(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE, params.softInputMode and WindowManager.LayoutParams.SOFT_INPUT_MASK_ADJUST)
        DriverOverlayWindowPolicy.applyInputFocus(params, inputAvailable = false)
        assertTrue(params.flags and WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE != 0)
        assertTrue(params.flags and WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN != 0)
    }
}
