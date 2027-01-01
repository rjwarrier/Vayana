package com.vayana.core.common

import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeout

class CancellationCleanupTest {
    @Test fun cancellationReleasesTheBlockingOperationBeforeItCompletes() = runBlocking {
        val entered = CountDownLatch(1)
        val released = CountDownLatch(1)
        val worker = launch(Dispatchers.IO) {
            val registration = closeOnCancellation { released.countDown() }
            try {
                entered.countDown()
                assertTrue(released.await(30, TimeUnit.SECONDS), "Cancellation did not release the read")
            } finally { registration.close() }
        }
        withContext(Dispatchers.IO) { assertTrue(entered.await(5, TimeUnit.SECONDS)) }
        worker.cancel()
        withTimeout(10_000) { worker.join() }
        assertEquals(0L, released.count)
    }

    @Test fun finishingNormallyDisarmsCleanupAndDoesNotKeepTheJobAlive() = runBlocking {
        var calls = 0
        withTimeout(10_000) {
            val worker = launch {
                val registration = closeOnCancellation { calls++ }
                registration.close()
                registration.close()
            }
            worker.join()
        }
        assertEquals(0, calls)
    }
}
