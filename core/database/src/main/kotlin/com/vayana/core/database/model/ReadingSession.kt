package com.vayana.core.database.model

/** A small projection for the physical timer; history rows are loaded only on demand. */
data class PhysicalReadingSessionSummary(val sessionCount: Long = 0, val totalSeconds: Long = 0) {
    val averageSeconds: Long get() = if (sessionCount > 0) totalSeconds / sessionCount else 0
}

/** Only the timing columns needed for dashboard streaks and the most recent session. */
data class ReadingSessionTiming(val startedAt: Long, val endedAt: Long, val durationSeconds: Long)

data class ReadingSession(
    val id: Long,
    val syncId: String,
    val bookId: Long,
    val startedAt: Long,
    val endedAt: Long,
    val durationSeconds: Long,
    val startPage: Int? = null,
    val endPage: Int? = null,
    val activeIntervals: String? = null,
    val deviceName: String? = null,
    val listenedSeconds: Long = 0L,
)

/** Kelvi's importer reserves this prefix; it survives backups and cross-device sync. */
val ReadingSession.isKelviSession: Boolean get() = syncId.startsWith("kelvi-")

fun ReadingSession.countsTowardDailyTime(includeKelvi: Boolean): Boolean = includeKelvi || !isKelviSession
