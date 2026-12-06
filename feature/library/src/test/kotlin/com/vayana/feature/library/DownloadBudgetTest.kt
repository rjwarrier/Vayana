package com.vayana.feature.library

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest

class DownloadBudgetTest {
    private val mb = 1024L * 1024

    @Test fun `small books download side by side up to the concurrency cap`() = runTest {
        val budget = DownloadBudget(48 * mb, 3)
        val gate = CompletableDeferred<Unit>()
        var peak = 0
        val jobs = List(5) { async { budget.withBudget(2 * mb) { peak = maxOf(peak, budget.running); gate.await() } } }
        runCurrent()
        assertEquals(3, budget.running)
        gate.complete(Unit)
        jobs.awaitAll()
        assertEquals(3, peak)
        assertEquals(0, budget.running)
    }

    @Test fun `a large book runs alone and the others wait for it`() = runTest {
        val budget = DownloadBudget(48 * mb, 3)
        val large = CompletableDeferred<Unit>()
        val order = mutableListOf<String>()
        launch { budget.withBudget(40 * mb) { order += "large"; large.await() } }
        runCurrent()
        launch { budget.withBudget(10 * mb) { order += "small" } }
        runCurrent()
        assertEquals(listOf("large"), order)
        large.complete(Unit)
        runCurrent()
        assertEquals(listOf("large", "small"), order)
    }

    @Test fun `a book over the whole budget or of unknown size still runs by itself`() = runTest {
        val budget = DownloadBudget(48 * mb, 3)
        assertEquals("ok", budget.withBudget(90 * mb) { "ok" })
        assertEquals("ok", budget.withBudget(null) { "ok" })
        assertEquals(0, budget.running)
    }

    @Test fun `a failed download gives its share back`() = runTest {
        val budget = DownloadBudget(48 * mb, 3)
        runCatching { budget.withBudget(10 * mb) { error("network") } }
        assertEquals(0, budget.running)
    }
}
