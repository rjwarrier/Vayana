package com.vayana.core.database.dao

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import androidx.room.Update
import com.vayana.core.database.entity.BookEntity
import com.vayana.core.database.model.StartedReadingSeconds
import kotlinx.coroutines.flow.Flow

/** What an exported notebook shows about its book. */
data class BookNotebookFields(val id: Long, val syncId: String, val title: String, val author: String?, val tagsCsv: String?)

/** SQL twin of `Book.hasStartedReading` for a book read in the app. */
private const val StartedEbook = "(readingDisposition = 'READING' OR finishedReadingAt IS NOT NULL OR totalReadingSeconds >= $StartedReadingSeconds)"

@Dao
interface BookDao {
    @Query("UPDATE books SET tagsCsv = :tags, updatedAt = :now WHERE id = :id AND isDeleted = 0 AND source IS NOT 'home_library'")
    suspend fun updateTags(id: Long, tags: String?, now: Long)

    @Query("SELECT * FROM books WHERE isDeleted = 0 ORDER BY createdAt DESC")
    fun observeAll(): Flow<List<BookEntity>>

    // App-lifetime observers re-run on every books write (reading progress lands every few seconds while reading),
    // so they watch only the rows and columns they use instead of the whole library.
    @Query("SELECT * FROM books WHERE isDeleted = 0 AND format = 'PHYSICAL' ORDER BY createdAt DESC")
    fun observePhysical(): Flow<List<BookEntity>>

    @Query("SELECT id, syncId, title, author, tagsCsv FROM books WHERE isDeleted = 0 ORDER BY createdAt DESC")
    fun observeNotebookFields(): Flow<List<BookNotebookFields>>

    /** Every cover file a book points to, deleted books (still restorable) and alternates included. */
    @Query(
        "SELECT coverPath FROM books WHERE coverPath IS NOT NULL " +
            "UNION SELECT customCoverPath FROM books WHERE customCoverPath IS NOT NULL " +
            "UNION SELECT goodreadsCoverPath FROM books WHERE goodreadsCoverPath IS NOT NULL",
    )
    suspend fun referencedCoverPaths(): List<String>

    @Query("SELECT DISTINCT fileHash FROM books WHERE fileHash IS NOT NULL")
    suspend fun referencedFileHashes(): List<String>

    @Query("SELECT * FROM books WHERE isDeleted = 1 ORDER BY updatedAt DESC")
    fun observeDeleted(): Flow<List<BookEntity>>

    /** Books moved to Recently deleted before [cutoff] and not restored since. */
    @Query("SELECT id FROM books WHERE isDeleted = 1 AND COALESCE(deletionUpdatedAt, updatedAt) < :cutoff")
    suspend fun deletedIdsBefore(cutoff: Long): List<Long>

    @Query("SELECT * FROM books WHERE id = :id")
    suspend fun getById(id: Long): BookEntity?

    @Query("SELECT * FROM books WHERE fileHash = :fileHash AND isDeleted = 0 LIMIT 1")
    suspend fun findByHash(fileHash: String): BookEntity?

    @Query("SELECT * FROM books WHERE gutenbergId = :gutenbergId AND isDeleted = 0 LIMIT 1")
    suspend fun findByGutenbergId(gutenbergId: Long): BookEntity?

    @Query("SELECT * FROM books WHERE syncId = :syncId AND isDeleted = 0 LIMIT 1")
    suspend fun findBySyncId(syncId: String): BookEntity?

    @Query("SELECT * FROM books WHERE syncId = :syncId LIMIT 1")
    suspend fun findAnyBySyncId(syncId: String): BookEntity?

    /**
     * The newest live copy of Kelvi book [key] under any Kelvi installation: a reinstalled Kelvi gets a new source
     * id, and its books must keep updating the books already in the library instead of adding copies.
     */
    @Query(
        "SELECT * FROM books WHERE source = 'kelvi' AND isDeleted = 0 AND syncId LIKE 'kelvi-%-' || :key " +
            "ORDER BY sourceUpdatedAt DESC, id LIMIT 1",
    )
    suspend fun findKelviCopy(key: String): BookEntity?

