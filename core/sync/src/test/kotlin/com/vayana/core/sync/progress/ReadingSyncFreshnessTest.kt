package com.vayana.core.sync.progress

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue
import kotlinx.coroutines.test.runTest

class ReadingSyncFreshnessTest {
    @Test fun startupAndClockChangesNeverCountAsACompletedSync() {
        assertFalse(isReadingSyncFresh(Long.MIN_VALUE, 100))
        assertFalse(isReadingSyncFresh(100, 99))
        assertTrue(isReadingSyncFresh(100, 100))
        assertTrue(isReadingSyncFresh(100, 20_099))
        assertFalse(isReadingSyncFresh(100, 20_100))
    }

    @Test fun unchangedSlicesAreReusedAndChangesReloadOnlyTheirSlice() = runTest {
        val books = VersionedReadingSyncCache<List<String>>()
        val sessions = VersionedReadingSyncCache<List<String>>()
        var bookReads = 0
        var sessionReads = 0
        suspend fun readBooks(version: Long) = books.get(version) { bookReads++; listOf("book-$version") }
        suspend fun readSessions(version: Long) = sessions.get(version) { sessionReads++; listOf("session-$version") }
        repeat(10) { assertEquals(listOf("book-1"), readBooks(1)); readSessions(1) }
        assertEquals(1, bookReads)
        assertEquals(1, sessionReads)
        assertEquals(listOf("book-2"), readBooks(2))
        readSessions(1)
        assertEquals(2, bookReads)
        assertEquals(1, sessionReads)
    }

    @Test fun unknownCountersAndFailedLoadsNeverHideChanges() = runTest {
        val cache = VersionedReadingSyncCache<Int>()
        var reads = 0
        repeat(3) { cache.get(null) { ++reads } }
        assertEquals(3, reads)
        try { cache.get(4) { error("query failed") } } catch (_: IllegalStateException) { }
        assertEquals(4, cache.get(4) { ++reads })
    }

    @Test fun onlyCompletedSyncsMayClearPendingUploads() {
        for (status in ReadingProgressSyncStatus.entries) {
            assertEquals(status in setOf(ReadingProgressSyncStatus.PULLED, ReadingProgressSyncStatus.PUSHED,
                ReadingProgressSyncStatus.SYNCED, ReadingProgressSyncStatus.NO_CHANGES), status.isSuccessfulReadingSync())
        }
    }
}
