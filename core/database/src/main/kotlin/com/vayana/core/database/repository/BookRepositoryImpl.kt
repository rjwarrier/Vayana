package com.vayana.core.database.repository

import androidx.room.withTransaction
import com.vayana.core.database.VayanaDatabase
import com.vayana.core.database.dao.BookAliasDao
import com.vayana.core.database.dao.BookDao
import com.vayana.core.database.dao.BookNotebookFields
import com.vayana.core.database.dao.ReadingSessionDao
import com.vayana.core.database.dao.TombstoneDao
import com.vayana.core.database.entity.BookAliasEntity
import com.vayana.core.database.entity.BookEntity
import com.vayana.core.database.entity.TombstoneEntity
import com.vayana.core.database.search.ftsSearchMatch
import com.vayana.core.database.model.Book
import com.vayana.core.database.model.BookFileAvailability
import com.vayana.core.database.model.BookFormat
import com.vayana.core.database.model.BookSource
import com.vayana.core.database.model.OfflinePages
import com.vayana.core.database.model.PhysicalBookOwnership
import com.vayana.core.database.model.normalizeBorrowReturnAt
import java.util.UUID
import kotlin.math.roundToInt
import javax.inject.Inject
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.map
import com.vayana.core.database.model.normalizedBookTagsCsv
import com.vayana.core.database.dao.PendingCloudDeletionDao
import com.vayana.core.database.dao.VocabularyCardDao
import com.vayana.core.database.entity.PendingCloudDeletionEntity

