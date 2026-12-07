package `in`.samtravels.app

import android.content.Context
import android.content.Intent
import android.graphics.Rect
import android.content.res.ColorStateList
import android.view.View
import android.view.ViewTreeObserver
import android.widget.Button
import android.widget.ScrollView
import android.widget.Toast

/** Small native presentation adapters extracted from the overlay window owner. */
internal object DriverOverlayPresentationControls {
    fun accessibleTripAction(context: Context, visual: DriverPresentationContract, onAction: () -> Unit): Button =
        Button(context).apply {
            text = "Continue"
            textSize = visual.labelSp
            isAllCaps = false
            setTextColor(visual.surfaceRaised)
            backgroundTintList = ColorStateList.valueOf(visual.accent)
            minHeight = (visual.fieldHeight * context.resources.displayMetrics.density).toInt()
            contentDescription = "Perform the current trip action without swiping"
            setOnClickListener { if (isEnabled) onAction() }
        }

    fun fuelEntry(context: Context, visual: DriverPresentationContract, onFailure: (String) -> Unit): Button =
        Button(context).apply {
            text = "Fuel entry"
            textSize = visual.labelSp
            isAllCaps = false
            setTextColor(visual.textStrong)
            backgroundTintList = ColorStateList.valueOf(visual.accentSoft)
            minHeight = (visual.fieldHeight * context.resources.displayMetrics.density).toInt()
            contentDescription = "Open Sam Travels for the existing Fuel entry form"
            setOnClickListener {
                try {
                    context.startActivity(Intent(context, MainActivity::class.java).addFlags(
                        Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP,
                    ))
                    Toast.makeText(context, "Use the Fuel entry control in Sam Travels", Toast.LENGTH_SHORT).show()
                } catch (error: Exception) {
                    onFailure("Fuel entry could not be opened · " + (error.message ?: "retry"))
                }
            }
        }

    fun keyboardBoundsListener(
        root: View, scroll: ScrollView, context: Context, maxHeightDp: Int, dp: (Int) -> Int,
    ): ViewTreeObserver.OnGlobalLayoutListener = ViewTreeObserver.OnGlobalLayoutListener {
        val visibleBounds = Rect()
        root.getWindowVisibleDisplayFrame(visibleBounds)
        val availableHeight = (visibleBounds.height().takeIf { it > 0 }
            ?: context.resources.displayMetrics.heightPixels) - dp(24)
        val nextHeight = minOf(dp(maxHeightDp), availableHeight.coerceAtLeast(dp(180)))
        val layout = scroll.layoutParams
        if (layout.height != nextHeight) { layout.height = nextHeight; scroll.layoutParams = layout }
    }
}
