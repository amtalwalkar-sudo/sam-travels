package `in`.samtravels.app

import android.content.Intent
import android.view.View
import android.view.ViewGroup
import android.webkit.WebView
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference

/** Runs the pinned OPAQUE Wasm client in the installed app's real Capacitor WebView. */
@RunWith(AndroidJUnit4::class)
class OpaqueAndroidWebViewVaultAcceptanceTest {
    private fun findWebView(view: View): WebView? {
        if (view is WebView) return view
        if (view is ViewGroup) for (index in 0 until view.childCount) {
            findWebView(view.getChildAt(index))?.let { return it }
        }
        return null
    }

    private fun evaluate(webView: WebView, script: String): String {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val latch = CountDownLatch(1)
        val result = AtomicReference<String>()
        instrumentation.runOnMainSync {
            webView.evaluateJavascript(script) { value ->
                result.set(value)
                latch.countDown()
            }
        }
        assertTrue("OPAQUE WebView JavaScript evaluation timed out", latch.await(30, TimeUnit.SECONDS))
        return result.get() ?: error("WebView returned no result")
    }

    private fun waitForTrue(webView: WebView, expression: String, description: String) {
        val deadline = System.currentTimeMillis() + 30_000
        while (System.currentTimeMillis() < deadline) {
            if (evaluate(webView, expression) == "true") return
            Thread.sleep(100)
        }
        error(description)
    }
    private fun launchActivity(): Pair<MainActivity, WebView> {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val app = instrumentation.targetContext.applicationContext
        val activity = instrumentation.startActivitySync(
            Intent(app, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
        ) as MainActivity
        val deadline = System.currentTimeMillis() + 30_000
        var webView: WebView? = null
        while (System.currentTimeMillis() < deadline && webView == null) {
            instrumentation.waitForIdleSync()
            webView = findWebView(activity.window.decorView)
            if (webView == null) Thread.sleep(100)
        }
        val view = webView ?: error("Capacitor WebView was not attached")
        val readyDeadline = System.currentTimeMillis() + 30_000
        while (System.currentTimeMillis() < readyDeadline) {
            if (evaluate(view, "document.readyState === `complete` && !!document.querySelector(`.driver-card`)") == "true") {
                val hookDeadline = System.currentTimeMillis() + 10_000
                while (System.currentTimeMillis() < hookDeadline) {
                    if (evaluate(view, "!!window.__opaqueAndroidWebViewProof") == "true") break
                    Thread.sleep(100)
                }
                return activity to view
            }
            Thread.sleep(200)
        }
        error("Android-only OPAQUE proof hook was not bundled into the app WebView")
    }

    @Test
    fun pinnedOpaqueClientRunsAndExportKeySurvivesWebViewRestartInSecureVault() {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val accountId = "android-webview-proof"
        val pin = "482619"
        var firstActivity: MainActivity? = null
        var secondActivity: MainActivity? = null
        try {
            val (first, firstWebView) = launchActivity()
            firstActivity = first
            assumeTrue("Android OPAQUE proof is enabled only in pull-request CI builds", evaluate(firstWebView, "window.__opaqueAndroidProofBuild === true") == "true")
            assertTrue("Android OPAQUE proof hook must load in the test build", evaluate(firstWebView, "!!window.__opaqueAndroidWebViewProof") == "true")
            assertTrue(
                "Proof must run in the native Capacitor WebView",
                evaluate(firstWebView, "window.Capacitor?.isNativePlatform?.() === true") == "true",
            )
            evaluate(
                firstWebView,
                "window.__opaqueAndroidWebViewProof.register('$pin', '$accountId').then(r => { window.__opaqueAndroidProofRegistered = r.registered && r.secureVaultWrite; })",
            )
            waitForTrue(
                firstWebView,
                "window.__opaqueAndroidProofRegistered === true",
                "Pinned OPAQUE registration and Android Keystore write did not complete",
            )

            instrumentation.runOnMainSync { first.finish() }
            val (second, secondWebView) = launchActivity()
            secondActivity = second
            evaluate(
                secondWebView,
                "window.__opaqueAndroidWebViewProof.login('$pin', '$accountId').then(r => { window.__opaqueAndroidProofLogin = r.authenticated && r.storedExportKeyMatches; })",
            )
            waitForTrue(
                secondWebView,
                "window.__opaqueAndroidProofLogin === true",
                "OPAQUE login after WebView restart did not reproduce the export key held in SecureVault",
            )
            evaluate(secondWebView, "window.__opaqueAndroidWebViewProof.clear('$accountId').then(() => true)")
        } finally {
            instrumentation.runOnMainSync { firstActivity?.finish(); secondActivity?.finish() }
        }
    }
}
