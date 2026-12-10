package com.vayana.core.common.updates

import com.vayana.core.common.runCatchingCancellable
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.async
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

internal data class ReleaseCheckCache(val checkedAt: Long = 0, val attemptedAt: Long = 0, val installedVersion: String = "")

internal interface ReleaseCheckStore {
    fun read(): ReleaseCheckCache
    fun write(cache: ReleaseCheckCache)
}

/** One shared request; cancelling one consumer does not cancel checks another consumer still needs. */
internal class ReleaseCheckEngine(
    private val scope: CoroutineScope,
    private val installedVersion: String,
    private val clock: () -> Long,
    private val store: ReleaseCheckStore,
    private val fetch: suspend () -> String,
) {
    private class Flight(val request: Deferred<Result<AppRelease?>>, var consumers: Int = 0)
    private val mutex = Mutex()
    private var inFlight: Flight? = null

    suspend fun checkAutomatic(): AppRelease? = check(manual = false)?.getOrNull()

    suspend fun checkManual(): Result<AppRelease?> = checkNotNull(check(manual = true))

    private suspend fun check(manual: Boolean): Result<AppRelease?>? {
        val flight = mutex.withLock {
            val active = inFlight?.takeIf { it.request.isActive }
            if (active != null) {
                active.consumers++
                active
            } else {
                val cache = store.read()
                val now = clock()
                if (!manual && cache.installedVersion == installedVersion &&
                    (!shouldCheckRelease(now, cache.checkedAt) || !retryDue(now, cache.attemptedAt))) return null
                Flight(scope.async(start = CoroutineStart.LAZY) { performCheck() }, consumers = 1).also {
                    inFlight = it
                    it.request.start()
                }
            }
        }
        try {
            return flight.request.await()
        } finally {
            withContext(NonCancellable) {
                mutex.withLock {
                    flight.consumers--
                    if (flight.consumers == 0) {
                        if (inFlight === flight) inFlight = null
                        if (flight.request.isActive) flight.request.cancel()
                    }
                }
            }
        }
    }

    private suspend fun performCheck(): Result<AppRelease?> = runCatchingCancellable {
        currentCoroutineContext().ensureActive()
        val previous = store.read()
        val attempt = ReleaseCheckCache(
            checkedAt = previous.checkedAt.takeIf { previous.installedVersion == installedVersion } ?: 0,
            attemptedAt = clock(), installedVersion = installedVersion,
        )
        store.write(attempt)
        val release = newerStableRelease(fetch(), installedVersion)
        currentCoroutineContext().ensureActive()
        store.write(attempt.copy(checkedAt = clock()))
        release
    }
}

private fun retryDue(now: Long, attemptedAt: Long): Boolean =
    attemptedAt <= 0 || now < attemptedAt || now - attemptedAt >= FailureRetryMillis

private const val FailureRetryMillis = 15L * 60 * 1000