    @Query("SELECT * FROM books WHERE source = 'kelvi' AND isDeleted = 0 AND syncId LIKE 'kelvi-%-' || :key")
    suspend fun findKelviCopies(key: String): List<BookEntity>

    @Query("SELECT * FROM books WHERE source = 'kelvi' AND isDeleted = 0")
    suspend fun findLiveKelviBooks(): List<BookEntity>

    @Query("SELECT * FROM books WHERE coverPath LIKE :directory || '%'")
    suspend fun findWithCoverIn(directory: String): List<BookEntity>

    @Insert(onConflict = OnConflictStrategy.ABORT)
    suspend fun insert(book: BookEntity): Long

    @Update
    suspend fun update(book: BookEntity)

    @Query("UPDATE books SET isDeleted = 1, deletionUpdatedAt = :updatedAt, updatedAt = :updatedAt WHERE id = :id")
    suspend fun softDelete(id: Long, updatedAt: Long)

    /** A delete synced from another device; skipped when the book was deleted or restored here after [deletedAt]. */
    @Query(
        "UPDATE books SET isDeleted = 1, deletionUpdatedAt = :deletedAt " +
            "WHERE syncId = :syncId AND isDeleted = 0 AND COALESCE(deletionUpdatedAt, 0) < :deletedAt",
    )
    suspend fun applySyncedDeletion(syncId: String, deletedAt: Long): Int

    @Query("UPDATE books SET isDeleted = 0, deletionUpdatedAt = :updatedAt, updatedAt = :updatedAt WHERE id = :id")
    suspend fun restore(id: Long, updatedAt: Long)

    /** Every live book that was once deleted, with when it came back. */
    @Query("SELECT syncId, deletionUpdatedAt AS restoredAt FROM books WHERE isDeleted = 0 AND deletionUpdatedAt IS NOT NULL")
    suspend fun restoredBooks(): List<RestoredBookRow>

    /** A restore synced from another device, which restored the book at [deletionUpdatedAt]. */
    @Query("UPDATE books SET isDeleted = 0, deletionUpdatedAt = :deletionUpdatedAt WHERE id = :id")
    suspend fun restoreFromSync(id: Long, deletionUpdatedAt: Long)

    /** Deletes a book row in any state; annotations, reading sessions and shelf links cascade. */
    @Query("DELETE FROM books WHERE id = :id")
    suspend fun deleteById(id: Long)

    @Query("UPDATE books SET title = :title, author = :author, series = :series, seriesNumber = :seriesNumber, description = :description, tagsCsv = :tagsCsv, updatedAt = :updatedAt WHERE id = :id")
    suspend fun updateMetadata(id: Long, title: String, author: String?, series: String?, seriesNumber: String?, description: String?, tagsCsv: String?, updatedAt: Long)

    @Query("UPDATE books SET rating = :rating, ratingUpdatedAt = :updatedAt, updatedAt = :updatedAt WHERE id = :id")
    suspend fun updateRating(id: Long, rating: Float, updatedAt: Long)

    /** A rating from another device's progress slice (a Kindle), applied only when newer than this one. */
    @Query(
        "UPDATE books SET rating = :rating, ratingUpdatedAt = :ratingUpdatedAt, updatedAt = MAX(updatedAt, :ratingUpdatedAt) " +
            "WHERE id = :id AND COALESCE(ratingUpdatedAt, 0) < :ratingUpdatedAt",
    )
    suspend fun applySyncedRating(id: Long, rating: Float, ratingUpdatedAt: Long): Int

    @Query("UPDATE books SET startedReadingAt = :startedAt, finishedReadingAt = :finishedAt, updatedAt = :updatedAt WHERE id = :id")
    suspend fun updateReadingDates(id: Long, startedAt: Long?, finishedAt: Long?, updatedAt: Long)

    @Query(
        "UPDATE books SET physicalOwnership = :ownership, borrowReturnAt = :borrowReturnAt, " +
            "updatedAt = :updatedAt WHERE id = :id AND format = 'PHYSICAL' " +
            // Only a real change: an unchanged loan must not bump the version (and wake every books observer).
            "AND (physicalOwnership IS NOT :ownership OR borrowReturnAt IS NOT :borrowReturnAt)",
    )
    suspend fun updatePhysicalBookLoan(id: Long, ownership: String, borrowReturnAt: Long?, updatedAt: Long): Int

