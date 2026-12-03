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
    @Test fun formatFiltersAppearOnlyForMultipleNonemptyFormats() {
        assertTrue(deskVisibleFormats(listOf(0, 0, 0, 0)).isEmpty())
        assertTrue(deskVisibleFormats(listOf(1, 1, 0, 0)).isEmpty())
        assertTrue(deskVisibleFormats(listOf(5, 0, 0, 5)).isEmpty())
        assertEquals(listOf(0, 1, 3), deskVisibleFormats(listOf(3, 2, 0, 1)))
        assertEquals(listOf(0, 1, 2, 3), deskVisibleFormats(listOf(3, 1, 1, 1)))
    }
    @Test fun suggestionsSupportEverySelectableCountWithoutInventingBooks() {
        val unread = (1L..7L).map { book(it).copy(readingDisposition = "ACTIVE") }
        for (count in 1..5) {
            assertEquals((1L..count.toLong()).toList(),
                deskSuggestedBooks(unread, emptyList(), limit = count).map { it.id })
        }
        assertEquals(2, deskSuggestedBooks(unread.take(2), emptyList(), limit = 5).size)
    }
    @Test fun suggestionsPreferSeriesAndExcludeStartedOrDismissedBooks() {
        fun unread(id: Long) = book(id).copy(readingDisposition = "ACTIVE")
        val current = book(1).copy(series = "Series", seriesNumber = "1")
        val next = unread(2).copy(series = "Series", seriesNumber = "2")
        val rated = unread(3).copy(rating = 5f)
        val recent = unread(4).copy(createdAt = 100)
        val others = listOf(unread(5).copy(readingDisposition = "PAUSED"),
            unread(6).copy(readingDisposition = "DNF"), unread(7).copy(readingDisposition = "NOT_READING"),
            unread(8).copy(totalReadingSeconds = 600), unread(9).copy(finishedReadingAt = 1))
        val all = listOf(current, next, rated, recent) + others
        assertEquals(listOf(2L, 3L, 4L), deskSuggestedBooks(all, listOf(current)).map { it.id })
        assertTrue(deskSuggestedBooks(all, listOf(current), limit = 0).isEmpty())
    }
}
