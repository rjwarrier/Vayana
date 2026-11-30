package com.vayana.feature.library
import com.vayana.core.database.model.*
import kotlin.test.*
class ReadingDeskTest {
    private fun book(id: Long = 1, format: BookFormat = BookFormat.EPUB) = Book(
        id = id, syncId = "book-$id", title = "Book $id", author = null, series = null,
        seriesNumber = null, description = null, coverPath = null, filePath = "",
        fileAvailability = BookFileAvailability.MISSING, format = format, fileHash = "hash-$id",
        readingPercent = 0f, rating = 0f, createdAt = 0, updatedAt = 0, lastReadAt = null,
        lastLocator = null, readingDisposition = "READING")
    @Test fun everyFormatCanBeExplicitlyReadingWithoutLocalFileOrProgress() {
        assertEquals(BookFormat.entries.size, deskBooks(BookFormat.entries.mapIndexed { i, f -> book(i.toLong(), f) }, .95f).size)
    }
    @Test fun noThreeBookLimitAndDeterministicTies() {
        assertEquals((1L..200L).toList(), deskBooks((200L downTo 1L).map { book(it) }, .95f).map { it.id })
    }
    @Test fun pausedDnfAndActuallyFinishedAreExcluded() {
        assertTrue(deskBooks(listOf(book().copy(readingDisposition = "PAUSED"), book(2).copy(readingDisposition = "DNF"), book(3).copy(finishedReadingAt = 4)), .95f).isEmpty())
    }
    @Test fun fiveMinuteAutomaticStartAndExplicitThresholdOverride() {
        assertFalse(book().copy(readingDisposition = "ACTIVE", totalReadingSeconds = 299).isCurrentlyReading(.95f))
        assertTrue(book().copy(readingDisposition = "ACTIVE", totalReadingSeconds = 300).isCurrentlyReading(.95f))
        assertTrue(book().copy(readingPercent = .96f).isCurrentlyReading(.95f))
        assertFalse(book().copy(readingDisposition = "ACTIVE", totalReadingSeconds = 300, readingPercent = .96f).isCurrentlyReading(.95f))
    }
    @Test fun notReadingPreservesStartedHistoryButNeverAppearsOnDesk() {
        for (format in BookFormat.entries) {
            val saved = book(format = format).copy(readingDisposition = "NOT_READING", readingPercent = .4f,
                totalReadingSeconds = 600, startedReadingAt = 100, lastReadAt = 200)
            assertTrue(saved.hasStartedReading())
            assertFalse(saved.isCurrentlyReading(.95f))
            assertTrue(deskBooks(listOf(saved), .95f).isEmpty())
        }
    }
    @Test fun independentBooksRetainTheirProgress() {
        val books = listOf(book().copy(readingPercent = .2f), book(2, BookFormat.AUDIOBOOK).copy(readingPercent = .7f))
        assertEquals(listOf(.2f, .7f), deskBooks(books, .95f).map { it.readingPercent })
    }
    @Test fun visitOrderSurvivesReadingCheckpointsAndAppendsNewBooks() {
        val visitOrder = listOf(2L, 1L)
        val checkpoint = listOf(book(1).copy(lastReadAt = 9_000), book(2), book(3))
        assertEquals(listOf(2L, 1L, 3L), stableDeskBooks(checkpoint, visitOrder).map { it.id })
        assertEquals(listOf(1L, 3L), stableDeskBooks(checkpoint.filterNot { it.id == 2L }, visitOrder).map { it.id })
    }
}