    @Query(
        """
        UPDATE books
        SET coverPath = :coverPath,
            coverAssetId = NULL,
            coverAssetSha256 = NULL,
            coverAssetSizeBytes = NULL,
            coverAssetUploadedAt = NULL,
            updatedAt = :updatedAt
        WHERE id = :id
        """,
    )
    suspend fun updateCover(id: Long, coverPath: String?, updatedAt: Long)

    @Query(
        "UPDATE books SET goodreadsUrl = :goodreadsUrl, goodreadsRating = :rating, goodreadsRatingsCount = :ratingsCount, " +
            "originalPublicationYear = :originalPublicationYear WHERE id = :id",
    )
    suspend fun updateGoodreadsInfo(id: Long, goodreadsUrl: String?, rating: Float?, ratingsCount: Int?, originalPublicationYear: Int?)

    @Query("UPDATE books SET customCoverPath = :customCoverPath, goodreadsCoverPath = :goodreadsCoverPath WHERE id = :id")
    suspend fun updateCoverAlternates(id: Long, customCoverPath: String?, goodreadsCoverPath: String?)

    @Query(
        "UPDATE books SET title = :title, author = :author, series = :series, seriesNumber = :seriesNumber, description = :description, " +
            "coverPath = :coverPath, filePath = :filePath, fileAvailability = 'LOCAL', format = :format, fileHash = :fileHash, " +
            "fileAssetId = NULL, fileAssetSha256 = NULL, fileAssetSizeBytes = NULL, fileAssetUploadedAt = NULL, " +
            "coverAssetId = NULL, coverAssetSha256 = NULL, coverAssetSizeBytes = NULL, coverAssetUploadedAt = NULL, " +
            "lastLocator = NULL, readingPercent = 0, startedReadingAt = NULL, finishedReadingAt = NULL, totalReadingSeconds = 0, " +
            "updatedAt = :updatedAt, lastReadAt = NULL WHERE id = :id",
    )
    suspend fun replaceSource(
        id: Long,
        title: String,
        author: String?,
        series: String?,
        seriesNumber: String?,
        description: String?,
        coverPath: String?,
        filePath: String,
        format: String,
        fileHash: String,
        updatedAt: Long,
    )

    @Query(
        "UPDATE books SET lastLocator = :locator, readingPercent = :readingPercent, " +
            "startedReadingAt = CASE WHEN startedReadingAt IS NULL AND totalReadingSeconds >= $StartedReadingSeconds THEN :updatedAt ELSE startedReadingAt END, " +
            "finishedReadingAt = CASE WHEN :readingPercent >= (CASE WHEN readingDisposition = 'READING' THEN 1.0 ELSE :finishedThreshold END) AND totalReadingSeconds >= $StartedReadingSeconds THEN (CASE WHEN finishedReadingAt IS NULL THEN :updatedAt ELSE finishedReadingAt END) ELSE finishedReadingAt END, " +
            "updatedAt = :updatedAt, lastReadAt = :updatedAt WHERE id = :id",
    )
    /** Saves the place on every turn, but only a book read for [StartedReadingSeconds] gets a start or finish date. */
    suspend fun updateLocator(id: Long, locator: String, readingPercent: Float, finishedThreshold: Float, updatedAt: Long)

    @Query(
        """
        UPDATE books
        SET lastLocator = :locator,
            readingPercent = :readingPercent,
            startedReadingAt = COALESCE(startedReadingAt, :startedReadingAt),
            finishedReadingAt = CASE
                WHEN :finishedReadingAt IS NOT NULL AND (finishedReadingAt IS NULL OR :finishedReadingAt < finishedReadingAt) THEN :finishedReadingAt
                ELSE finishedReadingAt
            END,
            totalReadingSeconds = CASE
                WHEN :totalReadingSeconds > totalReadingSeconds THEN :totalReadingSeconds
                ELSE totalReadingSeconds
            END,
            updatedAt = :remoteUpdatedAt,
            lastReadAt = :lastReadAt
        WHERE id = :id
        """,
    )
    suspend fun applySyncedReadingProgress(
        id: Long,
        locator: String,
        readingPercent: Float,
        lastReadAt: Long?,
        remoteUpdatedAt: Long,
        startedReadingAt: Long?,
        finishedReadingAt: Long?,
        totalReadingSeconds: Long,
    )

