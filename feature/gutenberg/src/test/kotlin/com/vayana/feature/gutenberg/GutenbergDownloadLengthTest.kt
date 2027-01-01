package com.vayana.feature.gutenberg

import java.io.IOException
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertTrue
import kotlin.test.assertNull

class GutenbergDownloadLengthTest {
    @Test fun aRejectedResumeRestartsOnceWithoutARangeHeader() {
        val request = GutenbergRangeRequest(136759)
        assertFalse(request.restartAfter(200))
        assertEquals(136759L, request.start)
        assertTrue(request.restartAfter(416))
        assertNull(request.start)
        assertFalse(request.restartAfter(416))
        assertFalse(GutenbergRangeRequest(null).restartAfter(416))
    }
    @Test fun responseLengthWinsOverAnOutdatedCatalogue() {
        assertEquals(GutenbergDownloadLength(0, 136759), GutenbergDownloadLength.fromResponse(null, 200, 136759, null))
    }
    @Test fun resumedLengthComesFromTheServer() {
        assertEquals(GutenbergDownloadLength(100, 136759),
            GutenbergDownloadLength.fromResponse(100, 206, 136659, "bytes 100-136758/136759"))
    }
    @Test fun ignoredRangeStartsAReplacementDownload() {
        assertEquals(GutenbergDownloadLength(0, 200), GutenbergDownloadLength.fromResponse(100, 200, 200, null))
    }
    @Test fun missingLengthRemainsUnknownNotTheCatalogueHint() {
        assertEquals(GutenbergDownloadLength(0, null), GutenbergDownloadLength.fromResponse(null, 200, -1, null))
    }
    @Test fun mismatchedOrTruncatedRangesAreRejected() {
        for (range in listOf(null, "bytes 50-199/200", "bytes 100-198/200", "bytes 100-200/200")) {
            assertFailsWith<IOException> { GutenbergDownloadLength.fromResponse(100, 206, 100, range) }
        }
        assertFailsWith<IOException> { GutenbergDownloadLength.fromResponse(100, 206, 99, "bytes 100-199/200") }
    }
}
