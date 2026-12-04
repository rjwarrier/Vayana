package com.vayana.core.database.model

import java.time.DayOfWeek
import java.time.Instant
import java.time.ZoneId

/**
 * Formats accepted at import time (docs/PRODUCT_SPEC.md §3). Only EPUB is parsed natively so far.
 * [PHYSICAL], [AUDIOBOOK] and [OTHER_EBOOK] (an ebook read in another app or device) are file-less entries for books
 * read outside the app: they track dates,
 * rating and notes (and count towards the yearly goal) but never open the reader. See [isOffline].
 */
enum class BookFormat {
    EPUB, TXT, MOBI, AZW3, FB2, PDF, PHYSICAL, AUDIOBOOK, OTHER_EBOOK;

    /** Read outside the app: there is no file to open, upload or download. */
    val isOffline: Boolean get() = this == PHYSICAL || this == AUDIOBOOK || this == OTHER_EBOOK

    /** An offline book the reader tracks by page; an audiobook has none. */
    val tracksPages: Boolean get() = this == PHYSICAL || this == OTHER_EBOOK

    companion object {
        val Offline: List<BookFormat> = entries.filter { it.isOffline }
    }
}

/**
 * A page entry for a book read outside the app: [total] pages (only above zero counts) and the [current] page, which
 * only counts once there is a total and is kept within it. [percent] is how far through that puts the reader.
 */
data class OfflinePages(val total: Int?, val current: Int?) {
    val percent: Float? get() = total?.let { pages -> current?.let { it.toFloat() / pages } }

    companion object {
        fun of(pageCount: Int?, currentPage: Int?): OfflinePages {
            val total = pageCount?.takeIf { it > 0 }
            return OfflinePages(total = total, current = total?.let { pages -> currentPage?.coerceIn(0, pages) })
        }
    }
}

enum class BookFileAvailability {
    LOCAL,
    CLOUD_ONLY,
    MISSING,
    UPLOAD_PENDING,
}

/** Whether a physical book belongs to the reader or must be returned. */
enum class PhysicalBookOwnership {
    OWNED,
    BORROWED,
}

/** Moves a Sunday loan return date to the preceding Saturday and rejects non-positive instants. */
fun normalizeBorrowReturnAt(returnAt: Long?, zone: ZoneId = ZoneId.systemDefault()): Long? {
    val instant = returnAt?.takeIf { it > 0L } ?: return null
    val dateTime = Instant.ofEpochMilli(instant).atZone(zone)
    return if (dateTime.dayOfWeek == DayOfWeek.SUNDAY) {
        dateTime.minusDays(1).toInstant().toEpochMilli()
    } else {
        instant
    }
}

/**
 * Domain-facing book model — the public surface of `:core:database`. Callers never see
 * [com.vayana.core.database.entity.BookEntity] directly, keeping Room out of feature/UI code (§0.5).
 */
data class Book(
    val id: Long,
    val syncId: String,
    val title: String,
    val author: String?,
    val series: String?,
    val seriesNumber: String?,
    val description: String?,
    val tagsCsv: String? = null,
    val coverPath: String?,
    val filePath: String,
    val fileAvailability: BookFileAvailability,
    val format: BookFormat,
    val fileHash: String,
    val fileAssetId: String? = null,
    val fileAssetSha256: String? = null,
    val fileAssetSizeBytes: Long? = null,
    val fileAssetUploadedAt: Long? = null,
    val coverAssetId: String? = null,
    val coverAssetSha256: String? = null,
    val coverAssetSizeBytes: Long? = null,
    val coverAssetUploadedAt: Long? = null,
    val readingPercent: Float,
    val rating: Float,
    val createdAt: Long,
    val updatedAt: Long,
    val lastReadAt: Long?,
    val lastLocator: String?,
    val startedReadingAt: Long? = null,
    val finishedReadingAt: Long? = null,
    val totalReadingSeconds: Long = 0L,
    val customFontSizePercent: Int? = null,
    val customLineHeight: Float? = null,
    val customFontFamily: String? = null,
    val customSideMarginPercent: Int? = null,
    val readNextAddedAt: Long? = null,
    val readNextUpdatedAt: Long? = null,
    val goodreadsUrl: String? = null,
    val goodreadsRating: Float? = null,
    val goodreadsRatingsCount: Int? = null,
    val originalPublicationYear: Int? = null,
    /** Switchable covers; [coverPath] is the one in use and may equal either. */
    val customCoverPath: String? = null,
    val goodreadsCoverPath: String? = null,
    /**
     * Total pages of a book read outside the app, as the reader entered it (the `pageEstimate` column); always null for
     * a format without pages ([BookFormat.tracksPages]). Its current page is [readingPercent] of this, so progress
     * needs no reader position.
     */
    val pageCount: Int? = null,
    /** Set only for physical books. Older records are treated as owned when presented to the reader. */
    val physicalOwnership: PhysicalBookOwnership? = null,
    /** Optional date by which a borrowed physical book should be returned. */
    val borrowReturnAt: Long? = null,
    /** Stable Project Gutenberg identity, when imported from its catalogue. */
    val gutenbergId: Long? = null,
    /** Identity, owner and extra fields of a book mirrored from another app; all null for Vayana's own books. */
    val syncUuid: String? = null,
    val source: String? = null,
    val sourceMetadata: String? = null,
    val readNextPinned: Boolean = false,
    val readingDisposition: String = "ACTIVE",
    val dispositionReason: String? = null,
    val dispositionUpdatedAt: Long? = null,
) {
    /** Mirrored from Home Library: its catalog fields are read-only here. */
    val isHomeLibrary: Boolean get() = source == BookSource.HOME_LIBRARY
}

