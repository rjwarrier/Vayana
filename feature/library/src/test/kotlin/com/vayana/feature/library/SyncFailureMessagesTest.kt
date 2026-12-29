package com.vayana.feature.library

import com.vayana.core.resources.LocalizedException
import com.vayana.core.resources.R
import com.vayana.core.resources.UiText
import com.vayana.core.sync.asset.GitHubAssetStoreException
import com.vayana.core.sync.asset.GitHubRetry
import java.io.IOException
import java.net.SocketTimeoutException
import java.net.UnknownHostException
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

class SyncFailureMessagesTest {
    private fun github(status: Int, body: String) = GitHubAssetStoreException("GitHub git/blobs write failed", status, body)

    @Test
    fun githubFailuresBecomeAPlainReasonWithGitHubsOwnWordsKeptAsDetail() {
        val message = github(401, """{"message":"Bad credentials","documentation_url":"https://docs.github.com/rest","status":"401"}""")
            .syncFailureMessage()
        assertEquals(UiText.Res(R.string.sync_error_token_rejected), message.syncFailureHeadline())
        assertEquals("GitHub git/blobs write failed: HTTP 401 · Bad credentials", message.syncFailureTechnicalDetail())
    }

    @Test
    fun eachKindOfFailureGetsItsOwnReason() {
        val cases = mapOf(
            github(400, """{"message": "We received a malformed request from your client."}""") to R.string.sync_error_upload_cut_off,
            github(403, """{"message":"API rate limit exceeded for user"}""") to R.string.sync_error_rate_limited,
            github(403, """{"message":"Resource not accessible by personal access token"}""") to R.string.sync_error_no_permission,
            github(404, """{"message":"Not Found"}""") to R.string.sync_error_repository_not_found,
            github(409, "{}") to R.string.sync_error_concurrent_save,
            github(422, "{}") to R.string.sync_error_github_rejected,
            github(502, "") to R.string.sync_error_github_unavailable,
            github(418, "") to R.string.sync_error_request_failed,
            UnknownHostException("Unable to resolve host \"api.github.com\"") to R.string.sync_error_offline,
            SocketTimeoutException("Read timed out") to R.string.sync_error_timeout,
            IOException("timeout") to R.string.sync_error_timeout,
            IOException("Connection reset") to R.string.sync_error_connection_lost,
            IllegalStateException("boom") to R.string.sync_error_failed,
            javax.crypto.AEADBadTagException("Tag mismatch") to R.string.sync_error_asset_passphrase,
        )
        cases.forEach { (failure, reason) ->
            assertEquals(UiText.Res(reason), failure.syncFailureMessage().syncFailureHeadline(), failure.toString())
        }
    }

    @Test
    fun aLocalizedFailureKeepsItsOwnTextAndHasNoDetail() {
        val text = UiText.Res(R.string.sync_detail_snapshot_save_failed)
        val message = LocalizedException(text).syncFailureMessage()
        assertEquals(text, message)
        assertEquals(text, message.syncFailureHeadline())
        assertNull(message.syncFailureTechnicalDetail())
    }

    @Test
    fun aRetrySaysWhatIsRetriedWhyAndWhichTry() {
        val retry = GitHubRetry(GitHubRetry.Kind.UPLOAD, "git/blobs", attempt = 2, maxAttempts = 3, waitMillis = 2_000, cause = github(400, ""))
        assertEquals(UiText.Res(R.string.sync_retry_upload, UiText.Res(R.string.sync_retry_cause_cut_short), 2, 3), retry.notice())
        val download = retry.copy(kind = GitHubRetry.Kind.DOWNLOAD, cause = UnknownHostException("api.github.com"))
        assertEquals(UiText.Res(R.string.sync_retry_download, UiText.Res(R.string.sync_retry_cause_offline), 2, 3), download.notice())
    }
}
