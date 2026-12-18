package `in`.samtravels.app

/** Human-readable overlay copy for durable workflow recovery outcomes. */
internal object DriverOverlayRecoveryPresentation {
    fun attentionMessage(reason: String): String = when (reason) {
        "gps_recovery_window_expired" ->
            "Action retained · GPS evidence window expired; review required"
        "permission_denied" -> "Action retained · location permission required"
        else -> "Action retained · " + reason.replace("_", " ") + "; review required"
    }
}
