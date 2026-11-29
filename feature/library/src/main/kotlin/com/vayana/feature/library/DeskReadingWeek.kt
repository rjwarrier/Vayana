package com.vayana.feature.library

import com.vayana.core.database.model.ReadingSession
import com.vayana.core.wear.WearDailyProgress
import java.time.LocalDate
import java.time.ZoneId

internal data class DeskReadingDay(val date: LocalDate, val seconds: Long) {
    val minutes: Int get() = (seconds / 60).coerceAtMost(Int.MAX_VALUE.toLong()).toInt()
}

/** Seven local calendar days, including today; split midnight sessions and exclude paused intervals. */
internal fun deskReadingWeek(sessions: List<ReadingSession>, today: LocalDate, zone: ZoneId): List<DeskReadingDay> =
    (6L downTo 0L).map { offset ->
        val date = today.minusDays(offset)
        val start = date.atStartOfDay(zone).toInstant().toEpochMilli()
        val end = date.plusDays(1).atStartOfDay(zone).toInstant().toEpochMilli()
        DeskReadingDay(date, sessions.sumOf {
            WearDailyProgress.clippedSeconds(it.startedAt, it.endedAt, it.durationSeconds, it.activeIntervals, start, end)
        })
    }
