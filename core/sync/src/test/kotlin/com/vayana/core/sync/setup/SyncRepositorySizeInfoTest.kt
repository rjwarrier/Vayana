package com.vayana.core.sync.setup

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class SyncRepositorySizeInfoTest {
    @Test
    fun warnsPastOneGigabyteAndFlagsTheLastFifth() {
        val today = SyncRepositorySizeInfo(760_832) // 743 MB
        assertFalse(today.tooBig)
        assertFalse(today.nearlyTooBig)
        assertEquals(760_832L * 1024, today.bytes)

        assertTrue(SyncRepositorySizeInfo(900L * 1024).nearlyTooBig)
        assertFalse(SyncRepositorySizeInfo(900L * 1024).tooBig)
        assertFalse(SyncRepositorySizeInfo(999_999).tooBig)
        assertTrue(SyncRepositorySizeInfo(1_000_000).tooBig)
    }
}
