package com.vayana.core.database.repository

import com.vayana.core.database.entity.BookEntity
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Test

class CloudReadingDispositionTest {
    private val book = BookEntity(
        title = "Book", author = null, series = null, seriesNumber = null, description = null,
        coverPath = null, filePath = "", format = "EPUB", fileHash = "hash", lastLocator = "end",
        readingPercent = 1f, rating = 0f, groupId = null, isDeleted = false, wordCount = null,
        pageEstimate = null, createdAt = 1, updatedAt = 1000, lastReadAt = 100,
        finishedReadingAt = 100, dispositionUpdatedAt = 50,
    )
    private val state = CloudReadingDisposition("book", "hash", "READING", null, 200, 10, null, 0f, null, 100)

    @Test fun explicitRestartClearsCompletionWithoutAFileOrLocator() {
        val merged = book.withSyncedReadingDisposition(state)
        assertEquals("READING", merged.readingDisposition)
        assertNull(merged.finishedReadingAt)
        assertNull(merged.lastLocator)
        assertEquals(0f, merged.readingPercent)
        assertEquals(200L, merged.lastReadAt)
        assertEquals(1000L, merged.updatedAt)
        assertEquals(merged, merged.withSyncedReadingDisposition(state))
    }

    @Test fun newerReadingPositionSurvivesAnOlderStatusChange() {
        val fresh = book.copy(lastReadAt = 300, readingPercent = .5f, lastLocator = "middle", finishedReadingAt = null)
        val merged = fresh.withSyncedReadingDisposition(state)
        assertEquals("READING", merged.readingDisposition)
        assertEquals(.5f, merged.readingPercent)
        assertEquals("middle", merged.lastLocator)
        assertEquals(300L, merged.lastReadAt)
    }

    @Test fun finishingAPhysicalBookSyncsWithoutALocator() {
        val merged = book.copy(format = "PHYSICAL", finishedReadingAt = null, readingPercent = .5f)
            .withSyncedReadingDisposition(state.copy(disposition = "ACTIVE", finishedReadingAt = 200, readingPercent = 1f))
        assertEquals(200L, merged.finishedReadingAt)
        assertEquals(1f, merged.readingPercent)
    }

    @Test fun staleInvalidAndDeletedChangesCannotOverrideStatus() {
        assertEquals(book, book.withSyncedReadingDisposition(state.copy(updatedAt = 49)))
        assertEquals(book, book.withSyncedReadingDisposition(state.copy(updatedAt = 50)))
        assertEquals(book, book.withSyncedReadingDisposition(state.copy(disposition = "invalid")))
        assertEquals(book, book.withSyncedReadingDisposition(state.copy(readingPercent = Float.NaN)))
        val deleted = book.copy(isDeleted = true)
        assertEquals(deleted, deleted.withSyncedReadingDisposition(state))
    }

    @Test fun removingFromDeskPreservesProgressAndHistory() {
        for (disposition in listOf("NOT_READING", "PAUSED", "DNF", "ACTIVE")) {
            val merged = book.withSyncedReadingDisposition(state.copy(disposition = disposition))
            assertEquals(disposition, merged.readingDisposition)
            assertEquals(book.lastLocator, merged.lastLocator)
            assertEquals(book.finishedReadingAt, merged.finishedReadingAt)
            assertEquals(book.readingPercent, merged.readingPercent)
        }
    }
}
