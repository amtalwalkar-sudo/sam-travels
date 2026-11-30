package `in`.samtravels.app

import android.content.Context
import android.content.res.ColorStateList
import android.view.HapticFeedbackConstants
import android.widget.Button

/** Native accessible alternative to the shared state-aware swipe action. */
internal class DriverOverlaySwipeAlternativeButton(
    context: Context,
    private val visual: DriverPresentationContract,
    private val contract: DriverSwipePresentationContract,
    private val onConfirm: () -> Unit,
) {
    val view = Button(context).apply {
        text = "Confirm action"
        textSize = visual.hintSp
        setTextColor(visual.textStrong)
        backgroundTintList = ColorStateList.valueOf(visual.accentSoft)
        minHeight = (visual.fieldHeight * context.resources.displayMetrics.density).toInt()
        setOnClickListener {
            if (!isEnabled) return@setOnClickListener
            performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY)
            isEnabled = false
            onConfirm()
        }
    }

    fun render(action: DriverSwipePresentationContract.Action?, enabled: Boolean) {
        val label = action?.let { contract.buttonAlternativeLabel(it.label) }
        view.text = label ?: "Confirm action"
        view.contentDescription = label ?: "Trip action unavailable"
        view.visibility = if (label == null) android.view.View.GONE else android.view.View.VISIBLE
        view.isEnabled = enabled
        view.alpha = if (enabled) 1f else visual.disabledOpacity
    }

    fun setEnabled(enabled: Boolean) {
        view.isEnabled = enabled
    }
}
