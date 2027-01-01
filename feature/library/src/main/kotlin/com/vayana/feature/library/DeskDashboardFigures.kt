package com.vayana.feature.library

import com.vayana.core.database.model.ReadingSessionTiming
import java.time.DayOfWeek
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.temporal.TemporalAdjusters

internal data class DeskSessionFigures(val lastSessionSeconds: Long?, val streakDays: Int)

/** Same one-minute/session streak rule as Statistics, including the grace period before reading today. */
internal fun deskSessionFigures(timings: List<ReadingSessionTiming>, today: LocalDate, zone: ZoneId): DeskSessionFigures {
    val end = today.plusDays(1).atStartOfDay(zone).toInstant().toEpochMilli()
    val valid = timings.filter { it.durationSeconds > 0 && it.endedAt > it.startedAt && it.endedAt <= end }
    val days = valid.asSequence().filter { it.durationSeconds >= 60 }
        .map { Instant.ofEpochMilli(it.startedAt).atZone(zone).toLocalDate() }.toHashSet()
    var probe = if (today in days) today else today.minusDays(1)
    var streak = 0
    while (days.remove(probe)) {
        streak++
        probe = probe.minusDays(1)
    }
    val last = valid.maxWithOrNull(compareBy<ReadingSessionTiming> { it.endedAt }.thenBy { it.startedAt })
    return DeskSessionFigures(last?.durationSeconds, streak)
}

internal data class DeskDashboardFigures(
    val weekSeconds: Long? = null,
    val lastSessionSeconds: Long? = null,
    val streakDays: Int? = null,
)

internal fun deskDashboardFigures(week: List<DeskReadingDay>, sessions: DeskSessionFigures?,
    today: LocalDate, firstDayOfWeek: DayOfWeek): DeskDashboardFigures {
    val start = today.with(TemporalAdjusters.previousOrSame(firstDayOfWeek))
    val weekSeconds = week.takeIf { it.isNotEmpty() }?.asSequence()
        ?.filter { !it.date.isBefore(start) && !it.date.isAfter(today) }?.sumOf { it.seconds }
    return DeskDashboardFigures(weekSeconds, sessions?.lastSessionSeconds, sessions?.streakDays)
}
