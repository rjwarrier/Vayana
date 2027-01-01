package com.vayana.feature.reminders

import java.time.ZonedDateTime
import kotlin.test.Test
import kotlin.test.assertEquals

class ReminderTimeTest {
    @Test fun changedHourIsAnchoredToNow() {
        assertEquals(6L, nextReminderDelay(20, ZonedDateTime.parse("2026-12-29T14:00:00Z")).toHours())
    }
    @Test fun springClockChangeKeepsTheLocalHour() {
        assertEquals(22L, nextReminderDelay(9, ZonedDateTime.parse("2026-03-07T10:00:00-05:00[America/New_York]")).toHours())
    }
    @Test fun autumnClockChangeKeepsTheLocalHour() {
        assertEquals(24L, nextReminderDelay(9, ZonedDateTime.parse("2026-10-31T10:00:00-04:00[America/New_York]")).toHours())
    }
}
