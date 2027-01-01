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

internal data class DeskReadingWeeks(
    val allDevices: List<DeskReadingDay>,
    val thisDevice: List<DeskReadingDay>,
    val unassigned: List<DeskReadingDay>,
)

/** Device names are the identity shared by the Android and companion sync records. */
internal fun deskReadingWeeks(sessions: List<ReadingSession>, today: LocalDate, zone: ZoneId,
    includeKelvi: Boolean, deviceName: String): DeskReadingWeeks {
    val currentName = deviceName.trim().takeIf { it.isNotEmpty() }
    val local = sessions.filter { currentName != null && it.deviceName?.trim() == currentName }
    val unassigned = sessions.filter { it.deviceName.isNullOrBlank() }
    return DeskReadingWeeks(
        deskReadingWeek(sessions, today, zone, includeKelvi),
        deskReadingWeek(local, today, zone, includeKelvi),
        deskReadingWeek(unassigned, today, zone, includeKelvi),
    )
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
