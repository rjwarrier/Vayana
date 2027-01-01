package com.vayana.core.kelvi

import androidx.room.withTransaction
import com.vayana.core.database.VayanaDatabase
import com.vayana.core.database.entity.BookEntity
import com.vayana.core.database.entity.ReadingSessionEntity
import com.vayana.core.database.entity.TombstoneEntity
import com.vayana.core.database.repository.LocalDeviceName
import com.vayana.core.database.repository.TombstoneEntityType
import com.vayana.core.database.repository.readingProgressResetTombstoneId
import java.io.File
import javax.inject.Inject

internal class KelviImporter @Inject constructor(
    private val database: VayanaDatabase,
    private val deviceName: LocalDeviceName,
) {
    suspend fun sessionCount(snapshot: KelviSnapshot): Int =
        database.readingSessionDao().countWithSyncIdPrefix(snapshot.sessionSyncIdPrefix)

    /**
     * Earlier versions stored Kelvi covers as absolute paths into the app's private files, which the library (which
     * resolves cover paths against its storage folder) could never show. [move] relocates each such file and returns its
     * new library path, or null when the file is gone.
     */
    suspend fun relocateCovers(directory: File, move: (File) -> String?) = database.withTransaction {
        val books = database.bookDao()
        books.findWithCoverIn(directory.absolutePath + File.separator).forEach { book ->
            val original = File(book.coverPath!!)
            val relocated = move(original)
            if (relocated != null) books.updateCover(book.id, relocated, book.updatedAt)
            else if (original.exists()) error("Could not migrate Kelvi cover; retaining original for retry")
            else books.updateCover(book.id, null, book.updatedAt)
        }
    }

    /**
     * Brings [snapshot] into the library. Kelvi books that are gone from it are removed (see [removeUnlistedBooks]), and
     * a book this removed earlier ([removedEarlier], by sync id) comes back when Kelvi lists it again.
     */
    suspend fun importSnapshot(
        snapshot: KelviSnapshot,
        covers: Map<String, String> = emptyMap(),
        localSources: Set<String> = setOf(snapshot.sourceId),
        removedEarlier: Set<String> = emptySet(),
    ): KelviImportChanges = database.withTransaction {
        val books = database.bookDao()
        val sessions = database.readingSessionDao()
        val tombstones = database.tombstoneDao()
        val grouped = snapshot.sessions.groupBy { it.getString("bookId") }
        val revived = mutableSetOf<String>()
        for (row in snapshot.books) {
            val key = row.getString("id")
            // Back in Kelvi after the sync removed it: lift the removal, and the book and its listening return.
            removedEarlier.filter { it.endsWith("-$key") }.forEach { syncId ->
                tombstones.deleteBySyncId(syncId)
                grouped[key].orEmpty().forEach { tombstones.deleteBySyncId(snapshot.sessionSyncId(it.getLong("id"))) }
                revived += syncId
            }
            if (tombstones.findBySyncId(snapshot.bookSyncId(key)) != null) continue
            val previous = books.findAnyBySyncId(snapshot.bookSyncId(key))
                ?: books.findKelviCopy(key)?.takeIf { tombstones.findBySyncId(it.syncId) == null }
            if (previous?.isDeleted == true || (previous?.sourceUpdatedAt ?: 0) > snapshot.exportedAt) continue
            // A copy found under an earlier Kelvi installation keeps its own sync id (other devices know it by it).
            val syncId = previous?.syncId ?: snapshot.bookSyncId(key)
            val resetAt = tombstones.findBySyncId(readingProgressResetTombstoneId(syncId))?.deletedAt ?: 0L
            val addedAt = row.getLong("addedAt").coerceAtLeast(1)
            var book = previous ?: BookEntity(
                syncId = syncId, title = row.getString("title"), author = row.nullableString("author"),
                series = row.nullableString("series"), seriesNumber = row.nullableString("seriesNumber"),
                description = null, coverPath = null, filePath = "", format = "AUDIOBOOK",
                fileHash = syncId, lastLocator = null, readingPercent = 0f, rating = 0f,
                groupId = null, isDeleted = false, wordCount = null, pageEstimate = null,
                createdAt = addedAt, updatedAt = addedAt, lastReadAt = null,
                source = "kelvi",
            )
            if (previous == null) book = book.copy(id = books.insert(book))
            var addedSeconds = 0L
            val imported = grouped[key].orEmpty().filter { it.getLong("startedAtMillis") > resetAt }
            for (session in imported) {
                val sessionId = snapshot.sessionSyncId(session.getLong("id"))
                if (tombstones.findBySyncId(sessionId) != null) continue
                val duration = session.getLong("listenedMillis") / 1000L
                if (duration <= 0) continue
                val old = sessions.findBySyncId(sessionId)
                val start = session.getLong("startedAtMillis")
                val end = session.getLong("endedAtMillis")
                if (old != null && (old.startedAt != start || old.bookId != book.id || duration < old.durationSeconds || end < old.endedAt)) continue
                if (old == null) {
                    sessions.insert(ReadingSessionEntity(
                        syncId = sessionId, bookId = book.id, startedAt = start, endedAt = end,
                        durationSeconds = duration, listenedSeconds = duration, deviceName = deviceName.value,
                    ))
                } else if (duration > old.durationSeconds || end > old.endedAt) {
                    sessions.update(old.copy(endedAt = end, durationSeconds = duration, listenedSeconds = duration))
                }
                addedSeconds += duration - (old?.durationSeconds ?: 0L)
            }
            val lastPlayed = row.getLong("lastPlayedAt").takeIf { it > resetAt }
            val completion = listOfNotNull(
                row.nullableLong("markedCompletedAt")?.takeIf { it > resetAt },
                imported.filter { it.getInt("reachedEnd") == 1 }.maxOfOrNull { it.getLong("endedAtMillis") },
            ).maxOrNull()
            val total = maxOf(book.totalReadingSeconds + addedSeconds, sessions.totalSecondsForBook(book.id))
            val position = row.getLong("positionMillis")
            val duration = row.getLong("durationMillis")
            val updated = book.copy(
                description = row.nullableString("description") ?: book.description,
                coverPath = if (book.coverPath != null && (book.coverPath == book.customCoverPath || book.coverPath == book.goodreadsCoverPath))
                    book.coverPath else covers[key] ?: book.coverPath?.takeUnless(::isDevicePath),
                title = row.getString("title"), author = row.nullableString("author"),
                series = row.nullableString("series"), seriesNumber = row.nullableString("seriesNumber"),
                readingPercent = if (lastPlayed == null) book.readingPercent else if (completion != null) 1f
                    else if (duration > 0) (position.toDouble() / duration).toFloat().coerceIn(0f, 1f) else 0f,
                totalReadingSeconds = total,
                startedReadingAt = book.startedReadingAt ?: imported.minOfOrNull { it.getLong("startedAtMillis") },
                finishedReadingAt = completion ?: book.finishedReadingAt,
                lastReadAt = listOfNotNull(book.lastReadAt, lastPlayed).maxOrNull(),
                sourceMetadata = row.toString(),
            )
            if (updated != book) books.update(updated.copy(
                sourceUpdatedAt = snapshot.exportedAt,
                updatedAt = maxOf(book.updatedAt, lastPlayed ?: addedAt),
            ))
            // Copies left by an earlier Kelvi installation keep their own listening history, but show the book as
            // Kelvi has it now.
            for (copy in books.findKelviCopies(key)) {
                if (copy.id == book.id) continue
                val refreshed = copy.copy(
                    title = updated.title, author = updated.author, series = updated.series,
                    seriesNumber = updated.seriesNumber, description = updated.description ?: copy.description,
                    coverPath = if (copy.coverPath != null && (copy.coverPath == copy.customCoverPath || copy.coverPath == copy.goodreadsCoverPath))
                        copy.coverPath else covers[key] ?: copy.coverPath?.takeUnless(::isDevicePath),
                )
                if (refreshed != copy) books.update(refreshed.copy(updatedAt = maxOf(copy.updatedAt, snapshot.exportedAt)))
            }
        }
        KelviImportChanges(removed = removeUnlistedBooks(snapshot, localSources), revived = revived)
    }

    /**
     * Audiobooks are large, so people remove them from Kelvi, mostly once finished. A finished book stays, with its
     * listening; one removed unfinished leaves the library and the statistics, on every device. Only books from this
     * phone's Kelvi ([localSources]) are touched: a Kelvi on another device lists its own books.
     */
    private suspend fun removeUnlistedBooks(snapshot: KelviSnapshot, localSources: Set<String>): List<String> {
        // An empty list is more likely a Kelvi fault than every book removed at once.
        if (snapshot.books.isEmpty()) return emptyList()
        val books = database.bookDao()
        val sessions = database.readingSessionDao()
        val tombstones = database.tombstoneDao()
        val listed = snapshot.books.mapTo(mutableSetOf()) { it.getString("id") }
        val now = maxOf(System.currentTimeMillis(), snapshot.exportedAt)
        val removed = mutableListOf<String>()
        for (book in books.findLiveKelviBooks()) {
            val source = localSources.firstOrNull { book.syncId.startsWith("kelvi-$it-") } ?: continue
            if (book.syncId.removePrefix("kelvi-$source-") in listed) continue
            if (book.finishedReadingAt != null || book.readingPercent >= 1f) continue
            sessions.syncIdsForBook(book.id).forEach {
                tombstones.upsert(TombstoneEntity(syncId = it, entityType = TombstoneEntityType.READING_SESSION.value, deletedAt = now))
            }
            sessions.deleteForBook(book.id)
            tombstones.upsert(TombstoneEntity(syncId = book.syncId, entityType = TombstoneEntityType.BOOK.value, deletedAt = now))
            books.deleteById(book.id)
            removed += book.syncId
        }
        return removed
    }
}

/** Sync ids of books [KelviImporter.importSnapshot] removed because Kelvi dropped them, and of ones it brought back. */
internal data class KelviImportChanges(val removed: List<String> = emptyList(), val revived: Set<String> = emptySet())

/** Library paths are relative to its storage folder; earlier versions stored Kelvi covers as full device paths. */
private fun isDevicePath(path: String): Boolean = path.startsWith("/")
