package com.vayana.feature.library

import com.vayana.core.database.model.Book
import com.vayana.core.database.model.BookFileAvailability
import com.vayana.core.database.model.BookFormat
import java.time.Instant
import java.time.ZoneOffset
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class LibraryStatsShareModelTest {
    private val zone = ZoneOffset.UTC
    private fun finishedAt(year: Int, month: Int, day: Int) =
        Instant.parse("%04d-%02d-%02dT12:00:00Z".format(year, month, day)).toEpochMilli()

    @Test
    fun onlyBooksFinishedInTheResolvedYearAreIncluded() {
        val books = listOf(
            book(1, "Austen", finishedAt(2025, 12, 31), pageCount = 200),
            book(2, "Austen", finishedAt(2026, 1, 5), pageCount = 300),
            book(3, "Eliot", finishedAt(2026, 6, 20), pageCount = 400),
            book(4, " Austen ", null, pageCount = 50), // never finished
        )
        val snapshot = yearInBooksSnapshot(books, goal = 12, zone = zone)
        assertEquals(2026, snapshot.year)
        assertEquals(2, snapshot.bookCount)
        assertEquals(listOf(2L, 3L), snapshot.books.map { it.id })
        assertEquals(listOf(1, 2), snapshot.books.map { it.order })
        assertEquals(700, snapshot.totalPages)
        assertTrue(snapshot.pagesKnown)
    }

    @Test
    fun aFinishDateLeftOnABookTheReaderWentBackIntoDoesNotCount() {
        val books = listOf(
            book(1, "Austen", finishedAt(2026, 2, 1)),
            book(2, "Bradbury", finishedAt(2026, 3, 1)).copy(readingPercent = 0.54f), // went back to the middle
            book(3, "Eliot", finishedAt(2026, 4, 1)).copy(readingPercent = 0.985f), // past the 98% "finished at"
        )
        val snapshot = yearInBooksSnapshot(books, goal = 0, zone = zone, finishedFraction = 0.98f)
        assertEquals(listOf(1L, 3L), snapshot.books.map { it.id })
        assertEquals(listOf(1, 2), snapshot.books.map { it.order })
    }

    @Test
    fun fallsBackToTheMostRecentYearWithAFinishedBookWhenNoneGiven() {
        val books = listOf(book(1, "Austen", finishedAt(2024, 3, 1), pageCount = 100))
        val snapshot = yearInBooksSnapshot(books, goal = 0, zone = zone)
        assertEquals(2024, snapshot.year)
        assertEquals(1, snapshot.bookCount)
    }

    @Test
    fun pagesAreUnknownWhenNoBookHasAPageCount() {
        val books = listOf(
            book(1, "Austen", finishedAt(2026, 1, 1), pageCount = null),
            book(2, "Eliot", finishedAt(2026, 2, 1), pageCount = null),
        )
        val snapshot = yearInBooksSnapshot(books, goal = 0, zone = zone, year = 2026)
        assertFalse(snapshot.pagesKnown)
        assertEquals(0, snapshot.totalPages)
        assertNull(snapshot.averagePagesPerBook)
    }

    @Test
    fun longestBookFallsBackToReadingTimeWhenPagesAreUnknown() {
        val books = listOf(
            book(1, "Austen", finishedAt(2026, 1, 1), pageCount = null, readingSeconds = 1000),
            book(2, "Eliot", finishedAt(2026, 2, 1), pageCount = null, readingSeconds = 5000),
        )
        val snapshot = yearInBooksSnapshot(books, goal = 0, zone = zone, year = 2026)
        assertEquals(2L, snapshot.longestBook?.id)
    }

    @Test
    fun mostReadAuthorMergesCaseInsensitiveDuplicates() {
        val books = listOf(
            book(1, "Jane Austen", finishedAt(2026, 1, 1)),
            book(2, "jane austen", finishedAt(2026, 2, 1)),
            book(3, "George Eliot", finishedAt(2026, 3, 1)),
        )
        val snapshot = yearInBooksSnapshot(books, goal = 0, zone = zone, year = 2026)
        assertEquals("Jane Austen", snapshot.mostReadAuthor?.first)
        assertEquals(2, snapshot.mostReadAuthor?.second)
    }

    @Test
    fun mostReadAuthorBreaksCountTiesAlphabetically() {
        val books = listOf(
            book(1, "Zed Author", finishedAt(2026, 1, 1)),
            book(2, "Amy Author", finishedAt(2026, 2, 1)),
        )
        val snapshot = yearInBooksSnapshot(books, goal = 0, zone = zone, year = 2026)
        assertEquals("Amy Author", snapshot.mostReadAuthor?.first)
        assertEquals(1, snapshot.mostReadAuthor?.second)
    }

    @Test
    fun goalFractionAndRemainingFollowTheSetting() {
        val books = (1..5).map { book(it.toLong(), "A", finishedAt(2026, 1, it)) }
        val withGoal = yearInBooksSnapshot(books, goal = 20, zone = zone, year = 2026)
        assertEquals(15, withGoal.goalRemaining)
        assertEquals(0.25f, withGoal.goalFraction)
        val noGoal = yearInBooksSnapshot(books, goal = 0, zone = zone, year = 2026)
        assertEquals(0, noGoal.goalRemaining)
        assertEquals(1f, noGoal.goalFraction)
    }

    @Test
    fun sampleEvenlyKeepsEveryItemWhenUnderTheLimitAndIsDeterministicOtherwise() {
        val (all, complete) = sampleEvenly((1..5).toList(), 10)
        assertTrue(complete)
        assertEquals((1..5).toList(), all)
        val (sample, sampled) = sampleEvenly((1..100).toList(), 10)
        assertFalse(sampled)
        assertEquals(10, sample.size)
        assertEquals(sample, sampleEvenly((1..100).toList(), 10).first)
    }

    @Test
    fun wallGridHasNoEmptyRowsAndFitsItsArea() {
        for (count in 1..20) {
            val grid = yearWallGrid(count, width = 920f, height = 1362f, gap = 20f)
            assertTrue(grid.columns * grid.rows >= count, "room for all $count")
            assertTrue((grid.rows - 1) * grid.columns < count, "no empty row for $count")
            assertTrue(grid.columns * grid.cellWidth + (grid.columns - 1) * 20f <= 920.5f)
            assertTrue(grid.rows * grid.cellHeight + (grid.rows - 1) * 20f <= 1362.5f)
        }
        assertEquals(0, yearWallGrid(0, 920f, 1362f, 20f).columns)
    }

    @Test
    fun mosaicRowsHoldExactlyTheBooksWithNoEmptyTiles() {
        for (count in 1..20) {
            val rows = yearMosaicRows(count)
            assertEquals(count, rows.sum())
            assertTrue(rows.all { it >= 1 })
            assertTrue(rows.max() - rows.min() <= 1)
        }
        assertEquals(listOf(5, 5, 5, 5), yearMosaicRows(20))
        assertTrue(yearMosaicRows(0).isEmpty())
    }

    @Test
    fun shelfRowsStayWithinTheGivenWidthExceptPossiblyTheLastRow() {
        val books = (1..40).map { book(it.toLong(), "A", finishedAt(2026, 1, 1), pageCount = 100 + it * 10) }
            .let { yearInBooksSnapshot(it, goal = 0, zone = zone, year = 2026) }.books
        val (rows, complete) = yearShelfRows(books, maxRows = 3, shelfWidth = 896f)
        assertTrue(complete)
        assertEquals(3, rows.size)
        assertEquals(40, rows.sumOf { it.size })
        rows.dropLast(1).forEach { row -> assertTrue(row.sumOf { (it.width + 6f).toDouble() } <= 896f + 1f) }
    }

    private fun book(id: Long, author: String?, finishedAt: Long?, pageCount: Int? = null, readingSeconds: Long = 0L) = Book(
        id = id, syncId = "sync-$id", title = "Book $id", author = author, series = null,
        seriesNumber = null, description = null, coverPath = null, filePath = "books/$id.epub",
        fileAvailability = BookFileAvailability.LOCAL, format = BookFormat.EPUB, fileHash = "hash-$id",
        readingPercent = if (finishedAt != null) 1f else 0f, rating = 0f, createdAt = id, updatedAt = id,
        lastReadAt = null, lastLocator = null, finishedReadingAt = finishedAt, totalReadingSeconds = readingSeconds,
        pageCount = pageCount,
    )
}
