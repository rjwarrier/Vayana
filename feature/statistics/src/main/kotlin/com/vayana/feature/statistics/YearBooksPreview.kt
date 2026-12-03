package com.vayana.feature.statistics

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalLocale
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.vayana.core.database.model.Book
import com.vayana.core.database.model.BookFormat
import com.vayana.core.designsystem.theme.asAppDate
import com.vayana.core.designsystem.tokens.Spacing
import com.vayana.core.resources.R

@Composable
internal fun YearBooksSummary(books: List<Book>) {
    val authors = books.mapNotNull { it.author?.trim()?.takeIf(String::isNotEmpty)?.lowercase(java.util.Locale.ROOT) }.distinct().size
    val pages = books.filter { it.format != BookFormat.AUDIOBOOK }.sumOf { it.pageCount?.coerceAtLeast(0)?.toLong() ?: 0L }
    val ratings = books.map { it.rating }.filter { it > 0 && it.isFinite() }
    val locale = LocalLocale.current.platformLocale
    FlowRow(horizontalArrangement = Arrangement.spacedBy(Spacing.lg), verticalArrangement = Arrangement.spacedBy(Spacing.sm)) {
        YearSummaryValue(authors.toString(), stringResource(R.string.statistics_year_card_authors))
        YearSummaryValue(pages.toString(), stringResource(R.string.statistics_year_card_pages))
        if (ratings.isNotEmpty()) YearSummaryValue(String.format(locale, "%.1f / 5", ratings.average()),
            stringResource(R.string.statistics_year_card_average_rating))
    }
}

@Composable
private fun YearSummaryValue(value: String, label: String) {
    Column {
        Text(value, style = MaterialTheme.typography.titleMedium, color = MaterialTheme.colorScheme.primary)
        Text(label, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

@Composable
internal fun YearBooksFormatBreakdown(books: List<Book>) {
    FlowRow(horizontalArrangement = Arrangement.spacedBy(Spacing.md), verticalArrangement = Arrangement.spacedBy(Spacing.xs)) {
        YearBooksFormat.entries.filter { it != YearBooksFormat.ALL }.forEach { format ->
            val count = books.count(format::includes)
            Text(stringResource(R.string.statistics_year_card_format_count, stringResource(format.labelRes()), count),
                style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}

@Composable
internal fun YearBooksPreview(books: List<Book>, preferences: YearBooksCardPreferences, onOpenBook: (Long) -> Unit) {
    val sorted = remember(books, preferences) { yearCardBooks(books, preferences) }
    var showAll by rememberSaveable { mutableStateOf(false) }
    Text(stringResource(preferences.format.labelRes()), style = MaterialTheme.typography.titleSmall)
    if (sorted.isEmpty()) Text(stringResource(R.string.statistics_year_card_empty),
        style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
    if (preferences.layout == YearBooksLayout.COVERS) {
        LazyRow(horizontalArrangement = Arrangement.spacedBy(Spacing.md)) {
            items(sorted.take(preferences.bookLimit), key = { it.id }) { book ->
                Column(Modifier.width(100.dp).clickable { onOpenBook(book.id) }.padding(Spacing.xs),
                    verticalArrangement = Arrangement.spacedBy(Spacing.xs)) {
                    if (preferences.showCovers) BookCoverThumb(book)
                    YearBookDetails(book, preferences)
                }
            }
        }
    } else sorted.take(preferences.bookLimit).forEach { book -> YearBookRow(book, preferences, onOpenBook) }
    if (sorted.size > preferences.bookLimit) TextButton(onClick = { showAll = true }) {
        Text(stringResource(R.string.statistics_year_card_view_all, sorted.size))
    }
    if (showAll) AlertDialog(onDismissRequest = { showAll = false },
        title = { Text(stringResource(R.string.statistics_year_card_title)) },
        text = {
            LazyColumn(Modifier.heightIn(max = 480.dp), verticalArrangement = Arrangement.spacedBy(Spacing.sm)) {
                items(sorted, key = { it.id }) { book ->
                    YearBookRow(book, preferences) { showAll = false; onOpenBook(it) }
                }
            }
        },
        confirmButton = { TextButton(onClick = { showAll = false }) { Text(stringResource(android.R.string.ok)) } })
}

@Composable
private fun YearBookRow(book: Book, preferences: YearBooksCardPreferences, onOpenBook: (Long) -> Unit) {
    Row(Modifier.fillMaxWidth().clickable { onOpenBook(book.id) }.padding(vertical = if (preferences.compact) Spacing.xs else Spacing.sm),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Spacing.md)) {
        if (preferences.showCovers) BookCoverThumb(book)
        Column(Modifier.weight(1f)) { YearBookDetails(book, preferences) }
    }
}

@Composable
private fun YearBookDetails(book: Book, preferences: YearBooksCardPreferences) {
    Text(book.title, style = MaterialTheme.typography.titleSmall, maxLines = 2, overflow = TextOverflow.Ellipsis)
    if (preferences.showAuthors) book.author?.let {
        Text(it, style = MaterialTheme.typography.bodySmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
    if (preferences.showDates) book.finishedReadingAt?.let {
        Text(it.asAppDate(), style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
    if (preferences.showRatings && book.rating > 0) Text(
        stringResource(R.string.statistics_year_card_rating, book.rating), style = MaterialTheme.typography.labelSmall)
}

internal fun YearBooksFormat.labelRes(): Int = when (this) {
    YearBooksFormat.ALL -> R.string.statistics_year_card_all_formats
    YearBooksFormat.EBOOKS -> R.string.statistics_year_card_ebooks
    YearBooksFormat.AUDIOBOOKS -> R.string.statistics_year_card_audio
    YearBooksFormat.PHYSICAL -> R.string.statistics_year_card_physical
}
