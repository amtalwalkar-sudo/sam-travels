package `in`.samtravels.app

import android.content.Context
import android.util.Base64

/**
 * Compatibility adapter for the existing WorkManager backup-key API.
 *
 * The account ARK is stored under the same account-scoped entry used by the
 * SecureVault Capacitor plugin. This class intentionally owns no preferences,
 * encryption key, or second vault; SecureCredentialVault provides the shared
 * Android Keystore-backed storage for both the WebView and headless worker.
 */
internal class BackupRecoveryKeyVault(context: Context) {
    private val credentials = SecureCredentialVault(context)

    fun store(recoveryKey: String) {
        val raw = try { Base64.decode(recoveryKey, Base64.NO_WRAP) } catch (_: IllegalArgumentException) {
            throw IllegalArgumentException("Invalid account recovery key encoding")
        }
        try {
            require(raw.size == 32) { "Account recovery key must contain 256 bits" }
            val accountId = accountId()
            val accountKey = Base64.encodeToString(
                raw, Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING,
            )
            credentials.set(ACCOUNT_ARK_PREFIX + accountId, accountKey)
        } finally {
            raw.fill(0)
        }
    }

    /** WorkManager's native crypto expects standard padded Base64. */
    fun read(): String? {
        val accountId = credentials.get(ACCOUNT_ID_KEY) ?: return null
        if (!ACCOUNT_ID_PATTERN.matches(accountId)) return null
        val encoded = credentials.get(ACCOUNT_ARK_PREFIX + accountId) ?: return null
        val raw = try { Base64.decode(encoded, Base64.URL_SAFE or Base64.NO_WRAP) } catch (_: IllegalArgumentException) {
            throw IllegalArgumentException("Stored account recovery key encoding is invalid")
        }
        try {
            require(raw.size == 32) { "Stored account recovery key has invalid length" }
            return Base64.encodeToString(raw, Base64.NO_WRAP)
        } finally {
            raw.fill(0)
        }
    }

    fun remove() {
        val accountId = credentials.get(ACCOUNT_ID_KEY) ?: return
        if (ACCOUNT_ID_PATTERN.matches(accountId)) credentials.remove(ACCOUNT_ARK_PREFIX + accountId)
    }

    private fun accountId(): String {
        val value = credentials.get(ACCOUNT_ID_KEY)
            ?: throw IllegalStateException("Dropbox account identity is not available in SecureVault")
        require(ACCOUNT_ID_PATTERN.matches(value)) { "Stored Dropbox account identity is invalid" }
        return value
    }

    private companion object {
        const val ACCOUNT_ID_KEY = "sam-travels.account.dropbox-id.v1"
        const val ACCOUNT_ARK_PREFIX = "sam-travels.account.recovery-key.v1:"
        val ACCOUNT_ID_PATTERN = Regex("^dbid:[A-Za-z0-9_-]{8,}$")
    }
}
