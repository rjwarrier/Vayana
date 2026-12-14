package com.vayana.app.wear

import com.vayana.core.database.model.Book
import com.vayana.core.database.model.BookFormat
import com.vayana.core.database.model.isActiveForReading
import com.vayana.core.wear.WearBook
import kotlin.math.roundToInt

/** The physical books in progress that the watch lists, most recent first (the play build's watch sync sends them). */
internal fun watchBooks(books: List<Book>): List<WearBook> = books.filter { it.format == BookFormat.PHYSICAL &&
    it.finishedReadingAt == null && it.readingPercent < 1f && it.isActiveForReading() &&
    (it.startedReadingAt != null || it.readingPercent > 0f || it.lastReadAt != null || it.totalReadingSeconds > 0) }
    .sortedByDescending { it.lastReadAt ?: it.createdAt }.take(50)
    .map {
        val total = it.pageCount?.takeIf { count -> count > 0 }
        WearBook(it.syncId, it.title.take(200),
            total?.let { count -> (it.readingPercent * count).roundToInt().coerceIn(0, count) } ?: 0,
            total, it.updatedAt)
    }
