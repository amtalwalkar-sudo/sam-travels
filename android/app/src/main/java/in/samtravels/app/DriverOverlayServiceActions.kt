package `in`.samtravels.app

import android.app.Service
import android.content.Intent

/** Android-only navigation action kept outside the overlay workflow coordinator. */
internal object DriverOverlayServiceActions {
    fun openBoundaryConfirmation(service: Service) {
        val launch = service.packageManager.getLaunchIntentForPackage(service.packageName) ?: return
        launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        runCatching { service.startActivity(launch) }
    }
}
