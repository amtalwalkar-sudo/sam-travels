package `in`.samtravels.app

import android.app.ActivityManager
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.os.ParcelFileDescriptor
import android.os.SystemClock
import android.provider.Settings
import android.view.MotionEvent
import android.view.InputDevice
import android.view.accessibility.AccessibilityNodeInfo
import android.app.UiAutomation
import android.accessibilityservice.AccessibilityServiceInfo
import androidx.room.Room
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

/** Starts the real foreground service and operates its attached WindowManager form window. */
@RunWith(AndroidJUnit4::class)

abstract class DriverOverlayServicePresentationTestSupport {
    protected fun isOverlayServiceRunning(context: Context): Boolean =
        (context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager)
            .getRunningServices(100).any {
                it.service.className == DriverOverlayService::class.java.name
            }
    protected fun swipeAt(ui: UiAutomation, fromX: Int, fromY: Int, toX: Int, toY: Int) {
        val downTime = SystemClock.uptimeMillis()
        val events = mutableListOf(
            MotionEvent.obtain(downTime, downTime, MotionEvent.ACTION_DOWN,
                fromX.toFloat(), fromY.toFloat(), 0),
        )
        for (step in 1..5) {
            val fraction = step / 5f
            events += MotionEvent.obtain(downTime, downTime + step * 40L, MotionEvent.ACTION_MOVE,
                fromX + (toX - fromX) * fraction, fromY + (toY - fromY) * fraction, 0)
        }
        events += MotionEvent.obtain(downTime, downTime + 240, MotionEvent.ACTION_UP,
            toX.toFloat(), toY.toFloat(), 0)
        events.forEach { it.source = InputDevice.SOURCE_TOUCHSCREEN }
        try {
            events.forEachIndexed { index, event ->
                val injected = ui.injectInputEvent(event, true)
                // UiAutomation can report ACTION_UP as unhandled when the
                // overlay consumes the completed gesture; DOWN and MOVE must
                // still be accepted so the gesture itself is genuinely driven.
                if (index < events.lastIndex) {
                    assertTrue("Gesture event $index must be injected", injected)
                }
            }
        } finally {
            events.forEach(MotionEvent::recycle)
        }
    }
    protected fun cancelSwipeAt(ui: UiAutomation, fromX: Int, fromY: Int, toX: Int, toY: Int) {
        val downTime = SystemClock.uptimeMillis()
        val events = listOf(
            MotionEvent.obtain(downTime, downTime, MotionEvent.ACTION_DOWN,
                fromX.toFloat(), fromY.toFloat(), 0),
            MotionEvent.obtain(downTime, downTime + 100, MotionEvent.ACTION_MOVE,
                toX.toFloat(), toY.toFloat(), 0),
            MotionEvent.obtain(downTime, downTime + 200, MotionEvent.ACTION_CANCEL,
                toX.toFloat(), toY.toFloat(), 0),
        ).onEach { it.source = InputDevice.SOURCE_TOUCHSCREEN }
        try {
            events.forEach { assertTrue("Interrupted gesture event must inject", ui.injectInputEvent(it, true)) }
        } finally {
            events.forEach(MotionEvent::recycle)
        }
    }
    protected fun tapAt(ui: UiAutomation, x: Int, y: Int) {
        val downTime = SystemClock.uptimeMillis()
        val down = MotionEvent.obtain(downTime, downTime, MotionEvent.ACTION_DOWN, x.toFloat(), y.toFloat(), 0).apply {
            source = InputDevice.SOURCE_TOUCHSCREEN
        }
        val up = MotionEvent.obtain(downTime, downTime + 80, MotionEvent.ACTION_UP, x.toFloat(), y.toFloat(), 0).apply {
            source = InputDevice.SOURCE_TOUCHSCREEN
        }
        try {
            assertTrue("Overlay touch-down must be injected", ui.injectInputEvent(down, true))
            assertTrue("Overlay touch-up must be injected", ui.injectInputEvent(up, true))
        } finally {
            down.recycle()
            up.recycle()
        }
    }
    protected fun shell(ui: UiAutomation, command: String): String =
        ParcelFileDescriptor.AutoCloseInputStream(ui.executeShellCommand(command)).bufferedReader().use { it.readText() }