class BookRepositoryImpl @Inject constructor(
    private val database: VayanaDatabase,
    private val bookDao: BookDao,
    private val bookAliasDao: BookAliasDao,
    private val tombstoneDao: TombstoneDao,
    private val readingSessionDao: ReadingSessionDao,
    private val vocabularyCardDao: VocabularyCardDao,
    private val pendingCloudDeletionDao: PendingCloudDeletionDao,
    private val localDeviceName: LocalDeviceName = LocalDeviceName(),
) : BookRepository {
    private val _remoteReadingProgressApplied = MutableSharedFlow<RemoteReadingProgressApplied>(
        extraBufferCapacity = RemoteProgressEventBufferCapacity,
    )

    override val remoteReadingProgressApplied: Flow<RemoteReadingProgressApplied> =
        _remoteReadingProgressApplied.asSharedFlow()

    override suspend fun referencedCoverPaths(): Set<String> = bookDao.referencedCoverPaths().toSet()

    override suspend fun referencedFileHashes(): Set<String> = bookDao.referencedFileHashes().toSet()

    override fun observeAll(): Flow<List<Book>> =
        bookDao.observeAll().map { entities -> entities.map { it.toDomain() } }

    override fun observePhysical(): Flow<List<Book>> =
        bookDao.observePhysical().map { entities -> entities.map { it.toDomain() } }

    override fun observeNotebookFields(): Flow<List<BookNotebookFields>> = bookDao.observeNotebookFields()

    override fun observeContinueReading(): Flow<Book?> = bookDao.observeContinueReading().map { it?.toDomain() }

    override fun observeDeleted(): Flow<List<Book>> =
        bookDao.observeDeleted().map { entities -> entities.map { it.toDomain() } }

    override suspend fun deletedBookIdsBefore(cutoff: Long): List<Long> = bookDao.deletedIdsBefore(cutoff)

    override suspend fun getById(id: Long): Book? = bookDao.getById(id)?.toDomain()

    override suspend fun addTags(id: Long, tagsCsv: String): Boolean = database.withTransaction {
        val book = bookDao.getById(id) ?: return@withTransaction false
        if (book.isDeleted || book.source == "home_library") return@withTransaction false
        val merged = listOfNotNull(book.tagsCsv, tagsCsv).joinToString(",").normalizedBookTagsCsv()
        if (merged == book.tagsCsv) return@withTransaction false
        bookDao.updateTags(id, merged, System.currentTimeMillis())
        true
    }

    override suspend fun findActiveBySyncIdOrHash(syncId: String, fileHash: String): Book? =
        (bookDao.findBySyncId(syncId) ?: bookDao.findByHash(fileHash))?.toDomain()

    override suspend fun updateLocator(id: Long, locator: String, readingPercent: Float, finishedThreshold: Float) {
        bookDao.updateLocator(
            id,
            locator,
            readingPercent.sanitizedReadingPercent(),
            finishedThreshold,
            System.currentTimeMillis(),
        )
    }

    override suspend fun applySyncedReadingProgress(
        syncId: String,
        fileHash: String,
        locator: String,
        readingPercent: Float,
        lastReadAt: Long?,
        remoteUpdatedAt: Long,
        startedReadingAt: Long?,
        finishedReadingAt: Long?,
        totalReadingSeconds: Long,
        syncedDeviceLabel: String?,
        syncedAt: Long?,
    ): ReadingProgressMergeResult {
        if (locator.isBlank() || remoteUpdatedAt <= 0L || readingPercent !in 0f..1f) {
            return ReadingProgressMergeResult.InvalidRemote
        }
        // The read-then-write below must be atomic: a concurrent local page-turn write between the
        // read and the write here could otherwise be silently clobbered by a stale merge decision.
        val (result, appliedEvent) = database.withTransaction {
            val book = bookDao.findBySyncId(syncId) ?: bookDao.findByHash(fileHash)
                ?: return@withTransaction ReadingProgressMergeResult.NoLocalMatch to null
            val local = book.readingProgressVersion()
            val remote = ReadingProgressVersion(
                syncId = syncId,
                fileHash = fileHash,
                locator = locator,
                readingPercent = readingPercent,
                lastReadAt = lastReadAt,
                updatedAt = remoteUpdatedAt,
            )
            if (book.syncId == syncId && book.fileHash != fileHash) {
                return@withTransaction ReadingProgressMergeResult.ConflictLocalKept(
                    local = local,
                    remote = remote,
                    reason = ReadingProgressConflictReason.INCOMPATIBLE_FILE_REVISION,
                ) to null
            }
            // A reading-stats reset counts as local progress at the moment it happened, so older remote
            // progress (from before the reset, on this or another device) can't bring the old stats back.
            val resetAt = tombstoneDao.findBySyncId(readingProgressResetTombstoneId(book.syncId))?.deletedAt ?: 0L
            val restartAt = if (book.readingDisposition == "READING") book.dispositionUpdatedAt ?: 0L else 0L
            val localVersion = maxOf(book.lastReadAt ?: 0L, resetAt, restartAt)
            val remoteVersion = lastReadAt ?: remoteUpdatedAt
            if (localVersion > remoteVersion) {
                return@withTransaction ReadingProgressMergeResult.LocalNewer to null
            }
            if (localVersion == remoteVersion && book.lastLocator != locator) {
                return@withTransaction ReadingProgressMergeResult.ConflictLocalKept(
                    local = local,
                    remote = remote,
                    reason = ReadingProgressConflictReason.SAME_TIMESTAMP_DIFFERENT_LOCATOR,
                ) to null
            }
            if (localVersion == remoteVersion) {
                return@withTransaction ReadingProgressMergeResult.LocalNewer to null
            }
            bookDao.applySyncedReadingProgress(
                id = book.id,
                locator = locator,
                readingPercent = readingPercent,
                lastReadAt = remoteVersion,
                remoteUpdatedAt = remoteUpdatedAt,
                startedReadingAt = startedReadingAt,
                finishedReadingAt = finishedReadingAt,
                totalReadingSeconds = totalReadingSeconds,
            )
            val event = RemoteReadingProgressApplied(
                bookId = book.id,
                locator = locator,
                readingPercent = readingPercent,
                version = remoteVersion,
                syncedDeviceLabel = syncedDeviceLabel,
                syncedAt = syncedAt,
            )
            ReadingProgressMergeResult.AppliedRemote to event
        }
        appliedEvent?.let { _remoteReadingProgressApplied.emit(it) }
        return result
    }

    override suspend fun applySyncedReadNext(
        syncId: String,
        fileHash: String,
        addedAt: Long?,
        remoteUpdatedAt: Long,
        pinned: Boolean,
    ): Boolean {
        if (syncId.isBlank() || fileHash.isBlank() || remoteUpdatedAt <= 0L || (addedAt != null && addedAt <= 0L)) {
            return false
        }
        return database.withTransaction {
            val book = bookDao.findBySyncId(syncId) ?: bookDao.findByHash(fileHash) ?: return@withTransaction false
            val local = book.readNextState()
            val remote = ReadNextState(addedAt = addedAt, updatedAt = remoteUpdatedAt)
            if (remote.version <= local.version) return@withTransaction false
            bookDao.applySyncedReadNext(book.id, remote.addedAt, remote.version, pinned && addedAt != null)
            if (remote.addedAt != null) trimReadNextQueueKeepingUpdatedAt()
            true
        }
    }

    override suspend fun applySyncedReadingDisposition(state: CloudReadingDisposition): Boolean = database.withTransaction {
        val book = bookDao.findBySyncId(state.syncId) ?: bookDao.findByHash(state.fileHash)
            ?: return@withTransaction false
        if (book.fileHash != state.fileHash) return@withTransaction false
        val merged = book.withSyncedReadingDisposition(state)
        if (merged == book) return@withTransaction false
        bookDao.update(merged)
        true
    }

    override suspend fun addReadingTime(id: Long, addedSeconds: Long) {
        bookDao.addReadingTime(id, addedSeconds, System.currentTimeMillis())
    }

    override suspend fun recordBookOpened(id: Long) {
        database.withTransaction {
            val now = System.currentTimeMillis()
            val book = bookDao.getById(id)
            if (book != null && book.readingDisposition != "ACTIVE" && book.readingDisposition != "READING") bookDao.updateDisposition(id, "ACTIVE", null,
                maxOf(now, (book.dispositionUpdatedAt ?: 0L) + 1))
            bookDao.recordBookOpened(id, now)
        }
    }

    override suspend fun updateMetadata(id: Long, title: String, author: String?, series: String?, seriesNumber: String?, description: String?, tagsCsv: String?) {
        bookDao.updateMetadata(id, title, author, series, seriesNumber, description, tagsCsv.normalizedBookTagsCsv(), System.currentTimeMillis())
    }

    override suspend fun updateRating(id: Long, rating: Float) {
        bookDao.updateRating(id, rating.coerceIn(0f, 5f), System.currentTimeMillis())
    }

    override suspend fun applySyncedRating(syncId: String, fileHash: String, rating: Float, ratingUpdatedAt: Long): Boolean {
        if (syncId.isBlank() || fileHash.isBlank() || ratingUpdatedAt <= 0L || !rating.isFinite()) return false
        return database.withTransaction {
            val book = bookDao.findBySyncId(syncId) ?: bookDao.findByHash(fileHash) ?: return@withTransaction false
            if (book.fileHash != fileHash || book.isDeleted) return@withTransaction false
            bookDao.applySyncedRating(book.id, rating.coerceIn(0f, 5f), ratingUpdatedAt) > 0
        }
    }

    override suspend fun updateReadingDates(id: Long, startedAt: Long?, finishedAt: Long?) {
        val now = System.currentTimeMillis()
        database.withTransaction {
            val existing = bookDao.getById(id) ?: return@withTransaction
            // Re-saving the dates shown would still bump the version: every library observer re-queries and the
            // next sync uploads the book again, for nothing.
            if (existing.startedReadingAt == startedAt && existing.finishedReadingAt == finishedAt) return@withTransaction
            if (!BookFormat.valueOf(existing.format).isOffline) {
                bookDao.updateReadingDates(id, startedAt, finishedAt, now)
                return@withTransaction
            }
            // A book read outside the app has no reader position: a finish date puts it at the last page, and
            // clearing one takes a finished book back to the start (its page progress is kept otherwise).
            val percent = when {
                finishedAt != null -> 1f
                existing.readingPercent >= 1f -> 0f
                else -> existing.readingPercent
            }
            bookDao.update(
                existing.copy(startedReadingAt = startedAt, finishedReadingAt = finishedAt, readingPercent = percent, updatedAt = now),
            )
        }
    }

    override suspend fun updateOfflinePages(id: Long, pageCount: Int?, currentPage: Int?) {
        database.withTransaction {
            val existing = bookDao.getById(id)?.takeIf { BookFormat.valueOf(it.format).tracksPages } ?: return@withTransaction
            val pages = OfflinePages.of(pageCount, currentPage)
            val now = System.currentTimeMillis()
            val percent = pages.percent
            val previousPage = existing.pageEstimate?.let { (existing.readingPercent * it).roundToInt() }
            val pageChanged = pages.current != null && pages.current != previousPage &&
                (pages.current!! > 0 || existing.startedReadingAt != null)
            val updated = if (percent == null) {
                existing.copy(pageEstimate = pages.total, updatedAt = now)
            } else {
                // The page decides where the reader is: reaching the last page finishes the book, and going back
                // from it (a reread, or a mistyped page) makes it unfinished again.
                val finished = percent >= 1f
                existing.copy(
                    pageEstimate = pages.total,
                    readingPercent = percent,
                    startedReadingAt = existing.startedReadingAt ?: now.takeIf { percent > 0f },
                    finishedReadingAt = if (finished) existing.finishedReadingAt ?: now else null,
                    lastReadAt = if (existing.format == BookFormat.PHYSICAL.name && pageChanged)
                        existing.lastReadAt?.coerceAtLeast(now) ?: now else existing.lastReadAt,
                    updatedAt = now,
                )
            }
            // Saving the pages dialog unchanged is not an edit (see updateReadingDates).
            if (updated.copy(updatedAt = existing.updatedAt) != existing) bookDao.update(updated)
        }
    }

    override suspend fun markPhysicalBookReading(id: Long) {
        database.withTransaction {
            val book = requireNotNull(bookDao.getById(id)) { "Book no longer exists" }
            require(!book.isDeleted && book.format == BookFormat.PHYSICAL.name)
            val now = System.currentTimeMillis()
            bookDao.update(book.copy(
                readingDisposition = "ACTIVE",
                dispositionReason = if (book.readingDisposition != "ACTIVE") null else book.dispositionReason,
                dispositionUpdatedAt = if (book.readingDisposition != "ACTIVE") maxOf(now, (book.dispositionUpdatedAt ?: 0L) + 1) else book.dispositionUpdatedAt,
                startedReadingAt = book.startedReadingAt ?: now,
                finishedReadingAt = null,
                readingPercent = if (book.finishedReadingAt != null || book.readingPercent >= 1f) 0f else book.readingPercent,
                lastReadAt = book.lastReadAt?.coerceAtLeast(now) ?: now,
                updatedAt = now,
            ))
        }
    }

    override suspend fun recordPhysicalReadingSession(id: Long, syncId: String, startedAt: Long, endedAt: Long,
        durationSeconds: Long, startPage: Int, endPage: Int, pageCount: Int?, updateProgress: Boolean, activeIntervals: String?) {
        require(syncId.isNotBlank() && startedAt > 0 && endedAt >= startedAt && durationSeconds > 0)
        require(startPage >= 0 && endPage >= 0 && (pageCount == null || (pageCount > 0 && endPage <= pageCount)))
        activeIntervals?.let { encoded ->
            val spans = com.vayana.core.common.ReadingIntervals.decode(encoded)
            require(spans.all { it.start >= startedAt && it.end <= endedAt })
            require((com.vayana.core.common.ReadingIntervals.millis(spans) / 1000).coerceAtLeast(1) == durationSeconds)
        }
        database.withTransaction {
            val book = requireNotNull(bookDao.getById(id)) { "Book no longer exists" }
            require(!book.isDeleted && book.format == BookFormat.PHYSICAL.name) { "Book is no longer physical" }
            val inserted = readingSessionDao.insertIgnore(com.vayana.core.database.entity.ReadingSessionEntity(
                syncId = syncId, bookId = id, startedAt = startedAt, endedAt = endedAt,
                durationSeconds = durationSeconds, startPage = startPage, endPage = endPage, activeIntervals = activeIntervals,
                deviceName = localDeviceName.value,
            ))
            if (inserted == -1L) return@withTransaction
            val total = pageCount ?: book.pageEstimate
            require(total == null || (startPage <= total && endPage <= total))
            val percent = total?.takeIf { it > 0 }?.let { endPage.toFloat() / it } ?: book.readingPercent
            bookDao.update(book.copy(
                pageEstimate = if (updateProgress) total else book.pageEstimate,
                readingPercent = if (updateProgress) percent else book.readingPercent,
                totalReadingSeconds = book.totalReadingSeconds + durationSeconds,
                startedReadingAt = book.startedReadingAt?.coerceAtMost(startedAt) ?: startedAt,
                finishedReadingAt = if (!updateProgress) book.finishedReadingAt
                    else if (percent >= 1f) book.finishedReadingAt ?: endedAt else null,
                lastReadAt = book.lastReadAt?.coerceAtLeast(endedAt) ?: endedAt,
                updatedAt = System.currentTimeMillis(),
            ))
        }
    }

    override suspend fun recordExternalReadingSession(id: Long, syncId: String, startedAt: Long,
        endedAt: Long, durationSeconds: Long, percent: Float?) {
        require(syncId.isNotBlank() && startedAt > 0 && endedAt > startedAt && endedAt <= System.currentTimeMillis())
        require(durationSeconds > 0 && durationSeconds <= (endedAt - startedAt) / 1000)
        require(percent == null || (percent.isFinite() && percent in 0f..1f))
        database.withTransaction {
            val book = requireNotNull(bookDao.getById(id))
            val format = BookFormat.valueOf(book.format)
            require(!book.isDeleted && format.isOffline)
            if (tombstoneDao.findBySyncId(syncId) != null) return@withTransaction
            val reset = tombstoneDao.findBySyncId(readingProgressResetTombstoneId(book.syncId))
            require(reset == null || startedAt > reset.deletedAt) { "Session predates the reading reset" }
            val inserted = readingSessionDao.insertIgnore(com.vayana.core.database.entity.ReadingSessionEntity(
                syncId = syncId, bookId = id, startedAt = startedAt, endedAt = endedAt,
                durationSeconds = durationSeconds, deviceName = localDeviceName.value,
                listenedSeconds = if (format == BookFormat.AUDIOBOOK) durationSeconds else 0L))
            if (inserted == -1L) return@withTransaction
            val progress = percent?.takeIf { endedAt >= (book.lastReadAt ?: 0L) } ?: book.readingPercent
            bookDao.update(book.copy(totalReadingSeconds = book.totalReadingSeconds + durationSeconds,
                startedReadingAt = book.startedReadingAt?.coerceAtMost(startedAt) ?: startedAt,
                lastReadAt = maxOf(book.lastReadAt ?: 0L, endedAt), readingPercent = progress,
                finishedReadingAt = if (progress >= 1f) book.finishedReadingAt ?: endedAt else book.finishedReadingAt,
                updatedAt = maxOf(book.updatedAt, System.currentTimeMillis())))
        }
    }

    override suspend fun updateOfflineFormat(id: Long, format: BookFormat) {
        require(format.isOffline) { "Only books read outside the app can switch format" }
        database.withTransaction {
            val existing = bookDao.getById(id)?.takeIf { BookFormat.valueOf(it.format).isOffline } ?: return@withTransaction
            bookDao.update(
                existing.copy(
                    format = format.name,
                    physicalOwnership = if (format == BookFormat.PHYSICAL) {
                        existing.physicalOwnership ?: PhysicalBookOwnership.OWNED.name
                    } else {
                        null
                    },
                    borrowReturnAt = existing.borrowReturnAt.takeIf {
                        format == BookFormat.PHYSICAL && existing.physicalOwnership == PhysicalBookOwnership.BORROWED.name
                    },
                    updatedAt = System.currentTimeMillis(),
                ),
            )
        }
    }

    override suspend fun updatePhysicalBookLoan(
        id: Long,
        ownership: PhysicalBookOwnership,
        borrowReturnAt: Long?,
    ) {
        bookDao.updatePhysicalBookLoan(
            id = id,
            ownership = ownership.name,
            borrowReturnAt = normalizeBorrowReturnAt(borrowReturnAt)
                .takeIf { ownership == PhysicalBookOwnership.BORROWED },
            updatedAt = System.currentTimeMillis(),
        )
    }

    override suspend fun insertOfflineBook(
        title: String,
        author: String?,
        format: BookFormat,
        startedAt: Long?,
        finishedAt: Long?,
        pageCount: Int?,
        currentPage: Int?,
        physicalOwnership: PhysicalBookOwnership,
        borrowReturnAt: Long?,
    ): Book {
        require(format.isOffline) { "Offline books must be PHYSICAL, AUDIOBOOK or OTHER_EBOOK" }
        val pages = if (format.tracksPages) OfflinePages.of(pageCount, currentPage) else OfflinePages(null, null)
        val completedAt = finishedAt ?: System.currentTimeMillis().takeIf { pages.percent == 1f }
        val entity = newLocalBookEntity(
            title = title,
            author = author,
            format = format,
            filePath = "",
            // Unique per entry: two paper copies of the same title are still separate reads.
            fileHash = "${format.name.lowercase()}:${UUID.randomUUID()}",
        ).copy(
            readingPercent = if (completedAt != null) 1f else pages.percent ?: 0f,
            pageEstimate = pages.total,
            startedReadingAt = startedAt,
            finishedReadingAt = completedAt,
            physicalOwnership = physicalOwnership.name.takeIf { format == BookFormat.PHYSICAL },
            borrowReturnAt = normalizeBorrowReturnAt(borrowReturnAt)
                .takeIf { format == BookFormat.PHYSICAL && physicalOwnership == PhysicalBookOwnership.BORROWED },
        )
        val id = bookDao.insert(entity)
        return entity.copy(id = id).toDomain()
    }

    override suspend fun updateCover(id: Long, coverPath: String?) {
        bookDao.updateCover(id, coverPath, System.currentTimeMillis())
    }

    override suspend fun updateGoodreadsInfo(
        id: Long,
        goodreadsUrl: String?,
        rating: Float?,
        ratingsCount: Int?,
        originalPublicationYear: Int?,
    ) {
        bookDao.updateGoodreadsInfo(id, goodreadsUrl, rating, ratingsCount, originalPublicationYear)
    }

    override suspend fun updateCoverAlternates(id: Long, customCoverPath: String?, goodreadsCoverPath: String?) {
        bookDao.updateCoverAlternates(id, customCoverPath, goodreadsCoverPath)
    }

    override suspend fun insertIfNew(
        title: String,
        author: String?,
        series: String?,
        seriesNumber: String?,
        description: String?,
        tagsCsv: String?,
        coverPath: String?,
        filePath: String,
        format: BookFormat,
        fileHash: String,
        gutenbergId: Long?,
    ): Book? = database.withTransaction {
        if (bookDao.findByHash(fileHash) != null) return@withTransaction null
        if (gutenbergId != null && bookDao.findByGutenbergId(gutenbergId) != null) return@withTransaction null

        val entity = newLocalBookEntity(
            title = title,
            author = author,
            format = format,
            filePath = filePath,
            fileHash = fileHash,
            series = series,
            seriesNumber = seriesNumber,
            description = description,
            tagsCsv = tagsCsv.normalizedBookTagsCsv(),
            coverPath = coverPath,
            gutenbergId = gutenbergId,
        )
        val id = bookDao.insert(entity)
        entity.copy(id = id).toDomain()
    }

    override suspend fun replaceSource(
        id: Long,
        title: String,
        author: String?,
        series: String?,
        seriesNumber: String?,
        description: String?,
        coverPath: String?,
        filePath: String,
        format: BookFormat,
        fileHash: String,
    ): Boolean = database.withTransaction {
        val existing = bookDao.findByHash(fileHash)
        if (existing != null && existing.id != id) return@withTransaction false
        bookDao.replaceSource(
            id = id,
            title = title,
            author = author,
            series = series,
            seriesNumber = seriesNumber,
            description = description,
            coverPath = coverPath,
            filePath = filePath,
            format = format.name,
            fileHash = fileHash,
            updatedAt = System.currentTimeMillis(),
        )
        true
    }

    override suspend fun softDelete(id: Long) {
        val now = System.currentTimeMillis()
        database.withTransaction {
            bookDao.getById(id)?.let { book ->
                tombstoneDao.upsert(TombstoneEntity(syncId = book.syncId, entityType = TombstoneEntityType.BOOK.value, deletedAt = now))
            }
            bookDao.softDelete(id, now)
        }
    }

    override suspend fun restore(id: Long) {
        database.withTransaction {
            val book = bookDao.getById(id) ?: return@withTransaction
            // After the delete even when another device's clock runs ahead, or the next sync would delete it again.
            val deletedAt = maxOf(book.deletionUpdatedAt ?: 0L, tombstoneDao.findBySyncId(book.syncId)?.deletedAt ?: 0L)
            tombstoneDao.deleteBySyncId(book.syncId)
            bookDao.restore(id, maxOf(System.currentTimeMillis(), deletedAt + 1))
        }
    }

    override suspend fun restoredBooks(): Map<String, Long> = bookDao.restoredBooks().associate { it.syncId to it.restoredAt }

    override suspend fun purgeEverywhere(id: Long): PurgedBook? = database.withTransaction {
        val book = bookDao.getById(id) ?: return@withTransaction null
        val now = System.currentTimeMillis()
        // App versions that don't know book_purge still move the book to Recently deleted on this tombstone.
        tombstoneDao.upsert(TombstoneEntity(syncId = book.syncId, entityType = TombstoneEntityType.BOOK.value, deletedAt = now))
        purgeLocked(book, deletedAt = now)
    }

    override suspend fun applyPurgeTombstone(bookSyncId: String, deletedAt: Long): PurgedBook? = database.withTransaction {
        val book = bookDao.findAnyBySyncId(bookSyncId)
        if (book == null) {
            upsertPurgeTombstone(bookSyncId, deletedAt)
            null
        } else {
            purgeLocked(book, deletedAt)
        }
    }

    override suspend fun applyBookTombstone(bookSyncId: String, deletedAt: Long): String? = database.withTransaction {
        val book = bookDao.findBySyncId(bookSyncId) ?: return@withTransaction null
        book.title.takeIf { bookDao.applySyncedDeletion(bookSyncId, deletedAt) > 0 }
    }

    private suspend fun purgeLocked(book: BookEntity, deletedAt: Long): PurgedBook {
        upsertPurgeTombstone(book.syncId, deletedAt)
        // A copy of the same file imported on another device and folded in under its own sync id mustn't bring it back.
        bookAliasDao.findByFileHash(book.fileHash)?.let { alias -> upsertPurgeTombstone(alias.syncId, deletedAt) }
        val assets = listOfNotNull(
            book.fileAssetId?.takeIf { it.isNotBlank() }?.let { it to CloudAssetKind.BOOK_FILE },
            book.coverAssetId?.takeIf { it.isNotBlank() }?.let { it to CloudAssetKind.COVER },
            book.fileHash.takeIf { book.format == "PDF" && it.matches(Regex("[0-9a-f]{64}")) }
                ?.let { "ocr-$it" to CloudAssetKind.RECOGNIZED_TEXT },
        ).distinctBy { (assetId, _) -> assetId }
        pendingCloudDeletionDao.insertAll(
            assets.map { (assetId, kind) -> PendingCloudDeletionEntity(assetId = assetId, kind = kind.value, queuedAt = deletedAt) },
        )
        vocabularyCardDao.detachBook(book.id)
        bookAliasDao.deleteForBook(book.syncId, book.fileHash)
        bookDao.deleteById(book.id)
        return PurgedBook(
            syncId = book.syncId,
            title = book.title,
            localFilePaths = listOfNotNull(book.filePath, book.coverPath, book.customCoverPath, book.goodreadsCoverPath)
                .filter { it.isNotBlank() }
                .distinct(),
            queuedCloudAssetIds = assets.map { (assetId, _) -> assetId },
        )
    }

    private suspend fun upsertPurgeTombstone(bookSyncId: String, deletedAt: Long) {
        tombstoneDao.upsert(
            TombstoneEntity(
                syncId = bookPurgeTombstoneId(bookSyncId),
                entityType = TombstoneEntityType.BOOK_PURGE.value,
                deletedAt = deletedAt,
            ),
        )
    }

    override suspend fun markFinished(id: Long) {
        database.withTransaction {
            val book = bookDao.getById(id) ?: return@withTransaction
            if (book.isDeleted) return@withTransaction
            val now = maxOf(System.currentTimeMillis(), book.updatedAt)
            if (book.readingDisposition == "READING") {
                bookDao.update(book.copy(
                    readingDisposition = "ACTIVE", dispositionReason = null,
                    dispositionUpdatedAt = maxOf(now, (book.dispositionUpdatedAt ?: 0L) + 1),
                    startedReadingAt = book.startedReadingAt ?: now,
                    finishedReadingAt = book.finishedReadingAt ?: now,
                    readingPercent = 1f, updatedAt = now,
                ))
            } else {
                bookDao.markFinished(id, now)
            }
        }
    }

    override suspend fun resetReadingStats(id: Long) {
        database.withTransaction {
            val book = bookDao.getById(id) ?: return@withTransaction
            val now = System.currentTimeMillis()
            readingSessionDao.syncIdsForBook(id).forEach { sessionSyncId ->
                tombstoneDao.upsert(TombstoneEntity(syncId = sessionSyncId, entityType = TombstoneEntityType.READING_SESSION.value, deletedAt = now))
            }
            readingSessionDao.deleteForBook(id)
            tombstoneDao.upsert(
                TombstoneEntity(
                    syncId = readingProgressResetTombstoneId(book.syncId),
                    entityType = TombstoneEntityType.READING_PROGRESS_RESET.value,
                    deletedAt = now,
                ),
            )
            bookDao.resetReadingStats(id, now)
        }
    }

    override suspend fun applyReadingStatsReset(bookSyncId: String, resetAt: Long): Int = database.withTransaction {
        val book = bookDao.findAnyBySyncId(bookSyncId) ?: return@withTransaction 0
        // Reading done on this device after the reset is newer than it, so it stays.
        if ((book.lastReadAt ?: 0L) > resetAt) return@withTransaction 0
        val removedSessions = readingSessionDao.deleteForBookStartedBefore(book.id, resetAt)
        val hasStats = book.lastLocator != null || book.readingPercent > 0f || book.startedReadingAt != null ||
            book.finishedReadingAt != null || book.totalReadingSeconds > 0L || book.lastReadAt != null
        // Already clear (e.g. this device made the reset): don't touch updatedAt again on every sync.
        if (!hasStats) return@withTransaction if (removedSessions > 0) 1 else 0
        bookDao.resetReadingStats(book.id, maxOf(book.updatedAt, resetAt))
        1
    }

    override suspend fun updateReaderPrefs(id: Long, fontSizePercent: Int?, lineHeight: Float?, fontFamily: String?, sideMarginPercent: Int?) {
        bookDao.updateReaderPrefs(id, fontSizePercent, lineHeight, fontFamily, sideMarginPercent, System.currentTimeMillis())
    }

    override suspend fun clearReaderPrefs(id: Long) {
        bookDao.clearReaderPrefs(id, System.currentTimeMillis())
    }

    override suspend fun hasAnyBooks(): Boolean = bookDao.hasAnyBooks()

    override suspend fun lastReadOpenableBookId(): Long? = bookDao.lastReadOpenableBookId()

    override suspend fun lastReadBookId(): Long? = bookDao.lastReadBookId()

    override fun observeSearchIds(text: String, limit: Int, bookId: Long?, shelfId: Long?): Flow<List<Long>> {
        val match = ftsSearchMatch(text) ?: return flowOf(emptyList())
        return bookDao.observeSearchIds(match, limit, bookId, shelfId)
    }

    override suspend fun setReadNext(id: Long, queued: Boolean, capacity: Int): List<Book> =
        database.withTransaction {
            require(capacity in 2..50)
            val book = bookDao.getById(id) ?: return@withTransaction emptyList()
            if (book.isDeleted) return@withTransaction emptyList()
            val queue = bookDao.getReadNextQueueIdsNewestFirst()
            if (queued && id !in queue && queue.size >= capacity) throw ReadNextQueueFullException()
            if (queued && id in queue) return@withTransaction emptyList()
            val timestamp = maxOf(System.currentTimeMillis(), (book.readNextUpdatedAt ?: 0L) + 1)
            bookDao.setReadNext(id, if (queued) timestamp else null, timestamp)
            emptyList()
        }

    override suspend fun reorderReadNext(ids: List<Long>) {
        database.withTransaction {
            val queued = bookDao.getReadNextQueueIdsNewestFirst().toSet()
            require(ids.distinct().size == ids.size && ids.all { it in queued })
            val now = maxOf(System.currentTimeMillis(), bookDao.latestReadNextUpdate() + 1)
            val order = ids + (queued - ids.toSet()).sorted()
            order.forEachIndexed { index, id -> bookDao.reorderReadNext(id, now - order.size + index, now) }
        }
    }

    override suspend fun pinReadNext(id: Long, pinned: Boolean) {
        database.withTransaction {
            val book = bookDao.getById(id) ?: return@withTransaction
            bookDao.pinReadNext(id, pinned, maxOf(System.currentTimeMillis(), (book.readNextUpdatedAt ?: 0L) + 1))
        }
    }

    override suspend fun updateDisposition(id: Long, disposition: String, reason: String?) {
        require(disposition in setOf("ACTIVE", "READING", "PAUSED", "DNF", "NOT_READING"))
        database.withTransaction {
            val book = bookDao.getById(id) ?: return@withTransaction
            if (book.isDeleted) return@withTransaction
            val normalizedReason = reason?.trim()?.take(2000)?.takeIf { it.isNotBlank() }
            val needsRestart = disposition == "READING" &&
                (book.finishedReadingAt != null || book.readingPercent >= 1f || book.startedReadingAt == null)
            if (book.readingDisposition == disposition && book.dispositionReason == normalizedReason && !needsRestart) return@withTransaction
            val now = maxOf(System.currentTimeMillis(), book.updatedAt, (book.dispositionUpdatedAt ?: 0L) + 1)
            if (disposition == "READING") {
                val completed = book.readingPercent >= 1f
                bookDao.update(book.copy(
                    readNextAddedAt = null,
                    readNextPinned = false,
                    readNextUpdatedAt = maxOf(now, (book.readNextUpdatedAt ?: 0L) + 1),
                    readingDisposition = "READING",
                    dispositionReason = normalizedReason,
                    dispositionUpdatedAt = now,
                    finishedReadingAt = null,
                    startedReadingAt = book.startedReadingAt ?: now,
                    readingPercent = if (completed) 0f else book.readingPercent,
                    lastLocator = if (completed) null else book.lastLocator,
                    lastReadAt = book.lastReadAt,
                    updatedAt = maxOf(book.updatedAt, now),
                ))
            } else {
                bookDao.updateDisposition(id, disposition, normalizedReason, now)
            }
        }
    }

    override suspend fun attachDownloadedFile(
        id: Long,
        filePath: String,
        fileHash: String,
        assetId: String,
        assetSha256: String,
        assetSizeBytes: Long,
        assetUploadedAt: Long,
    ) {
        bookDao.attachDownloadedFile(
            id = id,
            filePath = filePath,
            fileHash = fileHash,
            assetId = assetId,
            assetSha256 = assetSha256,
            assetSizeBytes = assetSizeBytes,
            assetUploadedAt = assetUploadedAt,
            updatedAt = System.currentTimeMillis(),
        )
    }

    override suspend fun removeLocalFile(id: Long): Boolean =
        bookDao.removeLocalFile(id, System.currentTimeMillis()) > 0

    override suspend fun markFileAssetUploaded(
        id: Long,
        assetId: String,
        assetSha256: String,
        assetSizeBytes: Long,
        assetUploadedAt: Long,
    ) {
        bookDao.markFileAssetUploaded(
            id = id,
            assetId = assetId,
            assetSha256 = assetSha256,
            assetSizeBytes = assetSizeBytes,
            assetUploadedAt = assetUploadedAt,
            updatedAt = System.currentTimeMillis(),
        )
    }

    override suspend fun markCoverAssetUploaded(
        id: Long,
        assetId: String,
        assetSha256: String,
        assetSizeBytes: Long,
        assetUploadedAt: Long,
    ) {
        bookDao.markCoverAssetUploaded(
            id = id,
            assetId = assetId,
            assetSha256 = assetSha256,
            assetSizeBytes = assetSizeBytes,
            assetUploadedAt = assetUploadedAt,
            updatedAt = System.currentTimeMillis(),
        )
    }

    override suspend fun attachDownloadedCover(
        id: Long,
        coverPath: String,
        assetId: String,
        assetSha256: String,
        assetSizeBytes: Long,
        assetUploadedAt: Long,
    ) {
        bookDao.attachDownloadedCover(
            id = id,
            coverPath = coverPath,
            assetId = assetId,
            assetSha256 = assetSha256,
            assetSizeBytes = assetSizeBytes,
            assetUploadedAt = assetUploadedAt,
            updatedAt = System.currentTimeMillis(),
        )
    }

    override suspend fun attachCleanedSource(id: Long, expectedHash: String, filePath: String, fileHash: String, restoredLocator: String?): Boolean =
        database.withTransaction {
            val book = bookDao.getById(id) ?: return@withTransaction false
            if (book.isDeleted || book.fileHash != expectedHash) return@withTransaction false
            if (bookDao.findByHash(fileHash)?.id?.let { it != id } == true) return@withTransaction false
            bookDao.update(book.copy(filePath = filePath, fileHash = fileHash,
                fileAvailability = BookFileAvailability.LOCAL.name,
                fileAssetId = null, fileAssetSha256 = null, fileAssetSizeBytes = null, fileAssetUploadedAt = null,
                lastLocator = restoredLocator, wordCount = null, pageEstimate = null, updatedAt = System.currentTimeMillis()))
            true
        }

    override suspend fun mergeCloudBook(record: CloudBookRecord): CloudBookMergeResult {
        if (record.syncId.isBlank() || record.title.isBlank() || record.fileHash.isBlank()) {
            return CloudBookMergeResult.SKIPPED
        }
        return database.withTransaction {
            mergeCloudBookLocked(record).also { result ->
                // A merge can only grow the queue when the record itself is queued.
                if (result != CloudBookMergeResult.SKIPPED && record.readNextAddedAt != null) trimReadNextQueueKeepingUpdatedAt()
            }
        }
    }

    // Only setReadNext enforces the cap locally; a merged cloud record can queue more books than that.
    private suspend fun trimReadNextQueueKeepingUpdatedAt() {
        val overflowIds = overflowReadNextIds()
        if (overflowIds.isNotEmpty()) bookDao.clearReadNextKeepingUpdatedAt(overflowIds)
    }

    /** Queued books beyond the cap, oldest additions first to go. */
    private suspend fun overflowReadNextIds(): List<Long> =
        bookDao.getReadNextQueueIdsNewestFirst().drop(MaxReadNextQueueBooks)

    private suspend fun mergeCloudBookLocked(record: CloudBookRecord): CloudBookMergeResult {
        // A permanently deleted book never comes back through sync, however new the record (e.g. from a device on an
        // app version that only soft-deleted it). A re-imported copy has a new sync id and syncs normally.
        if (tombstoneDao.findBySyncId(bookPurgeTombstoneId(record.syncId)) != null) return CloudBookMergeResult.SKIPPED
        // Deletes and restores compare deletion versions, not updatedAt: reading bumps updatedAt everywhere.
        val recordDeletionVersion = record.deletionUpdatedAt ?: 0L
        val tombstone = tombstoneDao.findBySyncId(record.syncId)
        if (tombstone != null) {
            if (recordDeletionVersion <= tombstone.deletedAt) {
                // Deleted after this record's last restore: the record is stale and the book stays deleted.
                bookDao.applySyncedDeletion(record.syncId, tombstone.deletedAt)
                return CloudBookMergeResult.SKIPPED
            }
            // Restored on another device after it was deleted.
            tombstoneDao.deleteBySyncId(record.syncId)
        }
        val bySyncId = bookDao.findAnyBySyncId(record.syncId)
        val activeBySyncId = if (bySyncId?.isDeleted == true) {
            if (recordDeletionVersion <= (bySyncId.deletionUpdatedAt ?: 0L)) return CloudBookMergeResult.SKIPPED
            bookDao.restoreFromSync(bySyncId.id, recordDeletionVersion)
            bookDao.findBySyncId(record.syncId)
        } else {
            bySyncId
        }
        val existing = activeBySyncId ?: bookDao.findByHash(record.fileHash)
        if (existing != null) {
            if (existing.syncId != record.syncId) {
                bookAliasDao.upsert(BookAliasEntity(syncId = record.syncId, fileHash = record.fileHash, createdAt = minOf(existing.createdAt, record.createdAt)))
            }
            val hasSameAsset = existing.fileAssetId == record.assetId &&
                existing.fileAssetSha256 == record.assetSha256 &&
                existing.fileAssetSizeBytes == record.assetSizeBytes &&
                existing.fileAssetUploadedAt == record.assetUploadedAt
            val hasSameCoverAsset = existing.coverAssetId == record.coverAssetId &&
                existing.coverAssetSha256 == record.coverAssetSha256 &&
                existing.coverAssetSizeBytes == record.coverAssetSizeBytes &&
                existing.coverAssetUploadedAt == record.coverAssetUploadedAt
            // Reading and metadata edits also bump updatedAt. Compare the file's own version,
            // and never restore an old asset onto a locally replaced, not-yet-uploaded source.
            val validRemoteFile = !record.assetId.isNullOrBlank() && record.assetSha256 == record.fileHash &&
                (record.assetSizeBytes ?: 0L) > 0L && (record.assetUploadedAt ?: 0L) > 0L
            val applyRemoteFile = validRemoteFile && !hasSameAsset &&
                (record.assetUploadedAt ?: 0L) > (existing.fileAssetUploadedAt ?: 0L) &&
                (record.fileHash == existing.fileHash || !existing.fileAssetId.isNullOrBlank())
            val sourceChanged = applyRemoteFile && record.fileHash != existing.fileHash
            if (existing.fileAvailability == BookFileAvailability.LOCAL.name ||
                existing.fileAvailability == BookFileAvailability.UPLOAD_PENDING.name
            ) {
                val shouldApplyRemoteMetadata = record.updatedAt > existing.updatedAt
                // Home Library owns a mirrored book's catalog: only a newer copy of it (by Home Library's own
                // stamp) replaces this one, however recently the other device read the book.
                val homeLibraryBook = existing.source == BookSource.HOME_LIBRARY || record.homeLibrary != null
                val applyRemoteCatalog = if (homeLibraryBook) record.hasNewerHomeLibraryCatalogThan(existing) else shouldApplyRemoteMetadata
                val readNext = existing.readNextState().mergedWith(record.readNextState())
                val applyRemoteOfflineReading = shouldApplyRemoteMetadata &&
                    record.format.isOffline && BookFormat.valueOf(existing.format).isOffline
                val reading = if (applyRemoteOfflineReading) existing.withOfflineReadingFrom(record) else existing
                val base = if (homeLibraryBook) {
                    if (applyRemoteCatalog) reading.withHomeLibraryCatalogFrom(record) else reading.copy(format = existing.format)
                } else {
                    reading
                }
                val merged = base.copy(
                    title = if (applyRemoteCatalog) record.title else existing.title,
                    author = if (applyRemoteCatalog) record.author else existing.author,
                    series = if (applyRemoteCatalog) record.series else existing.series,
                    seriesNumber = if (shouldApplyRemoteMetadata) record.seriesNumber else existing.seriesNumber,
                    description = if (shouldApplyRemoteMetadata) record.description else existing.description,
                    tagsCsv = if (applyRemoteCatalog) record.tagsCsv.normalizedBookTagsCsv() else existing.tagsCsv,
                    rating = mergedRating(existing, record, applyRemoteCatalog),
                    ratingUpdatedAt = maxOf(existing.ratingUpdatedAt ?: 0L, record.ratingUpdatedAt ?: 0L).takeIf { it > 0L },
                    fileAssetId = if (applyRemoteFile) record.assetId else existing.fileAssetId,
                    fileAssetSha256 = if (applyRemoteFile) record.assetSha256 else existing.fileAssetSha256,
                    fileAssetSizeBytes = if (applyRemoteFile) record.assetSizeBytes else existing.fileAssetSizeBytes,
                    fileAssetUploadedAt = if (applyRemoteFile) record.assetUploadedAt else existing.fileAssetUploadedAt,
                    fileHash = if (sourceChanged) record.fileHash else base.fileHash,
                    format = if (sourceChanged) record.format.name else base.format,
                    filePath = if (sourceChanged) "" else existing.filePath,
                    fileAvailability = if (sourceChanged) BookFileAvailability.CLOUD_ONLY.name else existing.fileAvailability,
                    lastLocator = if (sourceChanged) null else base.lastLocator,
                    wordCount = if (sourceChanged) record.wordCount else existing.wordCount,
                    pageEstimate = if (sourceChanged) record.pageEstimate else base.pageEstimate,
                    coverAssetId = if (!hasSameCoverAsset && record.hasCoverAsset()) record.coverAssetId else existing.coverAssetId,
                    coverAssetSha256 = if (!hasSameCoverAsset && record.hasCoverAsset()) record.coverAssetSha256 else existing.coverAssetSha256,
                    coverAssetSizeBytes = if (!hasSameCoverAsset && record.hasCoverAsset()) record.coverAssetSizeBytes else existing.coverAssetSizeBytes,
                    coverAssetUploadedAt = if (!hasSameCoverAsset && record.hasCoverAsset()) record.coverAssetUploadedAt else existing.coverAssetUploadedAt,
                    goodreadsUrl = existing.goodreadsUrl.mergeRemoteOptional(record.goodreadsUrl, shouldApplyRemoteMetadata),
                    goodreadsRating = existing.goodreadsRating.mergeRemoteOptional(record.goodreadsRating, shouldApplyRemoteMetadata),
                    goodreadsRatingsCount = existing.goodreadsRatingsCount.mergeRemoteOptional(record.goodreadsRatingsCount, shouldApplyRemoteMetadata),
                    originalPublicationYear = existing.originalPublicationYear.mergeRemoteOptional(record.originalPublicationYear, applyRemoteCatalog),
                    gutenbergId = existing.gutenbergId ?: record.gutenbergId,
                    readNextAddedAt = readNext.addedAt,
                    readNextUpdatedAt = readNext.updatedAt,
                    readNextPinned = if (record.readNextState().version > existing.readNextState().version) record.readNextPinned else existing.readNextPinned,
                    readingDisposition = if ((record.dispositionUpdatedAt ?: 0L) > (existing.dispositionUpdatedAt ?: 0L)) record.readingDisposition else existing.readingDisposition,
                    dispositionReason = if ((record.dispositionUpdatedAt ?: 0L) > (existing.dispositionUpdatedAt ?: 0L)) record.dispositionReason else existing.dispositionReason,
                    dispositionUpdatedAt = maxOf(record.dispositionUpdatedAt ?: 0L, existing.dispositionUpdatedAt ?: 0L).takeIf { it > 0L },
                    updatedAt = maxOf(existing.updatedAt, record.updatedAt),
                ).withReadingRestartFrom(record, existing)
                if (merged != existing) {
                    bookDao.update(merged)
                    return CloudBookMergeResult.UPDATED
                }
                return CloudBookMergeResult.SKIPPED
            }

            // A stale device must not roll back a newer file while this device awaits its download.
            if (record.fileHash != existing.fileHash && !applyRemoteFile) return CloudBookMergeResult.SKIPPED
            val progressResetAt = tombstoneDao.findBySyncId(readingProgressResetTombstoneId(existing.syncId))?.deletedAt
            val merged = record.toCloudOnlyEntity(id = existing.id, coverPath = existing.coverPath)
                .withCoverAlternatesFrom(existing)
                .withMergedGoodreadsFieldsFrom(existing)
                .withMergedGutenbergIdFrom(existing)
                .withMergedReadNextFrom(existing)
                .withMergedDispositionFrom(existing)
                .withMergedRatingFrom(existing)
                .keepingResetProgress(existing, progressResetAt)
            // Cloud-only books come round again on every full sync; rewriting an unchanged row is pure waste.
            if (merged == existing) return CloudBookMergeResult.SKIPPED
            bookDao.update(merged)
            return CloudBookMergeResult.UPDATED
        }

        bookDao.insert(record.toCloudOnlyEntity(id = 0, coverPath = null))
        return CloudBookMergeResult.CREATED
    }
}

