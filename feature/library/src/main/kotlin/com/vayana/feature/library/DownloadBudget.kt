package com.vayana.feature.library

import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.update

/**
 * Lets book downloads run side by side while the bytes they hold at once stay bounded: each download
 * buffers its encrypted and decrypted copy, so a library of small EPUBs downloads several at a time
 * and a large PDF downloads alone. A book larger than the whole budget still runs, by itself.
 *
 * Waiting suspends (no polling, no retries) and is cancellable; [maxConcurrent] also caps how many
 * requests go to the sync host together. Lock-free: the release in `finally` cannot be cancelled away.
 */
internal class DownloadBudget(private val limitBytes: Long, private val maxConcurrent: Int) {
    private data class Usage(val bytes: Long = 0, val running: Int = 0)

    private val usage = MutableStateFlow(Usage())

    val running: Int get() = usage.value.running

    private fun Usage.admits(need: Long) = running == 0 || (running < maxConcurrent && bytes + need <= limitBytes)

    suspend fun <T> withBudget(sizeBytes: Long?, block: suspend () -> T): T {
        // An unknown size counts as the largest book, so it never crowds memory.
        val need = (sizeBytes?.takeIf { it > 0 } ?: limitBytes).coerceAtMost(limitBytes)
        while (true) {
            val current = usage.value
            if (current.admits(need)) {
                if (usage.compareAndSet(current, Usage(current.bytes + need, current.running + 1))) break
            } else {
                usage.first { it.admits(need) }
            }
        }
        try {
            return block()
        } finally {
            usage.update { Usage(it.bytes - need, it.running - 1) }
        }
    }
}
