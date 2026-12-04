package com.vayana.feature.library

import com.vayana.core.database.model.Book
import java.time.Instant
import java.time.Year
import java.time.ZoneId
import java.util.Locale
import kotlin.math.roundToInt

/** One book finished in the shared year, with everything a layout might draw for it. */
internal data class YearBook(
    val id: Long,
    val title: String,
    val author: String?,
    val pageCount: Int?,
    val readingSeconds: Long,
    /** 1 = January .. 12 = December, in the device's zone. */
    val month: Int,
    /** 1-based position in finish order within the year; drives the cover colour and the list's numbering. */
    val order: Int,
    /** The book's own cover image file, when it has one. */
    val coverPath: String? = null,
) {
    val colorIndex: Int get() = (order - 1).mod(YearBookCoverColors.size)
}

/** A book plus the width/height a shelf or timeline layout packed it at. */
internal data class YearPackedBook(val book: YearBook, val width: Float, val height: Float, val titleHeight: Float, val titleSize: Float)

internal data class YearInBooksSnapshot(
    val year: Int,
    val books: List<YearBook>,
    /** From Settings; 0 means the reader has no goal set. */
    val goal: Int,
) {
    val bookCount: Int get() = books.size
    val totalPages: Int = books.sumOf { it.pageCount ?: 0 }
    val pagesKnown: Boolean = books.any { it.pageCount != null }
    val totalReadingSeconds: Long = books.sumOf { it.readingSeconds }
    val totalHours: Int get() = (totalReadingSeconds / 3600L).toInt()
    val averagePagesPerBook: Int? get() = if (pagesKnown && bookCount > 0) (totalPages.toFloat() / bookCount).roundToInt() else null
    val averageMinutesPerDay: Int get() = (totalReadingSeconds / 60L / Year.of(year).length()).toInt()
    val longestBook: YearBook? = books.filter { it.pageCount != null }.maxByOrNull { it.pageCount!! }
        ?: books.maxByOrNull { it.readingSeconds }
    /** Counted case-insensitively (so "Jane Austen" and "jane austen" are the same author) but displayed as first seen. */
    val mostReadAuthor: Pair<String, Int>? = run {
        data class AuthorCount(val displayName: String, val count: Int)
        val byKey = LinkedHashMap<String, AuthorCount>()
        for (book in books) {
            val name = book.author?.trim()?.takeIf(String::isNotEmpty) ?: continue
            val key = name.lowercase(Locale.ROOT)
            val current = byKey[key]
            byKey[key] = if (current != null) current.copy(count = current.count + 1) else AuthorCount(name, 1)
        }
        byKey.values.sortedWith(compareByDescending<AuthorCount> { it.count }.thenBy { it.displayName })
            .firstOrNull()?.let { it.displayName to it.count }
    }
    val monthly: List<List<YearBook>> = (1..12).map { month -> books.filter { it.month == month } }
    val goalRemaining: Int get() = if (goal > 0) (goal - bookCount).coerceAtLeast(0) else 0
    /** Ratio filled, for a ring or bar; denominator falls back to the book count itself when there's no goal. */
    val goalFraction: Float get() {
        val target = if (goal > 0) goal else bookCount.coerceAtLeast(1)
        return (bookCount.toFloat() / target).coerceIn(0f, 1f)
    }
    val goalDenominator: Int get() = if (goal > 0) goal else bookCount.coerceAtLeast(1)
}

/** Settings' default "finished at" position, for callers that don't have the reader's own setting to hand. */
internal const val DefaultFinishedFraction = com.vayana.core.database.model.DefaultFinishedFraction

/**
 * Books finished in [year] (the most recent year with a finished book, by default), newest setting still applied as
 * [goal]. A finish date alone isn't enough: a book also has to sit at its end now ([finishedFraction], the reader's
 * "finished at" setting). A finish date stays when a reader later goes back to an earlier page or starts again, and
 * those books shouldn't show up as read.
 */
