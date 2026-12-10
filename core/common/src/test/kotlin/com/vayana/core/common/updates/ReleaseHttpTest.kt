package com.vayana.core.common.updates

import java.io.ByteArrayInputStream
import java.io.IOException
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.SocketTimeoutException
import java.net.URL
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.async
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlin.test.*

class ReleaseHttpTest {
    @Test fun successBypassesHttpCachesAndClosesTheConnection() = runBlocking {
        val connection = FakeConnection(ByteArrayInputStream("response".toByteArray()))
        assertEquals("response", fetchLatestReleaseJson("Vayana/test", openConnection = { connection }))
        assertFalse(connection.useCaches)
        assertFalse(connection.instanceFollowRedirects)
        assertEquals("Vayana/test", connection.getRequestProperty("User-Agent"))
        assertTrue(connection.disconnected)
    }

    @Test fun statusAndResponseLimitsAreFailuresWithCleanup() = runBlocking {
        val denied = FakeConnection(ByteArrayInputStream(byteArrayOf()), code = 403)
        assertFailsWith<IOException> { fetchLatestReleaseJson("test", openConnection = { denied }) }
        assertTrue(denied.disconnected)
        val oversized = FakeConnection(ByteArrayInputStream(ByteArray(33)))
        assertFailsWith<IOException> { fetchLatestReleaseJson("test", maxResponseBytes = 32, openConnection = { oversized }) }
        assertTrue(oversized.disconnected)
        val declared = FakeConnection(ByteArrayInputStream(byteArrayOf()), declaredLength = 33)
        assertFailsWith<IOException> { fetchLatestReleaseJson("test", maxResponseBytes = 32, openConnection = { declared }) }
        assertTrue(declared.disconnected)
    }

    @Test fun cancellationDisconnectsAnActiveBlockingRead() = runBlocking {
        val stream = BlockingStream()
        val connection = FakeConnection(stream)
        val request = async { fetchLatestReleaseJson("test", openConnection = { connection }) }
        withTimeout(2000) { stream.started.await() }
        withTimeout(2000) { request.cancelAndJoin() }
        assertTrue(connection.disconnected)
    }

    @Test fun totalDeadlineIsReportedAsRetryableFailureRatherThanCallerCancellation() = runBlocking {
        val connection = FakeConnection(BlockingStream())
        assertFailsWith<SocketTimeoutException> {
            fetchLatestReleaseJson("test", timeoutMillis = 200, openConnection = { connection })
        }
        assertTrue(connection.disconnected)
    }

    private class FakeConnection(
        private val stream: InputStream,
        private val code: Int = 200,
        private val declaredLength: Long = -1,
    ) : HttpURLConnection(URL("https://example.test/release")) {
        @Volatile var disconnected = false
        override fun connect() = Unit
        override fun usingProxy() = false
        override fun getResponseCode() = code
        override fun getContentLengthLong() = declaredLength
        override fun getInputStream() = stream
        override fun disconnect() { disconnected = true; stream.close() }
    }

    private class BlockingStream : InputStream() {
        val started = CompletableDeferred<Unit>()
        private val closed = CountDownLatch(1)
        override fun read(): Int {
            started.complete(Unit)
            if (!closed.await(5, TimeUnit.SECONDS)) error("Cancellation did not close the stream")
            throw IOException("closed")
        }
        override fun read(buffer: ByteArray, offset: Int, length: Int) = read()
        override fun close() { closed.countDown() }
    }
}
