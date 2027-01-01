package com.vayana.feature.opds

import java.io.IOException
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith

class OpdsDownloadLengthTest {
    @Test fun currentResponseWinsOverAnOutdatedCatalogue() {
        val length = OpdsDownloadLength(136759, 136756)
        assertEquals(136759L, length.progressTotal)
        length.verify(136759)
    }
    @Test fun oversizedCatalogueHintDoesNotRejectASmallResponse() {
        val length = OpdsDownloadLength(100, Long.MAX_VALUE)
        assertEquals(100L, length.expected)
        length.verify(100)
    }
    @Test fun shortAndOversizedResponsesAreRejected() {
        val length = OpdsDownloadLength(100, 90)
        assertFailsWith<IOException> { length.verify(99) }
        assertFailsWith<IOException> { length.verify(101) }
    }
    @Test fun unknownResponseLengthDoesNotMakeTheFeedAuthoritative() {
        val length = OpdsDownloadLength(-1, 90)
        assertEquals(90L, length.progressTotal)
        length.verify(100)
    }
    @Test fun emptyResponsesAreRejectedEvenWithoutALength() {
        assertFailsWith<IOException> { OpdsDownloadLength(-1, null).verify(0) }
    }
}