private fun BookEntity.readingProgressVersion(): ReadingProgressVersion =
    ReadingProgressVersion(
        syncId = syncId,
        fileHash = fileHash,
        locator = lastLocator,
        readingPercent = readingPercent.sanitizedReadingPercent(),
        lastReadAt = lastReadAt,
        updatedAt = updatedAt,
    )

internal fun BookEntity.toDomain(): Book {
    val bookFormat = BookFormat.valueOf(format)
    val ownership = physicalOwnership
        ?.let { runCatching { PhysicalBookOwnership.valueOf(it) }.getOrNull() }
        .takeIf { bookFormat == BookFormat.PHYSICAL }
    val normalizedBorrowReturnAt = borrowReturnAt
        ?.takeIf { bookFormat == BookFormat.PHYSICAL && ownership == PhysicalBookOwnership.BORROWED }
        ?.let(::normalizeBorrowReturnAt)

    return Book(
        id = id,
        syncId = syncId,
        title = title,
        author = author,
        series = series,
        seriesNumber = seriesNumber,
        description = description,
        tagsCsv = tagsCsv,
        coverPath = coverPath,
        filePath = filePath,
        fileAvailability = runCatching { BookFileAvailability.valueOf(fileAvailability) }.getOrDefault(BookFileAvailability.LOCAL),
        format = bookFormat,
        fileHash = fileHash,
        fileAssetId = fileAssetId,
        fileAssetSha256 = fileAssetSha256,
        fileAssetSizeBytes = fileAssetSizeBytes,
        fileAssetUploadedAt = fileAssetUploadedAt,
        coverAssetId = coverAssetId,
        coverAssetSha256 = coverAssetSha256,
        coverAssetSizeBytes = coverAssetSizeBytes,
        coverAssetUploadedAt = coverAssetUploadedAt,
        readingPercent = readingPercent.sanitizedReadingPercent(),
        rating = rating,
        createdAt = createdAt,
        updatedAt = updatedAt,
        lastReadAt = lastReadAt,
        lastLocator = lastLocator,
        startedReadingAt = startedReadingAt,
        finishedReadingAt = finishedReadingAt,
        totalReadingSeconds = totalReadingSeconds,
        customFontSizePercent = customFontSizePercent,
        customLineHeight = customLineHeight,
        customFontFamily = customFontFamily,
        customSideMarginPercent = customSideMarginPercent,
        readNextAddedAt = readNextAddedAt,
        readNextUpdatedAt = readNextUpdatedAt,
        readNextPinned = readNextPinned,
        readingDisposition = readingDisposition,
        dispositionReason = dispositionReason,
        dispositionUpdatedAt = dispositionUpdatedAt,
        goodreadsUrl = goodreadsUrl,
        goodreadsRating = goodreadsRating,
        goodreadsRatingsCount = goodreadsRatingsCount,
        originalPublicationYear = originalPublicationYear,
        customCoverPath = customCoverPath,
        goodreadsCoverPath = goodreadsCoverPath,
        // Kept when an audiobook was switched from a paper book, but an audiobook has no pages to show.
        pageCount = pageEstimate?.takeIf { it > 0 && bookFormat.tracksPages },
        physicalOwnership = ownership,
        borrowReturnAt = normalizedBorrowReturnAt,
        gutenbergId = gutenbergId,
        syncUuid = syncUuid,
        source = source,
        sourceMetadata = sourceMetadata,
    )
}