    private fun latestOverlayServiceInstance(ui: UiAutomation): String? {
        val logs = shell(ui, "logcat -d -s DriverOverlayService:I | grep 'service_created' | tail -n 1")
        return Regex("instance=([0-9]+)").find(logs)?.groupValues?.get(1)
    }

    private fun overlayServiceDestroyed(ui: UiAutomation, instance: String?): Boolean {
        if (instance == null) return true
        return shell(ui, "logcat -d -s DriverOverlayService:I | grep 'service_destroyed instance=$instance'").isNotBlank()
    }

    protected fun allNodes(ui: UiAutomation): List<AccessibilityNodeInfo> {
        val result = mutableListOf<AccessibilityNodeInfo>()
        fun visit(node: AccessibilityNodeInfo?) {
            if (node == null) return
            result.add(node)
            for (index in 0 until node.childCount) visit(node.getChild(index))
        }
        visit(ui.rootInActiveWindow)
        ui.windows.forEach { visit(it.root) }
        return result
    }

    protected fun findNode(ui: UiAutomation, predicate: (AccessibilityNodeInfo) -> Boolean): AccessibilityNodeInfo? =
        allNodes(ui).firstOrNull(predicate)

    /** Resolve controls only from the native overlay window, never the WebView beneath it. */
    protected fun findOverlayNode(ui: UiAutomation, predicate: (AccessibilityNodeInfo) -> Boolean): AccessibilityNodeInfo? {
        for (window in ui.windows) {
            val nodes = mutableListOf<AccessibilityNodeInfo>()
            fun visit(node: AccessibilityNodeInfo?) {
                if (node == null) return
                nodes.add(node)
                for (index in 0 until node.childCount) visit(node.getChild(index))
            }
            visit(window.root)
            // The overlay header is a live status field and is replaced with
            // "Sam Travels · <workflow state> · r<revision>" after the first
            // render. Identify the native window by its stable minimize control
            // plus the status-header prefix, not the transient initial header text.
            val hasOverlayHeader = nodes.any {
                it.text?.toString()?.startsWith("Sam Travels · ") == true
            }
            val hasMinimizeControl = nodes.any {
                it.contentDescription?.toString() == "Minimize controls" ||
                    it.text?.toString() == "Minimize"
            }
            if (hasOverlayHeader && hasMinimizeControl) {
                return nodes.firstOrNull(predicate)
            }
        }
        return null
    }

    protected fun describeNodes(ui: UiAutomation): String = allNodes(ui).map { node ->
        val bounds = android.graphics.Rect()
        node.getBoundsInScreen(bounds)
        "${node.className} text=${node.text} desc=${node.contentDescription} " +
            "enabled=${node.isEnabled} clickable=${node.isClickable} visible=${node.isVisibleToUser} bounds=$bounds"
    }.joinToString(" | ").take(12000)

    protected fun waitUntil(timeoutMs: Long = 10_000, condition: () -> Boolean): Boolean {
        val end = SystemClock.uptimeMillis() + timeoutMs
        while (SystemClock.uptimeMillis() < end) {
            if (condition()) return true
            SystemClock.sleep(100)
        }
        return condition()
    }

    protected fun scrollToTop(ui: UiAutomation) {
        val anchor = findNode(ui) { it.contentDescription?.toString() == "Parking (₹)" } ?: return
        val scroll = scrollAncestor(anchor) ?: return
        repeat(16) {
            if (!scroll.performAction(AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD)) return
            SystemClock.sleep(120)
        }
    }

    protected fun scrollAncestor(node: AccessibilityNodeInfo): AccessibilityNodeInfo? {
        var parent = node.parent
        repeat(12) {
            if (parent == null) return null
            if (parent.className?.toString() == "android.widget.ScrollView") return parent
            parent = parent.parent
        }
        return null
    }

    protected fun isInsideViewport(node: AccessibilityNodeInfo, viewport: AccessibilityNodeInfo): Boolean {
        val targetBounds = android.graphics.Rect()
        val viewportBounds = android.graphics.Rect()
        node.getBoundsInScreen(targetBounds)
        viewport.getBoundsInScreen(viewportBounds)
        return viewportBounds.contains(targetBounds.centerX(), targetBounds.centerY())
    }

