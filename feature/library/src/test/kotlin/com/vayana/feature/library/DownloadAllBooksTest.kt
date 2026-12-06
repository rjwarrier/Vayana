package com.vayana.feature.library

import com.vayana.core.database.model.Book
import com.vayana.core.database.model.BookFileAvailability
import com.vayana.core.database.model.BookFormat
import androidx.work.WorkInfo
import java.util.UUID
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class DownloadAllBooksTest {
    private fun book(id: Long, format: BookFormat, availability: BookFileAvailability, size: Long? = 1_000L) = Book(
        id = id, syncId = "book-$id", title = "Book $id", author = null, series = null, seriesNumber = null,
        description = null, coverPath = null, filePath = if (availability == BookFileAvailability.LOCAL) "books/$id.epub" else "",
        fileAvailability = availability, format = format, fileHash = "hash-$id", fileAssetSizeBytes = size,
        readingPercent = 0f, rating = 0f, createdAt = 0L, updatedAt = 0L, lastReadAt = null, lastLocator = null,
    )

    private val library = listOf(
        book(1, BookFormat.EPUB, BookFileAvailability.CLOUD_ONLY, 3_000),
        book(2, BookFormat.PDF, BookFileAvailability.CLOUD_ONLY, 5_000),
        book(3, BookFormat.EPUB, BookFileAvailability.LOCAL, 7_000),
        book(4, BookFormat.PHYSICAL, BookFileAvailability.CLOUD_ONLY, null),
        book(5, BookFormat.AUDIOBOOK, BookFileAvailability.CLOUD_ONLY, null),
        book(6, BookFormat.EPUB, BookFileAvailability.UPLOAD_PENDING, 9_000),
    )

    @Test fun `download all picks only ebooks that are just in cloud sync`() {
        assertEquals(setOf(1L, 2L), library.cloudOnlyReadableIds())
    }

    @Test fun `cloud-only ebooks can be opened, books read elsewhere cannot`() {
        assertTrue(library[0].canOpenForReading())
        assertTrue(library[2].canOpenForReading())
        assertFalse(library[3].canOpenForReading())
        assertFalse(library[5].canOpenForReading())
    }

    @Test fun `download size counts only what still has to come down`() {
        assertEquals(8_000L, offlineDownloadBytes(library))
        assertEquals(0L, offlineDownloadBytes(listOf(library[2])))
    }

    @Test fun `a download needs its size plus a margin free`() {
        val margin = 200L * 1024 * 1024
        assertTrue(offlineDownloadFits(0L, 0L))
        assertTrue(offlineDownloadFits(8_000L, 8_000L + margin))
        assertFalse(offlineDownloadFits(8_000L, 8_000L + margin - 1))
    }

    @Test fun `progress groups the run into downloading, failed, waiting and downloaded`() {
        val books = listOf(
            book(1, BookFormat.EPUB, BookFileAvailability.CLOUD_ONLY),
            book(2, BookFormat.EPUB, BookFileAvailability.CLOUD_ONLY),
            book(3, BookFormat.EPUB, BookFileAvailability.CLOUD_ONLY),
            book(4, BookFormat.EPUB, BookFileAvailability.LOCAL),
        )
        fun row(book: Book, state: PreparationState) =
            PreparationRow(book, WorkInfo(UUID.randomUUID(), WorkInfo.State.RUNNING, emptySet()), state)
        val progress = downloadAllProgress(books, listOf(
            row(books[0], PreparationState.DOWNLOADING),
            row(books[1], PreparationState.FAILED),
            row(books[2], PreparationState.WAITING),
            // Already downloaded: its job no longer counts as active.
            row(books[3], PreparationState.DOWNLOADING),
        ))
        assertTrue(progress.started)
        assertEquals(listOf(1L), progress.active.map { it.id })
        assertEquals(listOf(2L), progress.failed.map { it.id })
        assertEquals(1, progress.waiting)
        assertEquals(1, progress.downloaded)
        assertEquals(.25f, progress.fraction)
        assertFalse(progress.complete)
    }

    @Test fun `a run with no jobs yet has not started`() {
        assertFalse(downloadAllProgress(library.take(2), emptyList()).started)
    }

    @Test fun `download all queues Read Next, then recently read, then by title`() {
        val books = listOf(
            book(1, BookFormat.EPUB, BookFileAvailability.CLOUD_ONLY).copy(title = "Zebra"),
            book(2, BookFormat.EPUB, BookFileAvailability.CLOUD_ONLY).copy(title = "Apple"),
            book(3, BookFormat.EPUB, BookFileAvailability.CLOUD_ONLY).copy(lastReadAt = 50L),
            book(4, BookFormat.EPUB, BookFileAvailability.CLOUD_ONLY).copy(lastReadAt = 90L),
            book(5, BookFormat.EPUB, BookFileAvailability.CLOUD_ONLY).copy(readNextAddedAt = 7L),
        )
        assertEquals(listOf(5L, 4L, 3L, 2L, 1L), downloadAllOrder(books).map { it.id })
    }
}
