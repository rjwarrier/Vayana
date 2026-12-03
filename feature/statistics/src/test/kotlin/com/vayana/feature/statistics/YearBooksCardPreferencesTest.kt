package com.vayana.feature.statistics

import com.vayana.core.database.model.Book
import com.vayana.core.database.model.BookFileAvailability
import com.vayana.core.database.model.BookFormat
import kotlin.test.Test
import kotlin.test.assertEquals

class YearBooksCardPreferencesTest {
    @Test fun customAppearanceSurvivesSavingAndReopening() {
        val custom = YearBooksCardPreferences(YearBooksLayout.COVERS, YearBooksSort.RATING, YearBooksFormat.PHYSICAL,
            bookLimit = 17, showChart = false, showGoal = false, showSummary = false, showFormats = false,
            showCovers = false, showAuthors = false, showDates = false, showRatings = true, showReview = false,
            compact = true, chartHeight = 120)
        assertEquals(custom, YearBooksCardPreferences.decode(custom.encode()))
    }

    @Test fun damagedAndFuturePreferencesRecoverWithBoundedValues() {
        assertEquals(YearBooksCardPreferences(), YearBooksCardPreferences.decode("broken"))
        val preferences = YearBooksCardPreferences.decode("""{"layout":"FUTURE","sort":"FUTURE","format":"FUTURE","bookLimit":999,"chartHeight":-1} """)
        assertEquals(YearBooksLayout.LIST, preferences.layout)
        assertEquals(YearBooksSort.NEWEST, preferences.sort)
        assertEquals(YearBooksFormat.ALL, preferences.format)
        assertEquals(24, preferences.bookLimit)
        assertEquals(32, preferences.chartHeight)
        assertEquals(1, YearBooksCardPreferences.decode("""{"bookLimit":0}""").bookLimit)
    }

    @Test fun formatFiltersIncludeExternalEbooksAndDoNotLimitTheFullList() {
        val books = listOf(book(1, BookFormat.EPUB), book(2, BookFormat.OTHER_EBOOK),
            book(3, BookFormat.AUDIOBOOK), book(4, BookFormat.PHYSICAL))
        assertEquals(listOf(2L, 1L), yearCardBooks(books, YearBooksCardPreferences(format = YearBooksFormat.EBOOKS, bookLimit = 1)).map { it.id })
        assertEquals(listOf(3L), yearCardBooks(books, YearBooksCardPreferences(format = YearBooksFormat.AUDIOBOOKS)).map { it.id })
        assertEquals(listOf(4L), yearCardBooks(books, YearBooksCardPreferences(format = YearBooksFormat.PHYSICAL)).map { it.id })
        assertEquals(4, yearCardBooks(books, YearBooksCardPreferences(bookLimit = 1)).size)
    }

    @Test fun allSortsAreStableAndRatingsBreakTiesByFinishDate() {
        val books = listOf(book(1).copy(title = "Zebra", rating = 4f),
            book(2).copy(title = "apple", rating = 4f), book(3).copy(title = "Bee", rating = 5f))
        fun ids(sort: YearBooksSort) = yearCardBooks(books, YearBooksCardPreferences(sort = sort)).map { it.id }
        assertEquals(listOf(3L, 2L, 1L), ids(YearBooksSort.NEWEST))
        assertEquals(listOf(1L, 2L, 3L), ids(YearBooksSort.OLDEST))
        assertEquals(listOf(2L, 3L, 1L), ids(YearBooksSort.TITLE))
        assertEquals(listOf(3L, 2L, 1L), ids(YearBooksSort.RATING))
    }

    private fun book(id: Long, format: BookFormat = BookFormat.EPUB) = Book(
        id = id, syncId = "book-$id", title = "Book $id", author = null, series = null, seriesNumber = null,
        description = null, coverPath = null, filePath = "", fileAvailability = BookFileAvailability.MISSING,
        format = format, fileHash = "hash-$id", readingPercent = 1f, rating = 0f, createdAt = 0,
        updatedAt = 0, lastReadAt = null, lastLocator = null, finishedReadingAt = id * 1000,
    )
}
