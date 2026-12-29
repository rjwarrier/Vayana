package com.vayana.reader.web

import org.junit.jupiter.api.Test
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue

class WebViewCompatibilityTest {
    @Test fun rejectsEnginesThatCannotParseTheReader() {
        assertFalse(supportsReaderWebView("61.0.3163.98"))
        assertFalse(supportsReaderWebView("112.0.0.0"))
    }
    @Test fun acceptsTheReviewedOlderEngineAndCurrentEngines() {
        assertTrue(supportsReaderWebView("113.0.5672.0"))
        assertTrue(supportsReaderWebView("162.0.0.0"))
    }
    @Test fun unknownProviderVersionDoesNotPreventTryingToRead() {
        assertTrue(supportsReaderWebView(null))
        assertTrue(supportsReaderWebView("custom"))
    }
}
