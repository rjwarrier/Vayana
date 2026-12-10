package com.vayana.core.common.updates

import java.io.IOException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.async
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import kotlin.test.*

@OptIn(ExperimentalCoroutinesApi::class)
class ReleaseCheckEngineTest {
    @Test fun overlappingAutomaticAndManualChecksShareOneRequestAndResult() = runTest {
        val store = MemoryStore()
        val response = CompletableDeferred<String>()
        var requests = 0
        val engine = ReleaseCheckEngine(backgroundScope, "0.97", { Now }, store) { requests++; response.await() }
        val automatic = async { engine.checkAutomatic() }
        val manual = async { engine.checkManual() }
        runCurrent()
        assertEquals(1, requests)
        response.complete(NewRelease)
        assertEquals(automatic.await(), manual.await().getOrThrow())
        assertEquals(Now, store.cache.checkedAt)
        assertEquals(2, store.writes)
    }

    @Test fun cancellingOneConsumerKeepsTheOtherConsumersRequestAlive() = runTest {
        val response = CompletableDeferred<String>()
        var stopped = false
        val engine = ReleaseCheckEngine(backgroundScope, "0.97", { Now }, MemoryStore()) {
            try { response.await() } finally { stopped = true }
        }
        val automatic = async { engine.checkAutomatic() }
        val manual = async { engine.checkManual() }
        runCurrent()
        automatic.cancelAndJoin()
        runCurrent()
        assertFalse(stopped)
        response.complete(NewRelease)
        assertEquals("0.98", manual.await().getOrThrow()?.version)
    }

    @Test fun cancellingTheLastConsumerCancelsWorkWithoutRecordingSuccessAndManualRetryWorks() = runTest {
        val store = MemoryStore()
        var response = CompletableDeferred<String>()
        var stopped = 0
        var requests = 0
        val engine = ReleaseCheckEngine(backgroundScope, "0.97", { Now }, store) {
            requests++
            try { response.await() } finally { stopped++ }
        }
        val first = async { engine.checkManual() }
        runCurrent()
        first.cancelAndJoin()
        runCurrent()
        assertEquals(1, stopped)
        assertEquals(0L, store.cache.checkedAt)
        response = CompletableDeferred()
        val second = async { engine.checkManual() }
        runCurrent()
        response.complete(NewRelease)
        assertEquals("0.98", second.await().getOrThrow()?.version)
        assertEquals(2, requests)
    }

    @Test fun successfulAutomaticChecksWaitADayButEveryCompletedManualCheckCanRefresh() = runTest {
        var now = Now
        var requests = 0
        val engine = ReleaseCheckEngine(backgroundScope, "0.97", { now }, MemoryStore()) { requests++; NewRelease }
        assertNotNull(engine.checkAutomatic())
        assertNull(engine.checkAutomatic())
        assertEquals(1, requests)
        assertTrue(engine.checkManual().isSuccess)
        assertTrue(engine.checkManual().isSuccess)
        assertEquals(3, requests)
        now += Day - 1
        assertNull(engine.checkAutomatic())
        now++
        assertNotNull(engine.checkAutomatic())
        assertEquals(4, requests)
    }

    @Test fun failuresBackOffAutomaticallyButManualChecksBypassTheBackoff() = runTest {
        var now = Now
        var requests = 0
        val store = MemoryStore()
        val engine = ReleaseCheckEngine(backgroundScope, "0.97", { now }, store) { requests++; throw IOException("offline") }
        assertNull(engine.checkAutomatic())
        assertNull(engine.checkAutomatic())
        assertEquals(1, requests)
        assertEquals(0L, store.cache.checkedAt)
        assertTrue(engine.checkManual().isFailure)
        assertEquals(2, requests)
        now += 15 * 60 * 1000 - 1
        assertNull(engine.checkAutomatic())
        assertEquals(2, requests)
        now++
        assertNull(engine.checkAutomatic())
        assertEquals(3, requests)
    }

    @Test fun aCacheForAnOlderInstalledVersionDoesNotDelayCheckingTheNewBuild() = runTest {
        val store = MemoryStore(ReleaseCheckCache(Now, Now, "0.96"))
        var requests = 0
        val engine = ReleaseCheckEngine(backgroundScope, "0.97", { Now }, store) { requests++; NewRelease }
        assertNotNull(engine.checkAutomatic())
        assertEquals("0.97", store.cache.installedVersion)
        assertNull(engine.checkAutomatic())
        assertEquals(1, requests)
    }

    @Test fun malformedResponsesFailAndDoNotConsumeTheDailySuccessLimit() = runTest {
        val store = MemoryStore()
        var response = "not json"
        val engine = ReleaseCheckEngine(backgroundScope, "0.97", { Now }, store) { response }
        assertTrue(engine.checkManual().isFailure)
        assertEquals(0L, store.cache.checkedAt)
        response = NewRelease
        assertEquals("0.98", engine.checkManual().getOrThrow()?.version)
        assertEquals(Now, store.cache.checkedAt)
    }

    private class MemoryStore(var cache: ReleaseCheckCache = ReleaseCheckCache()) : ReleaseCheckStore {
        var writes = 0
        override fun read() = cache
        override fun write(cache: ReleaseCheckCache) { this.cache = cache; writes++ }
    }
}

private const val Now = 1_000_000_000L
private const val Day = 24L * 60 * 60 * 1000
private const val NewRelease = """{"tag_name":"v0.98","draft":false,"prerelease":false}"""