/** Alternate cover choices are local files, so a cloud rewrite must carry them over. */
private fun BookEntity.withCoverAlternatesFrom(existing: BookEntity): BookEntity = copy(
    customCoverPath = existing.customCoverPath,
    goodreadsCoverPath = existing.goodreadsCoverPath,
)

private fun BookEntity.withMergedGoodreadsFieldsFrom(existing: BookEntity): BookEntity = copy(
    goodreadsUrl = existing.goodreadsUrl.mergeRemoteOptional(goodreadsUrl, remoteIsNewer = updatedAt > existing.updatedAt),
    goodreadsRating = existing.goodreadsRating.mergeRemoteOptional(goodreadsRating, remoteIsNewer = updatedAt > existing.updatedAt),
    goodreadsRatingsCount = existing.goodreadsRatingsCount.mergeRemoteOptional(goodreadsRatingsCount, remoteIsNewer = updatedAt > existing.updatedAt),
    originalPublicationYear = existing.originalPublicationYear.mergeRemoteOptional(originalPublicationYear, remoteIsNewer = updatedAt > existing.updatedAt),
)

/** Older cloud snapshots do not have provenance, so a rewrite must not erase a locally known source id. */
private fun BookEntity.withMergedGutenbergIdFrom(existing: BookEntity): BookEntity = copy(
    gutenbergId = gutenbergId ?: existing.gutenbergId,
)

