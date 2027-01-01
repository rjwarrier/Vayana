package com.vayana.feature.library

import com.vayana.core.database.model.ReadingSession
import java.time.LocalDate
import java.time.ZoneId
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class DeskReadingWeekTest {
    @Test fun deviceScopeUsesTheSyncNameAndKeepsUnknownReadingOnlyInAllDevices() {
        val start = midnight(today)
        val rows = listOf(
            session(start, start + 60_000, 60).copy(deviceName = "Phone"),
            session(start, start + 120_000, 120).copy(deviceName = " Phone "),
            session(start, start + 180_000, 180).copy(deviceName = "Kindle"),
            session(start, start + 240_000, 240).copy(deviceName = null),
            session(start, start + 300_000, 300).copy(deviceName = "  "),
            session(start, start + 360_000, 360).copy(deviceName = "phone"),
        )
        val weeks = deskReadingWeeks(rows, today, zone, true, " Phone ")
        assertEquals(deskReadingWeek(rows, today, zone), weeks.allDevices)
        assertEquals(180L, weeks.thisDevice.last().seconds)
        assertEquals(540L, weeks.unassigned.last().seconds)
        assertTrue(deskReadingWeeks(rows, today, zone, true, " ").thisDevice.all { it.seconds == 0L })
        assertTrue(deskReadingWeeks(rows, today, zone, true, "New name").thisDevice.all { it.seconds == 0L })
    }

    @Test fun scopedWeeksPreserveMidnightPausesAndKelviSourceTotals() {
        val midnight = midnight(today)
        val intervals = "${midnight - 120_000}:${midnight + 60_000},${midnight + 180_000}:${midnight + 300_000}"
        val local = session(midnight - 300_000, midnight + 300_000, 300, intervals).copy(deviceName = "Phone")
        val localKelvi = session(midnight, midnight + 120_000, 120).copy(deviceName = "Phone", syncId = "kelvi-1")
        val remoteKelvi = localKelvi.copy(deviceName = "Kindle", syncId = "kelvi-2")
        val unknownKelvi = localKelvi.copy(deviceName = null, syncId = "kelvi-3")
        val rows = listOf(local, localKelvi, remoteKelvi, unknownKelvi)
        val weeks = deskReadingWeeks(rows, today, zone, false, "Phone")
        assertEquals(120L, weeks.thisDevice[5].seconds)
        assertEquals(180L, weeks.thisDevice.last().seconds)
        assertEquals(120L, weeks.thisDevice.last().kelviSeconds)
        assertEquals(360L, weeks.allDevices.last().kelviSeconds)
        assertEquals(0L, weeks.unassigned.last().seconds)
        assertEquals(120L, weeks.unassigned.last().kelviSeconds)
        assertEquals(300L, deskReadingWeeks(rows, today, zone, true, "Phone").thisDevice.last().seconds)
    }

    @Test fun sourceTotalsCombineVayanaReadingAndListeningAndKeepKelviSeparate() {
        val start = midnight(today)
        val reading = session(start, start + 60_000, 60).copy(syncId = "reader")
        val listening = session(start + 60_000, start + 180_000, 120).copy(syncId = "reader-tts", listenedSeconds = 120)
        val kelvi = session(start + 180_000, start + 420_000, 240).copy(syncId = "kelvi-source-session-1", listenedSeconds = 240)
        val excluded = deskReadingWeek(listOf(reading, listening, kelvi), today, zone, includeKelvi = false).last()
        val included = deskReadingWeek(listOf(reading, listening, kelvi), today, zone, includeKelvi = true).last()
        assertEquals(3, excluded.vayanaMinutes)
        assertEquals(4, excluded.kelviMinutes)
        assertEquals(3, excluded.minutes)
        assertEquals(7, included.minutes)
        assertEquals(included.vayanaMinutes, excluded.vayanaMinutes)
        assertEquals(included.kelviMinutes, excluded.kelviMinutes)
    }
    @Test fun kelviTimeCanBeExcludedWithoutRemovingSessionsOrOtherListening() {
        val start = midnight(today)
        val kelvi = session(start - 60_000, start + 120_000, 180).copy(syncId = "kelvi-other-device-session-7", listenedSeconds = 180)
        val reader = session(start + 180_000, start + 240_000, 60).copy(syncId = "reader", listenedSeconds = 60)
        val rows = listOf(kelvi, reader)
        val included = deskReadingWeek(rows, today, zone)
        val excluded = deskReadingWeek(rows, today, zone, includeKelvi = false)
        assertEquals(180L, included.last().seconds)
        assertEquals(60L, included[5].seconds)
        assertEquals(60L, excluded.last().seconds)
        assertEquals(0L, excluded[5].seconds)
        // Source rows stay visible even when Kelvi does not contribute to the goal total.
        assertEquals(60L, excluded.last().vayanaSeconds)
        assertEquals(120L, excluded.last().kelviSeconds)
        assertEquals(60L, excluded[5].kelviSeconds)
        assertEquals(included.map { it.vayanaSeconds }, excluded.map { it.vayanaSeconds })
        assertEquals(included.map { it.kelviSeconds }, excluded.map { it.kelviSeconds })
        assertEquals(2, rows.size)
        assertEquals(included, deskReadingWeek(rows, today, zone, includeKelvi = true))
    }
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
