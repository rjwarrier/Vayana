package com.vayana.feature.library

import android.graphics.Bitmap
import android.graphics.Typeface
import java.time.Month
import java.time.format.TextStyle
import java.util.Locale
import kotlin.test.Test
import kotlin.test.assertEquals
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment

@RunWith(RobolectricTestRunner::class)
class LibraryStatsShareRenderTest {
    private val fonts = LibraryShareFonts(Typeface.DEFAULT, Typeface.DEFAULT)
    private val monthAbbreviations = (1..12).map { Month.of(it).getDisplayName(TextStyle.SHORT, Locale.US) }
    private val copy = YearInBooksShareCopy(
        eyebrowWall = "My 2026 in books", eyebrowStats = "2026 · Year in books", eyebrowShelf = "My 2026 shelf",
        eyebrowMosaic = "My 2026 in books", eyebrowTimeline = "2026, month by month", booksHeadline = "books",
        shelvedHeadlinePrefix = "A year,", shelvedHeadlineWord = "shelved.", booksReadThisYear = "books read this year",
        booksReadLabel = "books read", toGoal = "to goal", ofGoal = "of", pagesLabel = "pages", hoursLabel = "hours",
        longestLabel = "Longest", mostReadLabel = "Most read", booksByMonthLabel = "Books by month",
        aboutAPageAverage = "about 390 a book", aboutAnHourAverage = "30 min a day", readInYear = "Read in 2026",
        booksStartToFinish = "books, start to finish.", tagline = "Read. Undisturbed.", unknownAuthor = "Unknown author",
        monthAbbreviations = monthAbbreviations,
    )

    private fun snapshot(bookCount: Int, goal: Int = 24, pagesKnown: Boolean = true) = YearInBooksSnapshot(
        year = 2026,
        books = (1..bookCount).map {
            YearBook(
                id = it.toLong(), title = "Book Title Number $it That Runs On A While", author = "Author $it",
                pageCount = if (pagesKnown) 100 + it else null, readingSeconds = 3600L,
                month = ((it - 1) % 12) + 1, order = it,
            )
        },
        goal = goal,
    )

    @Test
    fun rendersEveryLayoutAtItsDesignedSize() {
        val context = RuntimeEnvironment.getApplication()
        val data = snapshot(19)
        for (layout in LibraryShareLayout.entries) {
            val bitmap = renderYearInBooksCard(context, layout, data, copy, fonts)
            assertEquals(layout.format.width, bitmap.width)
            assertEquals(layout.format.height, bitmap.height)
            assertEquals(Bitmap.Config.ARGB_8888, bitmap.config)
            bitmap.recycle()
        }
    }

    @Test
    fun rendersScaledPreviewsAtTheRequestedFraction() {
        val context = RuntimeEnvironment.getApplication()
        val data = snapshot(19)
        for (layout in LibraryShareLayout.entries) {
            val bitmap = renderYearInBooksCard(context, layout, data, copy, fonts, scale = 0.5f)
            assertEquals(layout.format.width / 2, bitmap.width)
            assertEquals(layout.format.height / 2, bitmap.height)
            bitmap.recycle()
        }
    }

    @Test
    fun rendersEveryLayoutWithRealCovers() {
        val context = RuntimeEnvironment.getApplication()
        val data = snapshot(30)
        val cover = Bitmap.createBitmap(200, 300, Bitmap.Config.RGB_565).apply { eraseColor(0xFF336699.toInt()) }
        val covers = data.books.filter { it.order % 2 == 0 }.associate { it.id to YearCover(cover, 0xFF336699.toInt(), 0xFFF5F0E8.toInt()) }
        for (layout in LibraryShareLayout.entries) {
            val bitmap = renderYearInBooksCard(context, layout, data, copy, fonts, covers = covers)
            assertEquals(layout.format.width, bitmap.width)
            bitmap.recycle()
        }
    }

    @Test
    fun missingOrUnreadableCoverFilesAreLeftOut() {
        val books = snapshot(2).books.mapIndexed { i, book -> book.copy(coverPath = if (i == 0) "/no/such/cover.jpg" else null) }
        assertEquals(emptyMap(), loadYearCovers(books))
    }

    @Test
    fun rendersWithNoBooksAtAll() {
        val context = RuntimeEnvironment.getApplication()
        val data = snapshot(0, goal = 12)
        for (layout in LibraryShareLayout.entries) {
            val bitmap = renderYearInBooksCard(context, layout, data, copy, fonts)
            assertEquals(layout.format.width, bitmap.width)
            bitmap.recycle()
        }
    }

    @Test
    fun rendersALargeLibraryThatOverflowsEveryGridAndList() {
        val context = RuntimeEnvironment.getApplication()
        val data = snapshot(240, goal = 100)
        for (layout in LibraryShareLayout.entries) {
            val bitmap = renderYearInBooksCard(context, layout, data, copy, fonts)
            assertEquals(layout.format.width, bitmap.width)
            bitmap.recycle()
        }
    }

    @Test
    fun rendersWhenNoBookHasAKnownPageCount() {
        val context = RuntimeEnvironment.getApplication()
        val data = snapshot(19, pagesKnown = false)
        for (layout in LibraryShareLayout.entries) {
            val bitmap = renderYearInBooksCard(context, layout, data, copy, fonts)
            assertEquals(layout.format.width, bitmap.width)
            bitmap.recycle()
        }
    }

    @Test
    fun rendersWithNoGoalSet() {
        val context = RuntimeEnvironment.getApplication()
        val data = snapshot(19, goal = 0)
        for (layout in LibraryShareLayout.entries) {
            val bitmap = renderYearInBooksCard(context, layout, data, copy, fonts)
            assertEquals(layout.format.width, bitmap.width)
            bitmap.recycle()
        }
    }
}