    @Query(
        "UPDATE books SET totalReadingSeconds = totalReadingSeconds + :addedSeconds, " +
            "startedReadingAt = CASE WHEN startedReadingAt IS NULL THEN :updatedAt ELSE startedReadingAt END, " +
            "updatedAt = :updatedAt, lastReadAt = :updatedAt WHERE id = :id",
    )
    suspend fun addReadingTime(id: Long, addedSeconds: Long, updatedAt: Long)

    @Query(
        "UPDATE books SET lastReadAt = :timestamp, updatedAt = :timestamp WHERE id = :id",
    )
    suspend fun recordBookOpened(id: Long, timestamp: Long)

    @Query(
        "UPDATE books SET readingPercent = 1.0, " +
            "startedReadingAt = CASE WHEN startedReadingAt IS NULL THEN :timestamp ELSE startedReadingAt END, " +
            "finishedReadingAt = CASE WHEN finishedReadingAt IS NULL THEN :timestamp ELSE finishedReadingAt END, " +
            "updatedAt = :timestamp WHERE id = :id",
    )
    suspend fun markFinished(id: Long, timestamp: Long)

    @Query(
        "UPDATE books SET lastLocator = NULL, readingPercent = 0, startedReadingAt = NULL, finishedReadingAt = NULL, " +
            "totalReadingSeconds = 0, lastReadAt = NULL, " +
            "dispositionUpdatedAt = CASE WHEN readingDisposition = 'READING' THEN MAX(:timestamp, COALESCE(dispositionUpdatedAt, 0) + 1) ELSE dispositionUpdatedAt END, " +
            "readingDisposition = CASE WHEN readingDisposition = 'READING' THEN 'ACTIVE' ELSE readingDisposition END, " +
            "updatedAt = :timestamp WHERE id = :id",
    )
    suspend fun resetReadingStats(id: Long, timestamp: Long)

    @Query(
        "UPDATE books SET customFontSizePercent = :fontSizePercent, customLineHeight = :lineHeight, " +
            "customFontFamily = :fontFamily, customSideMarginPercent = :sideMarginPercent, updatedAt = :updatedAt WHERE id = :id",
    )
    suspend fun updateReaderPrefs(
        id: Long,
        fontSizePercent: Int?,
        lineHeight: Float?,
        fontFamily: String?,
        sideMarginPercent: Int?,
        updatedAt: Long,
    )

    @Query(
        "UPDATE books SET customFontSizePercent = NULL, customLineHeight = NULL, " +
            "customFontFamily = NULL, customSideMarginPercent = NULL, updatedAt = :updatedAt WHERE id = :id",
    )
    suspend fun clearReaderPrefs(id: Long, updatedAt: Long)

    @Query("UPDATE books SET readNextAddedAt = :readNextAddedAt, readNextUpdatedAt = :updatedAt, readNextPinned = CASE WHEN :readNextAddedAt IS NULL THEN 0 ELSE readNextPinned END, updatedAt = MAX(updatedAt, :updatedAt) WHERE id = :id")
    suspend fun setReadNext(id: Long, readNextAddedAt: Long?, updatedAt: Long)

    @Query(
        "UPDATE books SET readNextAddedAt = :readNextAddedAt, readNextUpdatedAt = :readNextUpdatedAt, readNextPinned = :pinned, " +
            "updatedAt = MAX(updatedAt, :readNextUpdatedAt) WHERE id = :id",
    )
    suspend fun applySyncedReadNext(id: Long, readNextAddedAt: Long?, readNextUpdatedAt: Long, pinned: Boolean = false)

    @Query("SELECT id FROM books WHERE readNextAddedAt IS NOT NULL AND isDeleted = 0 ORDER BY readNextPinned DESC, readNextAddedAt DESC")
    suspend fun getReadNextQueueIdsNewestFirst(): List<Long>

