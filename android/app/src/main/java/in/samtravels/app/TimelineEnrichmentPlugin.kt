package `in`.samtravels.app

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.Build
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

/** Platform bridge for explicit scheduling and UI notification of durable enrichment work. */
@CapacitorPlugin(name = "TimelineEnrichment")
class TimelineEnrichmentPlugin : Plugin() {
    private var receiver: BroadcastReceiver? = null

    override fun load() {
        super.load()
        val listener = object : BroadcastReceiver() {
            override fun onReceive(context: Context?, intent: Intent?) {
                notifyListeners("enrichmentChanged", JSObject())
            }
        }
        receiver = listener
        val filter = IntentFilter(ACTION_CHANGED)
        if (Build.VERSION.SDK_INT >= 33) {
            context.registerReceiver(listener, filter, Context.RECEIVER_NOT_EXPORTED)
        } else {
            @Suppress("DEPRECATION")
            context.registerReceiver(listener, filter)
        }
        // Recover the crash window where verified evidence was committed but
        // the process died before scheduling its derived Timeline drain.
        TimelineEnrichmentScheduler.schedule(context)
    }

    override fun handleOnDestroy() {
        receiver?.let { runCatching { context.unregisterReceiver(it) } }
        receiver = null
        super.handleOnDestroy()
    }

    @PluginMethod
    fun captureFuelLocation(call: PluginCall) {
        val eventId = call.getString("eventId")?.takeIf { it.startsWith("fuel:feature:business-expenses:fuel:") }
        if (eventId == null) {
            call.reject("fuel_location_event_identity_invalid")
            return
        }
        FuelLocationCaptureScheduler.schedule(context, eventId)
        call.resolve()
    }

    @PluginMethod
    fun schedule(call: PluginCall) {
        TimelineEnrichmentScheduler.schedule(context, appendAfterCurrent = (call.getBoolean("appendAfterCurrent") ?: false))
        call.resolve()
    }

    companion object {
        const val ACTION_CHANGED = "in.samtravels.app.TIMELINE_ENRICHMENT_CHANGED"
    }
}