/** Cloud progress recorded before a local reading-stats reset ([resetAt]) mustn't bring the old stats back. */
private fun BookEntity.keepingResetProgress(existing: BookEntity, resetAt: Long?): BookEntity {
    if (resetAt == null || (lastReadAt ?: updatedAt) > resetAt) return this
    return copy(
        lastLocator = existing.lastLocator,
        readingPercent = existing.readingPercent,
        startedReadingAt = existing.startedReadingAt,
        finishedReadingAt = existing.finishedReadingAt,
        totalReadingSeconds = existing.totalReadingSeconds,
        lastReadAt = existing.lastReadAt,
    )
}

/**
 * "Read next" merges on its own version, not [BookEntity.updatedAt]: reading a book bumps updatedAt, and that
 * mustn't undo a queue change made on another device.
 */
internal data class ReadNextState(val addedAt: Long?, val updatedAt: Long?) {
    // Rows from before readNextUpdatedAt existed only know when they were queued.
    val version: Long get() = updatedAt ?: addedAt ?: 0L
}

internal fun ReadNextState.mergedWith(remote: ReadNextState): ReadNextState =
    if (remote.version > version) remote else this

private fun BookEntity.readNextState(): ReadNextState = ReadNextState(readNextAddedAt, readNextUpdatedAt)