    @Query("SELECT COALESCE(MAX(readNextUpdatedAt), 0) FROM books WHERE readNextAddedAt IS NOT NULL AND isDeleted = 0")
    suspend fun latestReadNextUpdate(): Long


    @Query("UPDATE books SET readNextAddedAt = :position, readNextUpdatedAt = :now, updatedAt = MAX(updatedAt, :now) WHERE id = :id AND readNextAddedAt IS NOT NULL AND isDeleted = 0")
    suspend fun reorderReadNext(id: Long, position: Long, now: Long)

    @Query("UPDATE books SET readNextPinned = :pinned, readNextUpdatedAt = :now, updatedAt = MAX(updatedAt, :now) WHERE id = :id AND readNextAddedAt IS NOT NULL AND isDeleted = 0")
    suspend fun pinReadNext(id: Long, pinned: Boolean, now: Long)

    @Query("UPDATE books SET readingDisposition = :disposition, dispositionReason = :reason, dispositionUpdatedAt = :now, updatedAt = MAX(updatedAt, :now) WHERE id = :id AND isDeleted = 0")
    suspend fun updateDisposition(id: Long, disposition: String, reason: String?, now: Long)

    /** Doesn't touch updatedAt: trimming the queue after a sync merge isn't a user edit. */
    @Query("UPDATE books SET readNextAddedAt = NULL, readNextPinned = 0 WHERE id IN (:ids)")
    suspend fun clearReadNextKeepingUpdatedAt(ids: List<Long>)

    @Query("SELECT EXISTS(SELECT 1 FROM books WHERE isDeleted = 0)")
    suspend fun hasAnyBooks(): Boolean

    /**
     * Watches the book "Continue reading" means: the most recently read one whose file is on this device. One row,
     * where watching every book would reload the whole library each time the reader saves its place.
     */
    @Query(
        "SELECT * FROM books WHERE isDeleted = 0 AND readingDisposition IN ('ACTIVE', 'READING') AND lastReadAt > 0 AND filePath != '' " +
            "AND fileAvailability = 'LOCAL' AND $StartedEbook ORDER BY lastReadAt DESC LIMIT 1",
    )
    fun observeContinueReading(): Flow<BookEntity?>

    /** The most recently read book whose file is on this device, so it can open in the reader. */
    @Query(
        "SELECT id FROM books WHERE isDeleted = 0 AND readingDisposition IN ('ACTIVE', 'READING') AND lastReadAt IS NOT NULL AND filePath != '' " +
            "AND fileAvailability = 'LOCAL' AND $StartedEbook ORDER BY lastReadAt DESC LIMIT 1",
    )
    suspend fun lastReadOpenableBookId(): Long?

    /** The most recently read active book, wherever its file is. */
    @Query("SELECT id FROM books WHERE isDeleted = 0 AND readingDisposition IN ('ACTIVE', 'READING') AND lastReadAt > 0 ORDER BY lastReadAt DESC LIMIT 1")
    suspend fun lastReadBookId(): Long?

    /** Ids of active books matching an FTS [match], most recently read first. */
    @Query(
        "SELECT books.id FROM books JOIN books_fts ON books.id = books_fts.rowid " +
            "WHERE books_fts MATCH :match AND books.isDeleted = 0 " +
            "AND (:bookId IS NULL OR books.id = :bookId) " +
            "AND (:shelfId IS NULL OR EXISTS (SELECT 1 FROM book_shelf_cross_ref s WHERE s.bookId = books.id AND s.shelfId = :shelfId)) " +
            "ORDER BY COALESCE(books.lastReadAt, books.updatedAt) DESC, books.title COLLATE NOCASE LIMIT :limit",
    )
    fun observeSearchIds(match: String, limit: Int, bookId: Long? = null, shelfId: Long? = null): Flow<List<Long>>

    /** Every book, Home Library mirrors included: their reading data must reach devices without Home Library. */
    @Query("SELECT * FROM books ORDER BY syncId ASC")
    suspend fun getAllForSync(): List<BookEntity>

    @Query("SELECT * FROM books WHERE source = 'home_library'")
    suspend fun getHomeLibraryBooks(): List<BookEntity>

