package com.vayana.feature.library

import com.vayana.core.database.model.ReadingSessionTiming
import java.time.DayOfWeek
import java.time.LocalDate
import java.time.ZoneId
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

class DeskDashboardFiguresTest {
    private val today = LocalDate.of(2027, 1, 3) // Sunday, at a year boundary.
    private val zone = ZoneId.of("Asia/Kolkata")
    private fun timing(date: LocalDate, seconds: Long = 600): ReadingSessionTiming {
        val start = date.atTime(12, 0).atZone(zone).toInstant().toEpochMilli()
        return ReadingSessionTiming(start, start + seconds * 1000, seconds)
    }

    @Test fun longStreakIsNotLimitedToTheSevenDayChart() {
        val timings = (0L..39L).map { timing(today.minusDays(it)) }
        assertEquals(40, deskSessionFigures(timings, today, zone).streakDays)
    }

    @Test fun unreadTodayKeepsYesterdaysStreakButAMissingYesterdayBreaksIt() {
        val timings = (1L..4L).map { timing(today.minusDays(it)) }
        assertEquals(4, deskSessionFigures(timings, today, zone).streakDays)
        assertEquals(0, deskSessionFigures(timings.drop(1), today, zone).streakDays)
    }

    @Test fun shortSessionsDoNotInflateTheStreakAndDaysAreNotCountedTwice() {
        val timings = listOf(timing(today, 59), timing(today.minusDays(1)), timing(today.minusDays(1), 120))
        assertEquals(1, deskSessionFigures(timings, today, zone).streakDays)
        assertEquals(60L, deskSessionFigures(timings + timing(today, 60), today, zone).lastSessionSeconds)
    }

    @Test fun lastSessionUsesEndTimeAndDoesNotDisappearAfterAWeek() {
        val old = timing(today.minusDays(30), 1500)
        val evenOlder = timing(today.minusDays(31), 3000)
        assertEquals(1500L, deskSessionFigures(listOf(old, evenOlder), today, zone).lastSessionSeconds)
        assertEquals(3000L, deskSessionFigures(listOf(old, evenOlder.copy(endedAt = old.endedAt + 1)), today, zone).lastSessionSeconds)
    }

    @Test fun emptyAndInvalidHistoryDoesNotInventASessionOrStreak() {
        val valid = timing(today)
        val rows = listOf(timing(today.plusDays(1)), valid.copy(endedAt = valid.startedAt), valid.copy(durationSeconds = 0))
        assertEquals(DeskSessionFigures(null, 0), deskSessionFigures(rows, today, zone))
        assertEquals(DeskSessionFigures(null, 0), deskSessionFigures(emptyList(), today, zone))
    }

    @Test fun weekFollowsTheSelectedWeekStartAndRoundsOnlyTheCombinedTime() {
        val week = (6L downTo 0L).map { DeskReadingDay(today.minusDays(it), 59) }
        assertEquals(59L, deskDashboardFigures(week, null, today, DayOfWeek.SUNDAY).weekSeconds)
        assertEquals(7 * 59L, deskDashboardFigures(week, null, today, DayOfWeek.MONDAY).weekSeconds)
        assertNull(deskDashboardFigures(week, null, today, DayOfWeek.MONDAY).streakDays)
    }

    @Test fun localCalendarDaysWorkAcrossTheDstChange() {
        val zone = ZoneId.of("America/New_York")
        val date = LocalDate.of(2026, 11, 2)
        val rows = (0L..2L).map { offset ->
            val start = date.minusDays(offset).atStartOfDay(zone).toInstant().toEpochMilli()
            ReadingSessionTiming(start, start + 60_000, 60)
        }
        assertEquals(3, deskSessionFigures(rows, date, zone).streakDays)
    }
}
