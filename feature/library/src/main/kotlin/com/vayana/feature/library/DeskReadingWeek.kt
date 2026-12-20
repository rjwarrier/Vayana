package com.vayana.feature.library

import com.vayana.core.database.model.ReadingSession
import com.vayana.core.database.model.isKelviSession
import com.vayana.core.wear.WearDailyProgress
import java.time.LocalDate
import java.time.ZoneId

internal data class DeskReadingDay(val date: LocalDate, val seconds: Long,
    val vayanaSeconds: Long = seconds, val kelviSeconds: Long = 0L) {
    val minutes: Int get() = (seconds / 60).coerceAtMost(Int.MAX_VALUE.toLong()).toInt()
    val vayanaMinutes: Int get() = (vayanaSeconds / 60).coerceAtMost(Int.MAX_VALUE.toLong()).toInt()
    val kelviMinutes: Int get() = (kelviSeconds / 60).coerceAtMost(Int.MAX_VALUE.toLong()).toInt()
}

/** Seven local calendar days, including today; split midnight sessions and exclude paused intervals. */
internal fun deskReadingWeek(sessions: List<ReadingSession>, today: LocalDate, zone: ZoneId,
    includeKelvi: Boolean = true): List<DeskReadingDay> {
    return (6L downTo 0L).map { offset ->
        val date = today.minusDays(offset)
        val start = date.atStartOfDay(zone).toInstant().toEpochMilli()
        val end = date.plusDays(1).atStartOfDay(zone).toInstant().toEpochMilli()
        var vayanaSeconds = 0L
        var kelviSeconds = 0L
        for (session in sessions) {
            val seconds = WearDailyProgress.clippedSeconds(session.startedAt, session.endedAt, session.durationSeconds,
                session.activeIntervals, start, end)
            if (session.isKelviSession) kelviSeconds += seconds else vayanaSeconds += seconds
        }
        DeskReadingDay(date, vayanaSeconds + if (includeKelvi) kelviSeconds else 0L, vayanaSeconds, kelviSeconds)
    }
}
