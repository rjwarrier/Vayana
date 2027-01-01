package com.vayana.core.database.repository

import com.vayana.core.database.model.ReadingSession
import com.vayana.core.database.model.PhysicalReadingSessionSummary
import com.vayana.core.database.model.ReadingSessionTiming
import com.vayana.core.database.model.countsTowardDailyTime
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map

data class CloudReadingSessionRecord(
    val syncId: String,
    val bookSyncId: String,
    val startedAt: Long,
    val endedAt: Long,
    val durationSeconds: Long,
    val startPage: Int? = null,
    val endPage: Int? = null,
    val activeIntervals: String? = null,
    val bookFileHash: String? = null,
    val deviceName: String? = null,
    val listenedSeconds: Long = 0L,
)

enum class ReadingSessionMergeResult {
    CREATED,
    UPDATED,
    SKIPPED,
}

interface ReadingSessionRepository {
    fun observeAll(): Flow<List<ReadingSession>>
    fun observePhysical(): Flow<List<ReadingSession>>
    fun observeForBook(bookId: Long): Flow<List<ReadingSession>>
    fun observePhysicalSummary(bookId: Long): Flow<PhysicalReadingSessionSummary>
    fun observeRecentPhysicalSessions(bookId: Long, limit: Int, forwardOnly: Boolean = false): Flow<List<ReadingSession>>

    /** Sessions (this device's and synced ones) started at or after [since], epoch millis. */
    fun observeSince(since: Long): Flow<List<ReadingSession>>

    /** Includes sessions that began before the window and continued into it. */
    fun observeOverlappingSince(since: Long): Flow<List<ReadingSession>>

    /** A compact history projection; avoids loading session text and book metadata for dashboard figures. */
    fun observeTimings(before: Long, includeKelvi: Boolean): Flow<List<ReadingSessionTiming>> = observeAll().map { rows ->
        rows.filter { it.startedAt < before && it.durationSeconds > 0 && it.countsTowardDailyTime(includeKelvi) }
            .map { ReadingSessionTiming(it.startedAt, it.endedAt, it.durationSeconds) }
    }

    /** Aggregate without loading or mapping the session rows. Same start-time boundary as [observeSince]. */
    fun observeSecondsSince(since: Long): Flow<Long>

    /** Records a finished session. Callers should drop sessions that never really started (0s). */
    suspend fun record(bookId: Long, startedAt: Long, endedAt: Long, durationSeconds: Long? = null)

    /** Saves cumulative active time atomically with the book total; older retries cannot reduce it. */
    suspend fun recordCheckpoint(bookId: Long, syncId: String, startedAt: Long, endedAt: Long, durationSeconds: Long, listenedSeconds: Long = 0L)

    /** Changes only a physical session's page range, preserving its time and duration. */
    suspend fun updatePages(syncId: String, startPage: Int, endPage: Int, pageCount: Int?): Boolean

    /** User deletion of an externally read book session: subtracts time and writes a sync tombstone. */
    suspend fun deletePhysicalSession(bookId: Long, syncId: String): Boolean

    /** User deletion of any reading session: subtracts its time and publishes a permanent sync tombstone. */
    suspend fun deleteSession(bookId: Long, syncId: String): Boolean

    suspend fun mergeCloudSession(record: CloudReadingSessionRecord): ReadingSessionMergeResult

    /** Removes one session, for a synced reading-stats reset. Returns how many rows went (0 or 1). */
    suspend fun deleteBySyncId(syncId: String): Int

    /** Records which device recorded each session (by syncId) where none is known yet; returns sessions named. */
    suspend fun fillDeviceNames(deviceNamesBySyncId: Map<String, String>): Int
}
