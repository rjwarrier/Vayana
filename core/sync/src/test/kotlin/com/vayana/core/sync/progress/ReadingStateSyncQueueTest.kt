package com.vayana.core.sync.progress

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest

@OptIn(ExperimentalCoroutinesApi::class)
class ReadingStateSyncQueueTest {
    @Test fun rapidEditsPublishOnceAndReadTheLatestState() = runTest {
        val published = mutableListOf<Int>()
        var state = 0
        val queue = ReadingStateSyncQueue(backgroundScope) { force ->
            assertTrue(force)
            published += state
        }
        repeat(100) { state++; queue.request(force = true) }
        runCurrent()
        advanceTimeBy(299)
        assertTrue(published.isEmpty())
        advanceTimeBy(1)
        runCurrent()
        assertEquals(listOf(100), published)
    }

    @Test fun refreshCannotDowngradeAPendingPublish() = runTest {
        val calls = mutableListOf<Boolean>()
        val queue = ReadingStateSyncQueue(backgroundScope) { calls += it }
        queue.request(force = false)
        queue.request(force = true)
        repeat(10) { queue.request(force = false) }
        runCurrent()
        advanceTimeBy(300)
        runCurrent()
        assertEquals(listOf(true), calls)
        queue.request(force = false)
        runCurrent()
        advanceTimeBy(300)
        runCurrent()
        assertEquals(listOf(true, false), calls)
    }

    @Test fun editsDuringACloudWriteBecomeOneFollowUpWithoutCancellingTheWrite() = runTest {
        val release = CompletableDeferred<Unit>()
        val calls = mutableListOf<Boolean>()
        var cancelled = false
        val queue = ReadingStateSyncQueue(backgroundScope) { force ->
            calls += force
            if (calls.size == 1) {
                try { release.await() }
                catch (error: CancellationException) { cancelled = true; throw error }
            }
        }
        queue.request(force = true)
        runCurrent()
        advanceTimeBy(300)
        runCurrent()
        repeat(100) { queue.request(force = true) }
        queue.request(force = false)
        advanceTimeBy(1000)
        assertEquals(listOf(true), calls)
        assertFalse(cancelled)
        release.complete(Unit)
        runCurrent()
        advanceTimeBy(300)
        runCurrent()
        assertEquals(listOf(true, true), calls)
        assertFalse(cancelled)
    }

    @Test fun continuousEditsDoNotPostponePublishingIndefinitely() = runTest {
        var calls = 0
        val queue = ReadingStateSyncQueue(backgroundScope) { calls++ }
        repeat(10) {
            queue.request(force = true)
            runCurrent()
            advanceTimeBy(100)
            runCurrent()
        }
        runCurrent()
        assertTrue(calls >= 3)
    }

    @Test fun unexpectedFailureDoesNotDisableFutureRequests() = runTest {
        var calls = 0
        val failures = mutableListOf<Exception>()
        val queue = ReadingStateSyncQueue(backgroundScope, onFailure = { failures += it }) {
            calls++
            if (calls == 1) error("temporary failure")
        }
        repeat(2) {
            queue.request(force = true)
            runCurrent()
            advanceTimeBy(300)
            runCurrent()
        }
        assertEquals(2, calls)
        assertEquals(1, failures.size)
    }

    @Test fun applicationShutdownCancelsTheWorker() = runTest {
        var cancelled = false
        val queue = ReadingStateSyncQueue(backgroundScope) {
            try { awaitCancellation() }
            finally { cancelled = true }
        }
        queue.request(force = true)
        runCurrent()
        advanceTimeBy(300)
        runCurrent()
        backgroundScope.coroutineContext[kotlinx.coroutines.Job]!!.cancel()
        runCurrent()
        assertTrue(cancelled)
    }
}
