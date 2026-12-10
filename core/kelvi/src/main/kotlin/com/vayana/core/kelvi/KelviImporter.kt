package com.vayana.core.kelvi

import androidx.room.withTransaction
import com.vayana.core.database.VayanaDatabase
import com.vayana.core.database.entity.BookEntity
import com.vayana.core.database.entity.ReadingSessionEntity
import com.vayana.core.database.repository.LocalDeviceName
import com.vayana.core.database.repository.readingProgressResetTombstoneId
import javax.inject.Inject

internal class KelviImporter @Inject constructor(
    private val database: VayanaDatabase,
    private val deviceName: LocalDeviceName,
) {
    suspend fun sessionCount(snapshot: KelviSnapshot): Int =
        database.readingSessionDao().countWithSyncIdPrefix(snapshot.sessionSyncIdPrefix)

    suspend fun importSnapshot(snapshot: KelviSnapshot, covers: Map<String, String> = emptyMap()) = database.withTransaction {
        val books = database.bookDao()
        val sessions = database.readingSessionDao()
        val tombstones = database.tombstoneDao()
        val grouped = snapshot.sessions.groupBy { it.getString("bookId") }
        for (row in snapshot.books) {
            val key = row.getString("id")
            val syncId = snapshot.bookSyncId(key)
            if (tombstones.findBySyncId(syncId) != null) continue
            val previous = books.findAnyBySyncId(syncId)
            if (previous?.isDeleted == true || (previous?.sourceUpdatedAt ?: 0) > snapshot.exportedAt) continue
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
                    book.coverPath else covers[key] ?: book.coverPath,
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
        }
    }
}
