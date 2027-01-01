package com.vayana.feature.library

import javax.crypto.AEADBadTagException
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertTrue
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking

class DownloadCoversConcurrentlyTest {
    @Test fun countsCompletedTransfersWithBoundedConcurrency() = runBlocking {
        var active = 0
        var peak = 0
        val count = downloadCoversConcurrently((1..12).toList(), 3) {
            active++
            peak = maxOf(peak, active)
            try { delay(1); 1 } finally { active-- }
        }
        assertEquals(12, count)
        assertTrue(peak in 2..3)
        assertEquals(0, active)
    }
    @Test fun rejectedPassphraseFailsTheBatchInsteadOfReportingSuccess() = runBlocking<Unit> {
        assertFailsWith<AEADBadTagException> {
            downloadCoversConcurrently(listOf(1, 2, 3), 2) { id ->
                if (id == 2) throw AEADBadTagException("Tag mismatch")
                delay(5)
                1
            }
        }
    }
}