/**
 * In-app reading time before an EPUB or PDF counts as started. Opening a book, or leafing through its contents,
 * saves a position (so it reopens there) but doesn't make it a book being read.
 */
const val StartedReadingSeconds = 300L

/** Both automatic Active and explicitly selected Reading participate in current-reading features. */
fun Book.isActiveForReading(): Boolean = readingDisposition == "ACTIVE" || readingDisposition == "READING"

/**
 * Whether the reader has begun this book. An explicit Reading choice counts immediately; otherwise an ebook
 * needs [StartedReadingSeconds] of reading here or on a synced device, or a finish date; a book read outside the app counts from any page, date or session recorded for it.
 */
fun Book.hasStartedReading(): Boolean = readingDisposition == "READING" || finishedReadingAt != null || if (format.isOffline) {
    startedReadingAt != null || readingPercent > 0f || lastReadAt != null || totalReadingSeconds > 0L
} else {
    totalReadingSeconds >= StartedReadingSeconds
}

/** Finished by date, or by reaching the end of a book actually read (not one jumped to its last chapter). */
fun Book.isFinished(): Boolean = finishedReadingAt != null || (readingPercent >= 1f && hasStartedReading())

/** The end-of-book fraction used where the reader's own setting isn't at hand. */
const val DefaultFinishedFraction = 0.98f

/** Reading after finishing that still counts as the same read: a look back at a passage just after the last page. */
const val RereadGraceMillis = 60L * 60 * 1000

/**
 * A finished book opened again and read since, now short of the end: being read again. The finish date stays (the
 * book was finished, and counts in that year), but the library lists it with the books being read, not the finished.
 */
fun Book.isBeingReread(finishedThreshold: Float = DefaultFinishedFraction): Boolean {
    val finishedAt = finishedReadingAt ?: return false
    val readAt = lastReadAt ?: return false
    return readAt > finishedAt + RereadGraceMillis && readingPercent < finishedThreshold
}

/** Finished, and not being read again: what the library's Finished filter and badges show. */
fun Book.isFinishedNow(finishedThreshold: Float = DefaultFinishedFraction): Boolean = isFinished() && !isBeingReread(finishedThreshold)

fun orderedReadNext(books: List<Book>): List<Book> = books.filter { it.readNextAddedAt != null }
    .sortedWith(compareByDescending<Book> { it.readNextPinned }.thenBy { it.readNextAddedAt }.thenBy { it.id })

/** Progress worth showing beside the cover: none until the book [hasStartedReading]. */
val Book.shownReadingPercent: Float get() = if (hasStartedReading()) readingPercent.coerceIn(0f, 1f) else 0f

/** Owners of mirrored books (`books.source`). */
object BookSource {
    const val HOME_LIBRARY = "home_library"

    /** A mirrored book's sync id: derived from Home Library's uuid, so every device mirrors the same book as one. */
    fun homeLibrarySyncId(syncUuid: String): String = "homelibrary-$syncUuid"
}

/** Shared desk/catalog membership. File availability does not change reading status. */
fun Book.isCurrentlyReading(finishedThreshold: Float): Boolean =
    isActiveForReading() && hasStartedReading() && !isFinishedNow(finishedThreshold) &&
        (readingDisposition == "READING" || readingPercent < finishedThreshold)

/** Explicit reading choices must not be relabeled by an automatic percentage threshold. */
fun Book.usesAutomaticCompletionThreshold(): Boolean = readingDisposition !in setOf("READING", "NOT_READING")
