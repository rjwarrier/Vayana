package com.vayana.feature.reminders

import java.time.Duration
import java.time.LocalTime
import java.time.ZonedDateTime

internal fun nextReminderDelay(hour: Int, now: ZonedDateTime): Duration {
    var next = now.with(LocalTime.of(hour, 0))
    if (!next.isAfter(now)) next = next.plusDays(1)
    return Duration.between(now, next)
}