    /** The mirrored rows for just these identities, so an incremental sync never loads the whole mirror. */
    @Query("SELECT * FROM books WHERE source = 'home_library' AND syncUuid IN (:syncUuids)")
    suspend fun getHomeLibraryBooksByUuids(syncUuids: List<String>): List<BookEntity>

    @Query("SELECT * FROM books WHERE syncUuid = :syncUuid LIMIT 1")
    suspend fun findBySyncUuid(syncUuid: String): BookEntity?

    /** Deletes mirrored rows outright: no tombstone, because they never reached the GitHub snapshot. */
    @Query("DELETE FROM books WHERE source = 'home_library' AND id IN (:ids)")
    suspend fun deleteHomeLibraryBooks(ids: List<Long>)

    /** Mirrored books that should have a cover but have no file for it yet. */
    @Query("SELECT * FROM books WHERE source = 'home_library' AND sourceHasCover = 1 AND (coverPath IS NULL OR coverPath = '')")
    suspend fun getHomeLibraryBooksMissingCover(): List<BookEntity>

    /** Sets a mirrored book's cover without bumping its version: a cover fetch is not a user edit. */
    @Query("UPDATE books SET coverPath = :coverPath WHERE id = :id AND source = 'home_library'")
    suspend fun setHomeLibraryCover(id: Long, coverPath: String?)

    @Query(
        """
        UPDATE books
        SET fileAvailability = 'LOCAL',
            filePath = :filePath,
            fileHash = :fileHash,
            fileAssetId = :assetId,
            fileAssetSha256 = :assetSha256,
            fileAssetSizeBytes = :assetSizeBytes,
            fileAssetUploadedAt = :assetUploadedAt,
            updatedAt = :updatedAt
        WHERE id = :id
        """,
    )
    suspend fun attachDownloadedFile(
        id: Long,
        filePath: String,
        fileHash: String,
        assetId: String,
        assetSha256: String,
        assetSizeBytes: Long,
        assetUploadedAt: Long,
        updatedAt: Long,
    )

    @Query(
        """
        UPDATE books
        SET fileAvailability = 'CLOUD_ONLY',
            filePath = '',
            updatedAt = :updatedAt
        WHERE id = :id
            AND fileAssetId IS NOT NULL
            AND fileAssetSha256 IS NOT NULL
            AND fileAssetSizeBytes IS NOT NULL
            AND fileAssetUploadedAt IS NOT NULL
        """,
    )
    suspend fun removeLocalFile(id: Long, updatedAt: Long): Int

    @Query(
        """
        UPDATE books
        SET fileAssetId = :assetId,
            fileAssetSha256 = :assetSha256,
            fileAssetSizeBytes = :assetSizeBytes,
            fileAssetUploadedAt = :assetUploadedAt,
            updatedAt = :updatedAt
        WHERE id = :id
        """,
    )
    suspend fun markFileAssetUploaded(
        id: Long,
        assetId: String,
        assetSha256: String,
        assetSizeBytes: Long,
        assetUploadedAt: Long,
        updatedAt: Long,
    )

    @Query(
        """
        UPDATE books
        SET coverAssetId = :assetId,
            coverAssetSha256 = :assetSha256,
            coverAssetSizeBytes = :assetSizeBytes,
            coverAssetUploadedAt = :assetUploadedAt,
            updatedAt = :updatedAt
        WHERE id = :id
        """,
    )
    suspend fun markCoverAssetUploaded(
        id: Long,
        assetId: String,
        assetSha256: String,
        assetSizeBytes: Long,
        assetUploadedAt: Long,
        updatedAt: Long,
    )

    @Query(
        """
        UPDATE books
        SET coverPath = :coverPath,
            coverAssetId = :assetId,
            coverAssetSha256 = :assetSha256,
            coverAssetSizeBytes = :assetSizeBytes,
            coverAssetUploadedAt = :assetUploadedAt,
            updatedAt = :updatedAt
        WHERE id = :id
        """,
    )
    suspend fun attachDownloadedCover(
        id: Long,
        coverPath: String,
        assetId: String,
        assetSha256: String,
        assetSizeBytes: Long,
        assetUploadedAt: Long,
        updatedAt: Long,
    )
}

data class RestoredBookRow(val syncId: String, val restoredAt: Long)
