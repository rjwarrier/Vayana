package com.vayana.feature.library

import com.vayana.core.resources.LocalizedException
import com.vayana.core.resources.R
import com.vayana.core.resources.UiText
import com.vayana.core.sync.asset.GitHubAssetStoreException
import com.vayana.core.sync.asset.GitHubRetry
import java.io.InterruptedIOException
import java.net.ConnectException
import java.net.NoRouteToHostException
import java.net.SocketTimeoutException
import java.net.UnknownHostException
import javax.net.ssl.SSLException

/**
 * What went wrong in a sync, for the reader: a plain sentence saying what happened and what to do, followed on its
 * own line by GitHub's or the system's exact words (untranslated). Logs keep both; the sync sheet shows the sentence
 * and tucks the exact words under "Details" ([syncFailureHeadline], [syncFailureTechnicalDetail]).
 */
internal fun Throwable.syncFailureMessage(): UiText {
    (this as? LocalizedException)?.let { return it.text }
    val reason = syncFailureReason()
    val technical = syncFailureTechnical()?.take(MaxSyncFailureMessageChars) ?: return reason
    return UiText.Res(R.string.sync_failure_explained, reason, UiText.Raw(technical))
}

/** The plain sentence alone: no GitHub wording, for a snackbar or the sheet's headline. */
internal fun UiText.syncFailureHeadline(): UiText =
    if (this is UiText.Res && id == R.string.sync_failure_explained) args.first() as UiText else this

/** GitHub's or the system's exact words behind a [syncFailureMessage], if it carried any. */
internal fun UiText.syncFailureTechnicalDetail(): String? =
    if (this is UiText.Res && id == R.string.sync_failure_explained) (args.getOrNull(1) as? UiText.Raw)?.text else null

internal fun Throwable.syncFailureReason(): UiText = UiText.Res(
    when (this) {
        is GitHubAssetStoreException -> when (statusCode) {
            400 -> R.string.sync_error_upload_cut_off
            401 -> R.string.sync_error_token_rejected
            403 -> if (responseBody.contains("rate limit", ignoreCase = true)) R.string.sync_error_rate_limited else R.string.sync_error_no_permission
            404 -> R.string.sync_error_repository_not_found
            409 -> R.string.sync_error_concurrent_save
            422 -> R.string.sync_error_github_rejected
            429 -> R.string.sync_error_rate_limited
            408, in 500..599 -> R.string.sync_error_github_unavailable
            else -> R.string.sync_error_request_failed
        }
        is UnknownHostException, is ConnectException, is NoRouteToHostException -> R.string.sync_error_offline
        is SocketTimeoutException -> R.string.sync_error_timeout
        is SSLException -> R.string.sync_error_secure_connection
        is InterruptedIOException -> R.string.sync_error_timeout
        is javax.crypto.AEADBadTagException -> R.string.sync_error_asset_passphrase
        is java.io.IOException -> if (message.equals("timeout", ignoreCase = true)) R.string.sync_error_timeout else R.string.sync_error_connection_lost
        else -> R.string.sync_error_failed
    },
)

/** "GitHub git/blobs write failed: HTTP 401 · Bad credentials", or the exception's own message. */
internal fun Throwable.syncFailureTechnical(): String? = when (this) {
    is GitHubAssetStoreException -> {
        val said = GitHubMessageRegex.find(responseBody)?.groupValues?.get(1)?.takeIf(String::isNotBlank)
            ?: responseBody.takeIf(String::isNotBlank)?.take(MaxSyncFailureBodyChars)
        listOfNotNull(message, said).joinToString(" · ")
    }
    else -> message?.takeIf(String::isNotBlank)?.let { "${javaClass.simpleName}: $it" } ?: javaClass.simpleName
}?.takeIf(String::isNotBlank)

/** "Upload interrupted (upload cut short). Trying again, attempt 2 of 3…" */
internal fun GitHubRetry.notice(): UiText = UiText.Res(
    if (kind == GitHubRetry.Kind.UPLOAD) R.string.sync_retry_upload else R.string.sync_retry_download,
    UiText.Res(cause.retryCauseLabel()),
    attempt,
    maxAttempts,
)

private fun Throwable.retryCauseLabel(): Int = when (this) {
    is GitHubAssetStoreException -> when (statusCode) {
        400 -> R.string.sync_retry_cause_cut_short
        401, 403 -> R.string.sync_retry_cause_refused
        429 -> R.string.sync_retry_cause_rate_limited
        else -> R.string.sync_retry_cause_github_busy
    }
    is UnknownHostException, is ConnectException, is NoRouteToHostException -> R.string.sync_retry_cause_offline
    is InterruptedIOException -> R.string.sync_retry_cause_timed_out
    else -> R.string.sync_retry_cause_dropped
}

private val GitHubMessageRegex = Regex(""""message"\s*:\s*"((?:[^"\\]|\\.)*)"""")
private const val MaxSyncFailureBodyChars = 400
private const val MaxSyncFailureMessageChars = 600
