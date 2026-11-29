package com.vayana.feature.library

import com.vayana.core.database.model.ReadingSession
import java.time.LocalDate
import java.time.ZoneId
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class DeskReadingWeekTest {
    private val zone = ZoneId.of("Asia/Kolkata")
    private val today = LocalDate.of(2026, 11, 29)
    private fun midnight(date: LocalDate, zone: ZoneId = this.zone) = date.atStartOfDay(zone).toInstant().toEpochMilli()
    private fun session(start: Long, end: Long, seconds: Long, intervals: String? = null) =
        ReadingSession(1, "session", 1, start, end, seconds, activeIntervals = intervals)

    @Test fun emptyDaysAreIncludedAndOrderedAcrossYearBoundary() {
        val end = LocalDate.of(2027, 1, 2)
        val week = deskReadingWeek(emptyList(), end, zone)
        assertEquals((6L downTo 0L).map { end.minusDays(it) }, week.map { it.date })
        assertTrue(week.all { it.seconds == 0L })
    }

    @Test fun midnightSessionIsSplitBetweenDays() {
        val midnight = midnight(today)
        val week = deskReadingWeek(listOf(session(midnight - 300_000, midnight + 300_000, 600)), today, zone)
        assertEquals(listOf(0L, 0L, 0L, 0L, 0L, 300L, 300L), week.map { it.seconds })
        assertEquals(5, week.last().minutes)
    }

    @Test fun pausedIntervalsDoNotCountAsReadingAcrossMidnight() {
        val midnight = midnight(today)
        val intervals = "${midnight - 120_000}:${midnight + 60_000},${midnight + 180_000}:${midnight + 300_000}"
        val week = deskReadingWeek(listOf(session(midnight - 300_000, midnight + 300_000, 300, intervals)), today, zone)
        assertEquals(120L, week[5].seconds)
        assertEquals(180L, week[6].seconds)
        assertEquals(300L, week.sumOf { it.seconds })
    }

    @Test fun weekWindowClipsOldAndFutureSessions() {
        val first = midnight(today.minusDays(6))
        val end = midnight(today.plusDays(1))
        val rows = listOf(session(first - 120_000, first + 60_000, 180), session(end, end + 120_000, 120))
        val week = deskReadingWeek(rows, today, zone)
        assertEquals(60L, week.sumOf { it.seconds })
        assertEquals(60L, week.first().seconds)
    }

    @Test fun daylightSavingDayUsesLocalMidnightsRatherThan24Hours() {
        val zone = ZoneId.of("America/New_York")
        val date = LocalDate.of(2026, 11, 1)
        val start = midnight(date, zone)
        val end = midnight(date.plusDays(1), zone)
        val week = deskReadingWeek(listOf(session(start, end, (end - start) / 1000)), date, zone)
        assertEquals(25 * 3600L, week.last().seconds)
        assertEquals(25 * 60, week.last().minutes)
    }
}