private fun CloudBookRecord.readNextState(): ReadNextState = ReadNextState(readNextAddedAt, readNextUpdatedAt)

/**
 * A rating with a time set wins over one set earlier (or never stamped, from older app versions). When neither side
 * has a time, the catalog rule decides, as before ratings were stamped.
 */
internal fun mergedRating(existing: BookEntity, record: CloudBookRecord, applyRemoteCatalog: Boolean): Float {
    val local = existing.ratingUpdatedAt ?: 0L
    val remote = record.ratingUpdatedAt ?: 0L
    return when {
        remote > local -> record.rating.coerceIn(0f, 5f)
        local > 0L -> existing.rating
        applyRemoteCatalog -> record.rating.coerceIn(0f, 5f)
        else -> existing.rating
    }
}

private fun BookEntity.withMergedRatingFrom(existing: BookEntity): BookEntity =
    if ((existing.ratingUpdatedAt ?: 0L) > (ratingUpdatedAt ?: 0L)) {
        copy(rating = existing.rating, ratingUpdatedAt = existing.ratingUpdatedAt)
    } else {
        this
    }

private fun BookEntity.withMergedReadNextFrom(existing: BookEntity): BookEntity {
    val readNext = existing.readNextState().mergedWith(readNextState())
    return copy(readNextAddedAt = readNext.addedAt, readNextUpdatedAt = readNext.updatedAt, readNextPinned = if (readNextState().version > existing.readNextState().version) readNextPinned else existing.readNextPinned)
}

