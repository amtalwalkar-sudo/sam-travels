package `in`.samtravels.app

import androidx.test.core.app.ApplicationProvider
import android.content.Context
import android.util.Base64
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class BackupRecoveryKeyVaultTest {
    private val accountId = "dbid:AAH4f99T0taONIb-OurWxbNQ6ywGRopQngc"
    private val accountIdKey = "sam-travels.account.dropbox-id.v1"
    private val accountArkKey = "sam-travels.account.recovery-key.v1:" + accountId

    @Test fun workManagerAdapterReadsTheSameSecureVaultEntryAsTheWebView() {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val secureVault = SecureCredentialVault(context)
        val key = Base64.encodeToString(ByteArray(32) { (it + 1).toByte() }, Base64.NO_WRAP)
        val urlSafeKey = Base64.encodeToString(
            Base64.decode(key, Base64.NO_WRAP),
            Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING,
        )
        secureVault.set(accountIdKey, accountId)
        secureVault.remove(accountArkKey)

        val adapter = BackupRecoveryKeyVault(context)
        adapter.store(key)

        // The WebView's SecureVault plugin and WorkManager adapter share one
        // account-scoped credential entry and one Android Keystore-backed vault.
        assertEquals(urlSafeKey, SecureCredentialVault(context).get(accountArkKey))
        assertEquals(key, BackupRecoveryKeyVault(context).read())
        adapter.remove()
        assertNull(SecureCredentialVault(context).get(accountArkKey))
        assertNull(BackupRecoveryKeyVault(context).read())
    }

    @Test fun invalidRecoveryKeyIsRejectedWithoutCreatingAnAccountKey() {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val secureVault = SecureCredentialVault(context)
        secureVault.set(accountIdKey, accountId)
        secureVault.remove(accountArkKey)
        try {
            BackupRecoveryKeyVault(context).store("not-a-valid-256-bit-key")
            throw AssertionError("Expected invalid key rejection")
        } catch (_: IllegalArgumentException) {
            assertNull(SecureCredentialVault(context).get(accountArkKey))
        }
    }
}