    protected fun scrollToNode(ui: UiAutomation, predicate: (AccessibilityNodeInfo) -> Boolean): AccessibilityNodeInfo? {
        repeat(16) {
            val nodes = allNodes(ui)
            val target = nodes.firstOrNull(predicate)
            val scroll = target?.let(::scrollAncestor) ?: nodes.firstOrNull {
                it.className?.toString() == "android.widget.ScrollView"
            }
            if (target != null && (scroll == null || isInsideViewport(target, scroll))) return target
            if (scroll == null || !scroll.performAction(AccessibilityNodeInfo.ACTION_SCROLL_FORWARD)) {
                return target
            }
            SystemClock.sleep(120)
        }
        return findNode(ui, predicate)
    }

    protected fun clickText(ui: UiAutomation, text: String) {
        assertTrue("Overlay control '$text' must respond to click; hierarchy=${describeNodes(ui)}", waitUntil {
            val target = scrollToNode(ui) {
                it.text?.toString()?.contains(text, ignoreCase = true) == true && it.isEnabled
            }
            target?.performAction(AccessibilityNodeInfo.ACTION_CLICK) == true
        })
    }

    protected fun setText(ui: UiAutomation, description: String, value: String) {
        assertTrue("Overlay input '$description' must accept text", waitUntil {
            val node = scrollToNode(ui) {
                it.contentDescription?.toString() == description && it.isEnabled
            } ?: return@waitUntil false
            node.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, Bundle().apply {
                putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, value)
            })
        })
    }

    protected fun spinners(ui: UiAutomation): List<AccessibilityNodeInfo> =
        allNodes(ui).filter { it.className?.toString() == "android.widget.Spinner" }.distinctBy { node ->
            val bounds = android.graphics.Rect()
            node.getBoundsInScreen(bounds)
            bounds.flattenToString()
        }

    protected fun choosePayer(ui: UiAutomation, index: Int, label: String) {
        assertTrue("Payer spinner $index must be attached", waitUntil {
            val spinner = spinners(ui).getOrNull(index) ?: return@waitUntil false
            val scroll = scrollAncestor(spinner)
            if (scroll != null && !isInsideViewport(spinner, scroll)) {
                if (!scroll.performAction(AccessibilityNodeInfo.ACTION_SCROLL_FORWARD)) return@waitUntil false
                SystemClock.sleep(120)
                return@waitUntil false
            }
            spinner.performAction(AccessibilityNodeInfo.ACTION_CLICK)
        })
        clickText(ui, label)
    }


    protected fun restartOverlayService(app: Context) {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        instrumentation.runOnMainSync {
            app.stopService(Intent(app, DriverOverlayService::class.java))
        }
        assertTrue("Overlay service must stop before recreation", waitUntil(10_000) {
            !isOverlayServiceRunning(app)
        })
        instrumentation.runOnMainSync {
            val intent = Intent(app, DriverOverlayService::class.java)
            if (Build.VERSION.SDK_INT >= 26) app.startForegroundService(intent) else app.startService(intent)
        }
        assertTrue("Overlay service must restart", waitUntil(10_000) {
            isOverlayServiceRunning(app)
        })
    }

    protected fun withAttachedOverlay(
        tripId: String,
        prepare: (LocalDatabase, String) -> Unit,
        databaseName: String = "sam-travels.db",
        expectedFormLabel: String? = if (tripId.endsWith("cancel")) "Cancellation fee required" else "Fare required",
        exerciseWebView: ((MainActivity, LocalDatabase) -> Unit)? = null,
        exercise: (UiAutomation, LocalDatabase) -> Unit,
    ) {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val app = instrumentation.targetContext
        val ui = instrumentation.uiAutomation
        val isolatedDatabaseName = if (databaseName == "sam-travels.db") "overlay-$tripId.db" else databaseName
        DriverOverlayDatabaseFactory.databaseNameOverrideForTests = isolatedDatabaseName
        ui.setServiceInfo(ui.serviceInfo.apply {
            flags = flags or AccessibilityServiceInfo.FLAG_RETRIEVE_INTERACTIVE_WINDOWS
        })
        shell(ui, "appops set ${app.packageName} SYSTEM_ALERT_WINDOW allow")
        shell(ui, "pm grant ${app.packageName} android.permission.ACCESS_FINE_LOCATION")
        shell(ui, "pm grant ${app.packageName} android.permission.ACCESS_COARSE_LOCATION")
        assertTrue(
            "Overlay fixture requires a granted foreground location permission",
            app.checkSelfPermission(android.Manifest.permission.ACCESS_FINE_LOCATION) ==
                android.content.pm.PackageManager.PERMISSION_GRANTED ||
                app.checkSelfPermission(android.Manifest.permission.ACCESS_COARSE_LOCATION) ==
                android.content.pm.PackageManager.PERMISSION_GRANTED,
        )
        val overlayPreferences = app.getSharedPreferences("sam_travels_driver_overlay", Context.MODE_PRIVATE)
        val previousOverlayEnabled = overlayPreferences.getBoolean("overlay_enabled", false)
        val previousActivationPending = overlayPreferences.getBoolean("overlay_activation_pending", false)
        val previousBootResumeDeferred = overlayPreferences.getBoolean("boot_resume_deferred", false)
        val previousServiceInstance = latestOverlayServiceInstance(ui)
        app.stopService(Intent(app, DriverOverlayService::class.java))
        assertTrue("Previous overlay service must finish teardown before fixture setup", waitUntil(10_000) {
            !isOverlayServiceRunning(app) && overlayServiceDestroyed(ui, previousServiceInstance)
        })
        // Exercise the production foreground-resume path after Android reports that
        // the host Activity has acquired window focus and is eligible for a location FGS.
        overlayPreferences.edit().putBoolean("overlay_enabled", true)
            .putBoolean("overlay_activation_pending", false).putBoolean("boot_resume_deferred", true).commit()
        app.deleteDatabase(isolatedDatabaseName)
        val db = Room.databaseBuilder(app, LocalDatabase::class.java, isolatedDatabaseName)
            .addMigrations(LocalDatabase.MIGRATION_1_2, LocalDatabase.MIGRATION_2_3)
            .enableMultiInstanceInvalidation().allowMainThreadQueries().build()
        val previousState = db.records().get("driver-state")
        val now = java.time.Instant.now().toString()
        var activity: MainActivity? = null
        try {
            assertTrue("Emulator must grant overlay permission", Settings.canDrawOverlays(app))
            val vehicleId = "feature:vehicle:MH01OV1234"
            DriverWorkflowIdentityTestFixtures.seedOperatingPair(
                db, "overlay-driver", "overlay-person", "MH01OV1234", "overlay-assignment", now,
            )
            val active = JSONObject().put("schemaVersion", 1).put("revision", 1)
                .put("state", "shift_active").put("shiftStartedAt", now).put("lastEventId", "overlay-$tripId")
                .put("shiftId", "overlay-shift-$tripId")
                .put("shiftAuthor", JSONObject().put("personId", "overlay-person").put("role", "driver"))
                .put("shiftContext", JSONObject().put("schemaVersion", 1).put("driverId", "overlay-driver")
                    .put("assignmentId", "overlay-assignment").put("vehicleId", vehicleId))
            db.records().put(StoredRecord("driver-state", JSONObject().put("value", active).toString(), 1, now))
            prepare(db, now)
            NativeStartupRecovery.invalidate(db)
            // Bring the host activity to the foreground using the same task-preserving
            // launch used by the proven post-reboot recovery fixture. Clearing the task
            // or sending HOME from an instrumentation test can leave the newly returned
            // Activity without window focus on Android 14/15 emulator images.
            val startedActivity = instrumentation.startActivitySync(
                Intent(app, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            ) as MainActivity
            activity = startedActivity
            // Instrumentation's startActivitySync() can leave its own task/window
            // ahead of the target app on Android 14/15. Recreate a real launcher
            // return through ActivityTaskManager so MainActivity receives the same
            // foreground transition as a user reopening Sam Travels.
            shell(ui, "input keyevent KEYCODE_HOME")
            shell(ui, "am start -W -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -n ${app.packageName}/.MainActivity")
            val activityFocused = waitUntil(10_000) {
                startedActivity.hasWindowFocus() &&
                    shell(ui, "dumpsys activity activities | grep -E 'topResumedActivity|mResumedActivity' | tail -n 4")
                        .contains(app.packageName)
            }
            if (!activityFocused) {
                val focus = shell(ui, "dumpsys window | grep -E 'mCurrentFocus|mFocusedApp' | tail -n 4")
                val resumed = shell(ui, "dumpsys activity activities | grep -E 'topResumedActivity|mResumedActivity' | tail -n 4")
                assertTrue("MainActivity must be the focused, top-resumed app before location FGS startup; focus=$focus resumed=$resumed",
                    activityFocused)
            }
            // The fixture represents the real boot-deferred state. MainActivity must
            // resume the enabled overlay from its own foreground lifecycle callback.
            // Do not start the location FGS from the instrumentation process.
            assertTrue("Production foreground-resume callback must start the real location service",
                waitUntil(10_000) { isOverlayServiceRunning(app) })
            assertTrue("Deferred recovery must clear only after the service enters foreground",
                waitUntil(5_000) {
                    !overlayPreferences.getBoolean("boot_resume_deferred", true)
                })
            // CI emulators can take longer than the default polling window to
            // finish native startup recovery and expose the attached form window.
            val attached = waitUntil(20_000) {
                if (expectedFormLabel == null) {
                    findNode(ui) { it.text?.toString()?.startsWith("Sam Travels ·") == true } != null
                } else {
                    findNode(ui) { it.text?.toString()?.contains(expectedFormLabel) == true } != null
                }
            }
            if (!attached) {
                val running = isOverlayServiceRunning(app)
                val windows = ui.windows.joinToString { window ->
                    "${window.type}:${window.title}:${window.root?.childCount}"
                }
                val activeRoot = ui.rootInActiveWindow?.let { "${it.className}:${it.text}:${it.childCount}" } ?: "none"
                val logs = shell(ui, "logcat -d -s DriverOverlayService:E").takeLast(5000)
                val state = runCatching { DriverWorkflowStore.snapshot(db).toString() }.getOrDefault("invalid")
                assertTrue(
                    "Overlay form did not attach; serviceRunning=$running canDraw=${Settings.canDrawOverlays(app)} " +
                        "fineLocation=${app.checkSelfPermission(android.Manifest.permission.ACCESS_FINE_LOCATION)} " +
                        "state=$state windows=$windows activeRoot=$activeRoot logs=$logs",
                    attached,
                )
            }
            exerciseWebView?.invoke(startedActivity, db)
            exercise(ui, db)
        } finally {
            val activeServiceInstance = latestOverlayServiceInstance(ui)
            activity?.let { current ->
                instrumentation.runOnMainSync {
                    current.stopService(Intent(current, DriverOverlayService::class.java))
                    current.finish()
                }
            } ?: app.stopService(Intent(app, DriverOverlayService::class.java))
            assertTrue("Overlay service must finish teardown after instrumentation case", waitUntil(10_000) {
                !isOverlayServiceRunning(app) && overlayServiceDestroyed(ui, activeServiceInstance)
            })
            db.records().remove("work:trip-financial-obligation:$tripId")
            db.records().remove("__sam_travels_form_working_copy__:${if (tripId.endsWith("cancel")) "work.trip-cancellation-fee" else "work.trip-completed-financials"}:$tripId")
            if (previousState == null) db.records().remove("driver-state") else db.records().put(previousState)
            db.close()
            shell(ui, "appops set ${app.packageName} SYSTEM_ALERT_WINDOW default")
            overlayPreferences.edit().putBoolean("overlay_enabled", previousOverlayEnabled)
                .putBoolean("overlay_activation_pending", previousActivationPending)
                .putBoolean("boot_resume_deferred", previousBootResumeDeferred).commit()
            DriverOverlayDatabaseFactory.databaseNameOverrideForTests = null
            app.deleteDatabase(isolatedDatabaseName)
        }
    }
}
