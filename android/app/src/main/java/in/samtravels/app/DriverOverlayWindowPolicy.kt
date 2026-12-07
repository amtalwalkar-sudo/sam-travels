package `in`.samtravels.app

import android.view.WindowManager

/** Shared focus and IME policy for the single floating overlay window. */
internal object DriverOverlayWindowPolicy {
    fun applyInputFocus(params: WindowManager.LayoutParams, inputAvailable: Boolean) {
        params.flags = if (inputAvailable) {
            params.flags and WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE.inv() and
                WindowManager.LayoutParams.FLAG_ALT_FOCUSABLE_IM.inv()
        } else {
            params.flags or WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
        }
        params.softInputMode = WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE
    }
}