private fun CloudBookRecord.toCloudOnlyEntity(id: Long, coverPath: String?): BookEntity =
    BookEntity(
        id = id,
        syncId = syncId,
        title = title,
        author = author,
        series = series,
        seriesNumber = seriesNumber,
        description = description,
        tagsCsv = tagsCsv.normalizedBookTagsCsv(),
        coverPath = coverPath,
        filePath = "",
        // Nothing to download for a book read outside the app: it is complete as soon as it lands.
        fileAvailability = if (format.isOffline) BookFileAvailability.LOCAL.name else BookFileAvailability.CLOUD_ONLY.name,
        format = format.name,
        fileHash = fileHash,
        fileAssetId = assetId,
        fileAssetSha256 = assetSha256,
        fileAssetSizeBytes = assetSizeBytes,
        fileAssetUploadedAt = assetUploadedAt,
        coverAssetId = coverAssetId,
        coverAssetSha256 = coverAssetSha256,
        coverAssetSizeBytes = coverAssetSizeBytes,
        coverAssetUploadedAt = coverAssetUploadedAt,
        lastLocator = lastLocator,
        readingPercent = readingPercent.sanitizedReadingPercent(),
        rating = rating.coerceIn(0f, 5f),
        ratingUpdatedAt = ratingUpdatedAt,
        groupId = null,
        isDeleted = false,
        wordCount = wordCount,
        pageEstimate = pageEstimate,
        createdAt = createdAt,
        updatedAt = updatedAt,
        lastReadAt = lastReadAt,
        startedReadingAt = startedReadingAt,
        finishedReadingAt = finishedReadingAt,
        totalReadingSeconds = totalReadingSeconds.coerceAtLeast(0L),
        customFontSizePercent = customFontSizePercent,
        customLineHeight = customLineHeight,
        customFontFamily = customFontFamily,
        customSideMarginPercent = customSideMarginPercent,
        readNextAddedAt = readNextAddedAt,
        readNextUpdatedAt = readNextUpdatedAt,
        readNextPinned = readNextPinned,
        readingDisposition = readingDisposition,
        dispositionReason = dispositionReason,
        dispositionUpdatedAt = dispositionUpdatedAt,
        deletionUpdatedAt = deletionUpdatedAt,
        goodreadsUrl = goodreadsUrl,
        goodreadsRating = goodreadsRating?.coerceIn(0f, 5f),
        goodreadsRatingsCount = goodreadsRatingsCount,
        originalPublicationYear = originalPublicationYear,
        physicalOwnership = (physicalOwnership ?: PhysicalBookOwnership.OWNED).name
            .takeIf { format == BookFormat.PHYSICAL },
        borrowReturnAt = normalizeBorrowReturnAt(borrowReturnAt)
            .takeIf { format == BookFormat.PHYSICAL && physicalOwnership == PhysicalBookOwnership.BORROWED },
        gutenbergId = gutenbergId,
        syncUuid = homeLibrary?.syncUuid,
        source = homeLibrary?.let { BookSource.HOME_LIBRARY },
        sourceUpdatedAt = homeLibrary?.sourceUpdatedAt,
        sourceHasCover = homeLibrary?.sourceHasCover ?: false,
        sourceMetadata = homeLibrary?.sourceMetadata,
    )

