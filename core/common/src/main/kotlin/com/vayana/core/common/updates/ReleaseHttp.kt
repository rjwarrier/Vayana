package com.vayana.core.common.updates

import java.io.ByteArrayOutputStream
import java.io.IOException
import java.net.HttpURLConnection
import java.net.SocketTimeoutException
import java.net.URL
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull

internal suspend fun fetchLatestReleaseJson(
    userAgent: String,
    timeoutMillis: Long = 15_000,
    maxResponseBytes: Int = 256 * 1024,
    openConnection: () -> HttpURLConnection = { URL(LatestReleaseApi).openConnection() as HttpURLConnection },
): String = withTimeoutOrNull(timeoutMillis) {
    coroutineScope {
        val connection = openConnection()
        // Runs independently of the blocking read, so caller cancellation/deadlines close the socket promptly.
        val disconnect = launch(Dispatchers.IO, start = CoroutineStart.UNDISPATCHED) {
            try { awaitCancellation() } finally { connection.disconnect() }
        }
        try {
            withContext(Dispatchers.IO) {
                connection.connectTimeout = 5000
                connection.readTimeout = 5000
                connection.instanceFollowRedirects = false
                connection.useCaches = false
                connection.setRequestProperty("Accept", "application/vnd.github+json")
                connection.setRequestProperty("User-Agent", userAgent)
                if (connection.responseCode != HttpURLConnection.HTTP_OK) throw IOException("Release check HTTP ${connection.responseCode}")
                if (connection.contentLengthLong > maxResponseBytes) throw IOException("Release response too large")
                connection.inputStream.use { input ->
                    val output = ByteArrayOutputStream()
                    val buffer = ByteArray(8192)
                    while (true) {
                        currentCoroutineContext().ensureActive()
                        val count = input.read(buffer)
                        if (count < 0) break
                        if (output.size() + count > maxResponseBytes) throw IOException("Release response too large")
                        output.write(buffer, 0, count)
                    }
                    output.toString(Charsets.UTF_8.name())
                }
            }
        } finally {
            disconnect.cancelAndJoin()
        }
    }
} ?: throw SocketTimeoutException("Release check timed out")

private const val LatestReleaseApi = "https://api.github.com/repos/rjwarrier/Vayana/releases/latest"
