package com.vayana.feature.library

import com.vayana.core.database.model.ReadingSession
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

@OptIn(ExperimentalCoroutinesApi::class)
class TodaySessionDeletionsTest {
    private fun session(id: String) = ReadingSession(1, id, 1, 1000, 61000, 60)

    @Test fun anotherRowCanBeDeletedWhileFirstIsPendingAndDuplicateTapsAreIgnored() = runTest {
        val gate = CompletableDeferred<Unit>()
        val removed = mutableListOf<String>()
        var published = 0
        val deletions = TodaySessionDeletions(this, remove = {
            removed += it.syncId
            if (it.syncId == "first") gate.await()
        }, publish = { published++ }, skipConfirmation = {})
        deletions.delete(session("first"), false)
        deletions.delete(session("first"), false)
        deletions.delete(session("second"), false)
        assertEquals(setOf("first", "second"), deletions.state.value.pending)
        runCurrent()
        assertEquals(listOf("first", "second"), removed)
        assertEquals(setOf("first"), deletions.state.value.pending)
        assertEquals(1, published)
        gate.complete(Unit)
        runCurrent()
        assertTrue(deletions.state.value.pending.isEmpty())
        assertEquals(2, published)
    }

    @Test fun failedRowCanBeRetriedWithoutBlockingOthersOrSavingConsentOnFailure() = runTest {
        var fail = true
        var suppressed = 0
        val published = mutableListOf<String>()
        val deletions = TodaySessionDeletions(this, remove = {
            if (it.syncId == "first" && fail) error("database unavailable")
            published += it.syncId
        }, publish = {}, skipConfirmation = { suppressed++ })
        deletions.delete(session("first"), true)
        deletions.delete(session("second"), false)
        runCurrent()
        assertEquals(setOf("first"), deletions.state.value.failed)
        assertEquals(listOf("second"), published)
        assertEquals(0, suppressed)
        assertTrue(deletions.state.value.pending.isEmpty())
        fail = false
        deletions.delete(session("first"), true)
        runCurrent()
        assertEquals(listOf("second", "first"), published)
        assertTrue(deletions.state.value.failed.isEmpty())
        assertEquals(1, suppressed)
    }

    @Test fun preferenceWriteFailureDoesNotPreventPublishingTheDeletion() = runTest {
        val events = mutableListOf<String>()
        val deletions = TodaySessionDeletions(this, remove = { events += "removed" },
            publish = { events += "scheduled" }, skipConfirmation = { error("preferences unavailable") })
        deletions.delete(session("first"), true)
        runCurrent()
        assertEquals(listOf("removed", "scheduled"), events)
        assertEquals(setOf("first"), deletions.state.value.failed)
        assertTrue(deletions.state.value.pending.isEmpty())
    }
}
