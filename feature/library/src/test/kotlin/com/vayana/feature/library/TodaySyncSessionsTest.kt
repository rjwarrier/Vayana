package com.vayana.feature.library

import com.vayana.core.database.model.ReadingSession
import com.vayana.core.database.model.isKelviSession
import java.time.LocalDate
import java.time.ZoneId
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class TodaySyncSessionsTest {
    @Test fun kelviOriginSurvivesSyncAndDoesNotDependOnDeviceName() {
        val kelvi = session("kelvi-source-id-session-42", 1000, device = "Pixel 9 Pro XL")
        assertTrue(kelvi.isKelviSession)
        assertTrue(kelvi.copy(deviceName = null).isKelviSession)
        assertFalse(kelvi.copy(syncId = "reader-session", deviceName = "Kelvi phone").isKelviSession)
        val date = LocalDate.of(2026, 12, 15)
        val zone = ZoneId.of("Asia/Kolkata")
        val today = kelvi.copy(startedAt = date.atStartOfDay(zone).toInstant().toEpochMilli())
        assertEquals(listOf(today), todaySessionRows(listOf(today), date, zone))
    }
    @Test fun confirmationSuppressionAppliesOnlyToTheSavedCalendarDay() {
        val today = LocalDate.of(2026, 12, 31)
        assertTrue(shouldConfirmSessionDeletion("", today))
        assertTrue(shouldConfirmSessionDeletion("invalid", today))
        assertFalse(shouldConfirmSessionDeletion(today.toString(), today))
        assertTrue(shouldConfirmSessionDeletion(today.toString(), today.plusDays(1)))
        assertTrue(shouldConfirmSessionDeletion(today.toString(), today.minusDays(1)))
    }
    private fun session(id: String, start: Long, seconds: Long = 90, device: String? = null) =
        ReadingSession(1, id, 1, start, start + seconds * 1000, seconds, deviceName = device)

    @Test fun localDayExcludesPreviousAndNextDayAndOrdersDevicesTogether() {
        val date = LocalDate.of(2026, 12, 15)
        val zone = ZoneId.of("Asia/Kolkata")
        val start = date.atStartOfDay(zone).toInstant().toEpochMilli()
        val end = date.plusDays(1).atStartOfDay(zone).toInstant().toEpochMilli()
        val kindle = session("kindle", start + 60_000, device = "Kindle")
        val pad = session("pad", start, device = "OnePlus Pad")
        val rows = todaySessionRows(listOf(kindle, session("yesterday", start - 1),
            session("tomorrow", end), session("empty", start, 0), pad), date, zone)
        assertEquals(listOf(pad, kindle), rows)
        assertEquals(90L, rows.last().durationSeconds)
    }

    @Test fun daylightSavingDayIncludesBothRepeatedHoursAndUsesStableTieOrder() {
        val date = LocalDate.of(2026, 11, 1)
        val zone = ZoneId.of("America/New_York")
        val start = date.atStartOfDay(zone).toInstant().toEpochMilli()
        val end = date.plusDays(1).atStartOfDay(zone).toInstant().toEpochMilli()
        val rows = todaySessionRows(listOf(session("b", start), session("last", end - 1),
            session("next", end), session("a", start)), date, zone)
        assertEquals(listOf("a", "b", "last"), rows.map { it.syncId })
    }
}
