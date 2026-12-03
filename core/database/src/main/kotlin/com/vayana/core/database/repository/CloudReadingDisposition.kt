package com.vayana.core.database.repository

import com.vayana.core.database.entity.BookEntity

data class CloudReadingDisposition(
    val syncId: String,
    val fileHash: String,
    val disposition: String,
    val reason: String?,
    val updatedAt: Long,
    val startedReadingAt: Long?,
    val finishedReadingAt: Long?,
    val readingPercent: Float,
    val lastLocator: String?,
    val lastReadAt: Long?,
)

internal fun BookEntity.withSyncedReadingDisposition(state: CloudReadingDisposition): BookEntity {
    if (isDeleted || state.updatedAt <= (dispositionUpdatedAt ?: 0L) ||
        state.disposition !in setOf("ACTIVE", "READING", "PAUSED", "DNF", "NOT_READING") ||
        state.readingPercent !in 0f..1f) return this
    val applyStatusProgress = state.updatedAt >= (lastReadAt ?: 0L) &&
        ((state.disposition == "READING" && state.finishedReadingAt == null) || state.finishedReadingAt != null)
    return copy(
        readingDisposition = state.disposition,
        dispositionReason = state.reason?.trim()?.take(2000)?.takeIf { it.isNotBlank() },
        dispositionUpdatedAt = state.updatedAt,
        updatedAt = maxOf(updatedAt, state.updatedAt),
        startedReadingAt = if (applyStatusProgress) state.startedReadingAt else startedReadingAt,
        finishedReadingAt = if (applyStatusProgress) state.finishedReadingAt else finishedReadingAt,
        readingPercent = if (applyStatusProgress) state.readingPercent else readingPercent,
        lastLocator = if (applyStatusProgress) state.lastLocator else lastLocator,
        lastReadAt = if (applyStatusProgress) maxOf(state.lastReadAt ?: 0L, state.updatedAt) else lastReadAt,
    )
}
