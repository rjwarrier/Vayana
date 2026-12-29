package com.vayana.feature.library

import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit

/** Do not turn a rejected passphrase or failed transfer into a successful sync with zero covers. */
internal suspend fun <T> downloadCoversConcurrently(targets: List<T>, parallelism: Int, download: suspend (T) -> Int): Int =
    coroutineScope {
        val permits = Semaphore(parallelism)
        targets.map { target -> async { permits.withPermit { download(target) } } }.sumOf { it.await() }
    }
