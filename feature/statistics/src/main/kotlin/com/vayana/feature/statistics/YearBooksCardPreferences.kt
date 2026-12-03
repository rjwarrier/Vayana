package com.vayana.feature.statistics

import com.vayana.core.database.model.Book
import com.vayana.core.database.model.BookFormat
import org.json.JSONObject
import java.util.Locale

internal enum class YearBooksLayout { LIST, COVERS, SUMMARY }
internal enum class YearBooksSort { NEWEST, OLDEST, TITLE, RATING }
internal enum class YearBooksFormat { ALL, EBOOKS, AUDIOBOOKS, PHYSICAL }

internal data class YearBooksCardPreferences(
    val layout: YearBooksLayout = YearBooksLayout.LIST,
    val sort: YearBooksSort = YearBooksSort.NEWEST,
    val format: YearBooksFormat = YearBooksFormat.ALL,
    val bookLimit: Int = 5,
    val showChart: Boolean = true,
    val showGoal: Boolean = true,
    val showSummary: Boolean = true,
    val showFormats: Boolean = true,
    val showCovers: Boolean = true,
    val showAuthors: Boolean = true,
    val showDates: Boolean = true,
    val showRatings: Boolean = false,
    val showReview: Boolean = true,
    val compact: Boolean = false,
    val chartHeight: Int = 64,
) {
    fun encode(): String = JSONObject().apply {
        put("layout", layout.name); put("sort", sort.name); put("format", format.name)
        put("bookLimit", bookLimit.coerceIn(1, 24))
        put("showChart", showChart); put("showGoal", showGoal); put("showSummary", showSummary)
        put("showFormats", showFormats); put("showCovers", showCovers); put("showAuthors", showAuthors)
        put("showDates", showDates); put("showRatings", showRatings); put("showReview", showReview)
        put("compact", compact); put("chartHeight", chartHeight.coerceIn(32, 160))
    }.toString()

    companion object {
        fun decode(raw: String): YearBooksCardPreferences = runCatching {
            val json = JSONObject(raw)
            YearBooksCardPreferences(
                layout = enumValues<YearBooksLayout>().firstOrNull { it.name == json.optString("layout") } ?: YearBooksLayout.LIST,
                sort = enumValues<YearBooksSort>().firstOrNull { it.name == json.optString("sort") } ?: YearBooksSort.NEWEST,
                format = enumValues<YearBooksFormat>().firstOrNull { it.name == json.optString("format") } ?: YearBooksFormat.ALL,
                bookLimit = json.optInt("bookLimit", 5).coerceIn(1, 24),
                showChart = json.optBoolean("showChart", true), showGoal = json.optBoolean("showGoal", true),
                showSummary = json.optBoolean("showSummary", true), showFormats = json.optBoolean("showFormats", true),
                showCovers = json.optBoolean("showCovers", true), showAuthors = json.optBoolean("showAuthors", true),
                showDates = json.optBoolean("showDates", true), showRatings = json.optBoolean("showRatings", false),
                showReview = json.optBoolean("showReview", true), compact = json.optBoolean("compact", false),
                chartHeight = json.optInt("chartHeight", 64).coerceIn(32, 160),
            )
        }.getOrDefault(YearBooksCardPreferences())
    }
}

internal fun YearBooksFormat.includes(book: Book): Boolean = when (this) {
    YearBooksFormat.ALL -> true
    YearBooksFormat.EBOOKS -> book.format != BookFormat.PHYSICAL && book.format != BookFormat.AUDIOBOOK
    YearBooksFormat.AUDIOBOOKS -> book.format == BookFormat.AUDIOBOOK
    YearBooksFormat.PHYSICAL -> book.format == BookFormat.PHYSICAL
}

/** Filtering and preview limits never alter the annual total or yearly-goal progress. */
internal fun yearCardBooks(books: List<Book>, preferences: YearBooksCardPreferences): List<Book> {
    val comparator = when (preferences.sort) {
        YearBooksSort.NEWEST -> compareByDescending<Book> { it.finishedReadingAt ?: 0 }
        YearBooksSort.OLDEST -> compareBy<Book> { it.finishedReadingAt ?: 0 }
        YearBooksSort.TITLE -> compareBy<Book> { it.title.lowercase(Locale.ROOT) }
        YearBooksSort.RATING -> compareByDescending<Book> { it.rating }.thenByDescending { it.finishedReadingAt ?: 0 }
    }.thenBy { it.id }
    return books.filter { preferences.format.includes(it) }.sortedWith(comparator)
}