internal fun yearInBooksSnapshot(
    books: List<Book>,
    goal: Int,
    zone: ZoneId = ZoneId.systemDefault(),
    year: Int? = null,
    finishedFraction: Float = DefaultFinishedFraction,
): YearInBooksSnapshot {
    val endReached = finishedFraction.coerceIn(0f, 1f)
    val finished = books.filter { it.finishedReadingAt != null && it.readingPercent >= endReached }
    val resolvedYear = year ?: finished.maxOfOrNull { Instant.ofEpochMilli(it.finishedReadingAt!!).atZone(zone).year }
        ?: java.time.LocalDate.now(zone).year
    val yearBooks = finished
        .filter { Instant.ofEpochMilli(it.finishedReadingAt!!).atZone(zone).year == resolvedYear }
        .sortedBy { it.finishedReadingAt }
        .mapIndexed { index, book ->
            val zoned = Instant.ofEpochMilli(book.finishedReadingAt!!).atZone(zone)
            YearBook(
                id = book.id,
                title = book.title,
                author = book.author,
                pageCount = book.pageCount?.takeIf { it > 0 },
                readingSeconds = book.totalReadingSeconds,
                month = zoned.monthValue,
                order = index + 1,
                coverPath = book.coverPath?.takeIf(String::isNotBlank),
            )
        }
    return YearInBooksSnapshot(resolvedYear, yearBooks, goal)
}

/** A deterministic, even-stride sample of at most [max] items; the boolean says whether every item made it in. */
internal fun <T> sampleEvenly(items: List<T>, max: Int): Pair<List<T>, Boolean> {
    if (max <= 0) return emptyList<T>() to items.isEmpty()
    if (items.size <= max) return items to true
    val result = ArrayList<T>(max)
    for (i in 0 until max) result += items[i * items.size / max]
    return result to false
}

internal enum class LibraryShareFormat(val width: Int, val height: Int) {
    STORY(1080, 1920),
    SQUARE(1080, 1080),
}

internal enum class LibraryShareLayout(val format: LibraryShareFormat) {
    WALL(LibraryShareFormat.STORY),
    STATS(LibraryShareFormat.STORY),
    SHELF(LibraryShareFormat.STORY),
    MOSAIC(LibraryShareFormat.SQUARE),
    LIST(LibraryShareFormat.SQUARE),
    TIMELINE(LibraryShareFormat.SQUARE),
}

/** One fixed look; unlike the per-book share card, each layout below has a single intentional palette. */
internal data class YearSharePalette(
    val background: Int,
    val ink: Int,
    val muted: Int,
    val accent: Int,
    val line: Int,
    val cardBackground: Int,
)

internal val YearWallPalette = YearSharePalette(0xFF131C27.toInt(), 0xFFE8E0D0.toInt(), 0xFF8A9BB0.toInt(),
    0xFF00D4C8.toInt(), 0xFF2E4058.toInt(), 0xFF1A2430.toInt())
internal val YearStatsPalette = YearSharePalette(0xFF00332E.toInt(), 0xFFE9FBF7.toInt(), 0xFF8FC1B8.toInt(),
    0xFF9EF2E5.toInt(), 0xFF1F5A52.toInt(), 0xFF0B463F.toInt())
internal val YearShelfPalette = YearSharePalette(0xFFF5F0E8.toInt(), 0xFF1A1A1A.toInt(), 0xFF5B6470.toInt(),
    0xFF006A60.toInt(), 0xFFC8BCAA.toInt(), 0xFFEDE7DA.toInt())

internal val LibraryShareLayout.palette: YearSharePalette get() = when (this) {
    LibraryShareLayout.WALL, LibraryShareLayout.MOSAIC, LibraryShareLayout.TIMELINE -> YearWallPalette
    LibraryShareLayout.STATS -> YearStatsPalette
    LibraryShareLayout.SHELF, LibraryShareLayout.LIST -> YearShelfPalette
}

/** The flat colour "cover" every book gets in place of real cover art, cycling in finish order. */
internal val YearBookCoverColors: List<Pair<Int, Int>> = listOf(
    0xFF3D5C33.toInt() to 0xFFF5F0E8.toInt(),
    0xFFC9A84C.toInt() to 0xFF1A1A1A.toInt(),
    0xFF1E2A38.toInt() to 0xFFE8E0D0.toInt(),
    0xFFB5553C.toInt() to 0xFFFDFCFA.toInt(),
    0xFF006A60.toInt() to 0xFFE9FBF7.toInt(),
    0xFFEDE9E0.toInt() to 0xFF2A3F23.toInt(),
    0xFF456179.toInt() to 0xFFF5F0E8.toInt(),
    0xFF7A3B4F.toInt() to 0xFFF7E8EA.toInt(),
    0xFFE0D8CB.toInt() to 0xFF1A1A1A.toInt(),
    0xFF2E4058.toInt() to 0xFFE2C97E.toInt(),
)