/**
 * Whether [this] record carries a newer Home Library catalog than [existing]. A row without provenance (synced by an
 * older app version) takes any copy that has it; a record without provenance never overrides a mirrored row.
 */
private fun CloudBookRecord.hasNewerHomeLibraryCatalogThan(existing: BookEntity): Boolean {
    val origin = homeLibrary ?: return false
    if (existing.source != BookSource.HOME_LIBRARY) return true
    return (origin.sourceUpdatedAt ?: 0L) > (existing.sourceUpdatedAt ?: 0L)
}

/** Home Library's catalog fields and provenance from [record]; everything Vayana tracks itself stays. */
private fun BookEntity.withHomeLibraryCatalogFrom(record: CloudBookRecord): BookEntity {
    val origin = record.homeLibrary ?: return this
    return copy(
        format = record.format.name,
        fileHash = record.fileHash,
        pageEstimate = record.pageEstimate,
        physicalOwnership = physicalOwnership.takeIf { record.format == BookFormat.PHYSICAL }
            ?: PhysicalBookOwnership.OWNED.name.takeIf { record.format == BookFormat.PHYSICAL },
        borrowReturnAt = borrowReturnAt.takeIf { record.format == BookFormat.PHYSICAL },
        syncUuid = origin.syncUuid,
        source = BookSource.HOME_LIBRARY,
        sourceUpdatedAt = origin.sourceUpdatedAt,
        sourceHasCover = origin.sourceHasCover,
        sourceMetadata = origin.sourceMetadata,
    )
}

private fun CloudBookRecord.hasCoverAsset(): Boolean =
    coverAssetId != null &&
        coverAssetSha256 != null &&
        coverAssetSizeBytes != null &&
        coverAssetUploadedAt != null

private fun <T> T?.mergeRemoteOptional(remote: T?, remoteIsNewer: Boolean): T? =
    when {
        remote == null -> this
        this == null || remoteIsNewer -> remote
        else -> this
    }

internal fun Float.sanitizedReadingPercent(): Float =
    if (isFinite()) coerceIn(0f, 1f) else 0f

private const val MaxReadNextQueueBooks = 50
private const val RemoteProgressEventBufferCapacity = 32

/** A new, unread book row with its file on this device (none for a book read outside the app). */
private fun newLocalBookEntity(
    title: String,
    author: String?,
    format: BookFormat,
    filePath: String,
    fileHash: String,
    series: String? = null,
    seriesNumber: String? = null,
    description: String? = null,
    tagsCsv: String? = null,
    coverPath: String? = null,
    gutenbergId: Long? = null,
): BookEntity {
    val now = System.currentTimeMillis()
    return BookEntity(
        title = title,
        author = author,
        series = series,
        seriesNumber = seriesNumber,
        description = description,
        tagsCsv = tagsCsv,
        coverPath = coverPath,
        filePath = filePath,
        fileAvailability = BookFileAvailability.LOCAL.name,
        format = format.name,
        fileHash = fileHash,
        lastLocator = null,
        readingPercent = 0f,
        rating = 0f,
        groupId = null,
        isDeleted = false,
        wordCount = null,
        pageEstimate = null,
        createdAt = now,
        updatedAt = now,
        lastReadAt = null,
        startedReadingAt = null,
        finishedReadingAt = null,
        totalReadingSeconds = 0L,
        gutenbergId = gutenbergId,
    )
}

/** A book read outside the app has no reader position to sync, so its type, dates and pages ride with its metadata. */
private fun BookEntity.withOfflineReadingFrom(record: CloudBookRecord): BookEntity = copy(
    format = record.format.name,
    startedReadingAt = record.startedReadingAt,
    finishedReadingAt = record.finishedReadingAt,
    pageEstimate = record.pageEstimate,
    readingPercent = record.readingPercent.sanitizedReadingPercent(),
    physicalOwnership = when {
        record.format != BookFormat.PHYSICAL -> null
        record.physicalOwnership != null -> record.physicalOwnership.name
        else -> physicalOwnership
    },
    borrowReturnAt = when {
        record.format != BookFormat.PHYSICAL -> null
        record.physicalOwnership == PhysicalBookOwnership.BORROWED -> normalizeBorrowReturnAt(record.borrowReturnAt)
        record.physicalOwnership == PhysicalBookOwnership.OWNED -> null
        else -> borrowReturnAt
    },
)

private fun BookEntity.withMergedDispositionFrom(existing: BookEntity): BookEntity {
    if ((dispositionUpdatedAt ?: 0L) > (existing.dispositionUpdatedAt ?: 0L)) return this
    // A catalog edit from a stale device must not restore completion on a cloud-only reread.
    val preserveRestart = existing.readingDisposition == "READING" &&
        (lastReadAt ?: 0L) <= (existing.dispositionUpdatedAt ?: 0L)
    return copy(
        readingDisposition = existing.readingDisposition,
        dispositionReason = existing.dispositionReason,
        dispositionUpdatedAt = existing.dispositionUpdatedAt,
        lastLocator = if (preserveRestart) existing.lastLocator else lastLocator,
        readingPercent = if (preserveRestart) existing.readingPercent else readingPercent,
        startedReadingAt = if (preserveRestart) existing.startedReadingAt else startedReadingAt,
        finishedReadingAt = if (preserveRestart) existing.finishedReadingAt else finishedReadingAt,
        lastReadAt = if (preserveRestart) existing.lastReadAt else lastReadAt,
        totalReadingSeconds = if (preserveRestart) maxOf(totalReadingSeconds, existing.totalReadingSeconds) else totalReadingSeconds,
    )
}

/** A newer explicit Reading choice clears completion on every device, including locally downloaded ebooks. */
private fun BookEntity.withReadingRestartFrom(record: CloudBookRecord, existing: BookEntity): BookEntity {
    val restartAt = record.dispositionUpdatedAt ?: return this
    if (record.readingDisposition != "READING" || record.finishedReadingAt != null ||
        restartAt <= (existing.dispositionUpdatedAt ?: 0L) || restartAt < (existing.lastReadAt ?: 0L)) return this
    return copy(
        startedReadingAt = record.startedReadingAt,
        finishedReadingAt = null,
        readingPercent = record.readingPercent.sanitizedReadingPercent(),
        lastLocator = record.lastLocator,
        lastReadAt = record.lastReadAt ?: restartAt,
    )
}
