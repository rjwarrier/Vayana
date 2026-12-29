package com.vayana.core.common

import java.util.concurrent.atomic.AtomicBoolean
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.launch

/** Disarm after a successful operation so a reusable connection is left alone. */
class CancellationCleanup internal constructor(private val armed: AtomicBoolean, private val watcher: Job) : AutoCloseable {
    override fun close() {
        armed.set(false)
        watcher.cancel()
    }
}

/**
 * Unlike Job.invokeOnCompletion, this runs while cancellation begins, before a blocking read can finish.
 * Unconfined is intentional: disconnect must run on the cancelling thread, even if the read occupies its dispatcher.
 * Always close the returned registration in finally.
 */
suspend fun closeOnCancellation(cleanup: () -> Unit): CancellationCleanup {
    val armed = AtomicBoolean(true)
    val watcher = CoroutineScope(currentCoroutineContext()).launch(Dispatchers.Unconfined, start = CoroutineStart.UNDISPATCHED) {
        try { awaitCancellation() }
        finally {
            if (armed.getAndSet(false)) runCatching(cleanup)
        }
    }
    return CancellationCleanup(armed, watcher)
}
