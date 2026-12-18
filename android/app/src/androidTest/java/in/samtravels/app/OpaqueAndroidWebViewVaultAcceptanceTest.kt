package `in`.samtravels.app

import android.content.Intent
import android.view.View
import android.view.ViewGroup
import android.webkit.WebView
import android.webkit.WebSettings
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import androidx.test.ext.junit.runners.AndroidJUnit4
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference

@RunWith(AndroidJUnit4::class)
/** Actual pinned OPAQUE client -> local account Worker -> SQLite Durable Object -> Android Keystore. */
class OpaqueAndroidWebViewVaultAcceptanceTest {
    private fun findWebView(view: View): WebView? {
        if (view is WebView) return view
        if (view is ViewGroup) for (i in 0 until view.childCount) findWebView(view.getChildAt(i))?.let { return it }
        return null
    }
    private fun evaluate(webView: WebView, script: String): String {
        val latch = CountDownLatch(1)
        val result = AtomicReference<String>()
        InstrumentationRegistry.getInstrumentation().runOnMainSync {
            webView.evaluateJavascript(script) { value -> result.set(value); latch.countDown() }
        }
        assertTrue("WebView JavaScript evaluation timed out", latch.await(60, TimeUnit.SECONDS))
        return result.get() ?: error("WebView returned no result")
    }
    private fun waitForTrue(webView: WebView, expression: String, failure: String) {
        val deadline = System.currentTimeMillis() + 60_000
        while (System.currentTimeMillis() < deadline) {
            if (evaluate(webView, expression) == "true") return
            Thread.sleep(150)
        }
        error(failure + ": " + evaluate(webView, "window.__opaqueAndroidProofError || 'no JavaScript error captured'"))
    }
    private fun launch(): Pair<MainActivity, WebView> {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val activity = instrumentation.startActivitySync(
            Intent(instrumentation.targetContext.applicationContext, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
        ) as MainActivity
        val deadline = System.currentTimeMillis() + 45_000
        while (System.currentTimeMillis() < deadline) {
            instrumentation.waitForIdleSync()
            val view = findWebView(activity.window.decorView)
            if (view != null) InstrumentationRegistry.getInstrumentation().runOnMainSync { view.settings.mixedContentMode = WebSettings.MIXED_CONTENT_ALWAYS_ALLOW }
            if (view != null && evaluate(view, "document.readyState === 'complete' && !!window.__opaqueAndroidWebViewProof") == "true")
                return activity to view
            Thread.sleep(200)
        }
        error("Android WebView did not load the OPAQUE Worker proof hook")
    }
    @Test
    fun realWorkerRegistrationWrongPinAndSecureVaultSurviveWebViewRestart() {
        val args = InstrumentationRegistry.getArguments()
        val worker = args.getString("accountWorkerUrl") ?: error("accountWorkerUrl missing")
        val jwks = args.getString("jwksFixtureUrl") ?: error("jwksFixtureUrl missing")
        assertTrue(worker.startsWith("http://10.0.2.2:"))
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        var first: MainActivity? = null
        var second: MainActivity? = null
        val pin = "482619"
        try {
            val (activity1, web1) = launch()
            first = activity1
            assertTrue("Proof must execute in Capacitor Android WebView",
                evaluate(web1, "window.Capacitor?.isNativePlatform?.() === true") == "true")
            evaluate(web1, "window.__opaqueAndroidWebViewProof.register('$pin','$worker','$jwks').then(r=>{window.__opaqueAndroidProofRegistered=r.registered&&r.secureVaultWrite&&r.wrongPinRejected}).catch(e=>{window.__opaqueAndroidProofError=String(e)})")
            waitForTrue(web1, "window.__opaqueAndroidProofRegistered === true", "Real Worker registration / wrong PIN / vault write failed")
            instrumentation.runOnMainSync { activity1.finish() }
            val (activity2, web2) = launch()
            second = activity2
            evaluate(web2, "window.__opaqueAndroidWebViewProof.login('$pin','$worker','$jwks').then(r=>{window.__opaqueAndroidProofLogin=r.authenticated&&r.storedExportKeyMatches&&r.storedArkMatches}).catch(e=>{window.__opaqueAndroidProofError=String(e)})")
            waitForTrue(web2, "window.__opaqueAndroidProofLogin === true", "Worker login after WebView restart did not recover the same export key and ARK")
            evaluate(web2, "window.__opaqueAndroidWebViewProof.clear().then(()=>true)")
        } finally {
            instrumentation.runOnMainSync { first?.finish(); second?.finish() }
        }
    }
}