/** A wall grid sized to its books: [columns] across, [rows] down, every cell [cellWidth] × [cellHeight]. */
internal data class YearWallGrid(val columns: Int, val rows: Int, val cellWidth: Float, val cellHeight: Float)

/**
 * The largest 2:3 cover cells that fit [count] books into [width] × [height] with [gap] between them, so the
 * wall never needs empty filler tiles: the last row just holds fewer books (the layout centres it).
 */
internal fun yearWallGrid(
    count: Int,
    width: Float,
    height: Float,
    gap: Float,
    maxColumns: Int = 5,
    aspect: Float = 1.5f,
    maxCellWidth: Float = 440f,
): YearWallGrid {
    if (count <= 0) return YearWallGrid(0, 0, 0f, 0f)
    var best = YearWallGrid(1, count, 0f, 0f)
    for (columns in 1..minOf(maxColumns, count)) {
        val rows = (count + columns - 1) / columns
        val cellWidth = minOf((width - gap * (columns - 1)) / columns, (height - gap * (rows - 1)) / rows / aspect, maxCellWidth)
        if (cellWidth > best.cellWidth) best = YearWallGrid(columns, rows, cellWidth, cellWidth * aspect)
    }
    return best
}

/**
 * How many books go in each full-bleed mosaic row so [count] books exactly fill the square: rows differ by at most
 * one book, and the row count keeps tiles closest to a 4:5 cover shape.
 */
internal fun yearMosaicRows(count: Int, maxRows: Int = 4, targetAspect: Float = 0.8f): List<Int> {
    if (count <= 0) return emptyList()
    var bestRows = listOf(count)
    var bestScore = Float.MAX_VALUE
    for (rows in 1..minOf(maxRows, count)) {
        val base = count / rows
        val extra = count % rows
        // Longer rows go to the middle, behind the title band, so the top and bottom rows keep the bigger tiles.
        val order = (0 until rows).sortedBy { kotlin.math.abs(it - (rows - 1) / 2f) }
        val sizes = IntArray(rows) { base }
        order.take(extra).forEach { sizes[it]++ }
        val score = sizes.maxOf { perRow -> kotlin.math.abs(kotlin.math.ln((rows.toFloat() / perRow) / targetAspect)) }
        if (score < bestScore) { bestScore = score; bestRows = sizes.toList() }
    }
    return bestRows
}

/** Packs books spine-by-spine across up to [maxRows] shelves, proportioning width and height by page count. */
internal fun yearShelfRows(books: List<YearBook>, maxRows: Int = 3, shelfWidth: Float = 896f, maxBooks: Int = 60): Pair<List<List<YearPackedBook>>, Boolean> {
    val (sample, complete) = sampleEvenly(books, maxBooks)
    val rows = Array(maxRows) { mutableListOf<YearPackedBook>() }
    var row = 0
    var used = 0f
    for (book in sample) {
        val pages = book.pageCount ?: (120 + (book.order * 53) % 700)
        val width = 30f + pages / 880f * 44f
        if (used + width + 6f > shelfWidth && row < maxRows - 1) {
            row++
            used = 0f
        }
        val height = 240f + (pages * 7) % 90
        val titleSize = if (width > 52f) 22f else 18f
        rows[row] += YearPackedBook(book, width, height, height - 60f, titleSize)
        used += width + 6f
    }
    return rows.map { it.toList() } to complete
}

/** Up to [perMonth] books shown for that month, plus how many more were left out. */
internal fun yearMonthSlots(books: List<YearBook>, perMonth: Int = 4): Pair<List<YearBook>, Int> {
    if (books.size <= perMonth) return books to 0
    return books.take(perMonth - 1) to (books.size - (perMonth - 1))
}
