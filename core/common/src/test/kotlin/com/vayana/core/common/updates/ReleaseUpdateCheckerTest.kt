package com.vayana.core.common.updates

import kotlin.test.*

class ReleaseUpdateCheckerTest {
    @Test fun malformedReleaseVersionsAreErrorsRatherThanUpToDateResults() {
        assertFails { newerStableRelease("""{"tag_name":"not-a-version"}""", "0.96") }
        assertFails { newerStableRelease("""{"tag_name":"v999999999999999999999999"}""", "0.96") }
        assertFails { newerStableRelease("""{"tag_name":"v0.97"}""", "unknown") }
        assertFails { newerStableRelease("not json", "0.96") }
    }
    @Test fun numericVersionsCompareComponentsRatherThanDecimalsOrStrings() {
        assertTrue(isNewerVersion("v0.97", "0.96"))
        assertTrue(isNewerVersion("v0.100", "0.99"))
        assertTrue(isNewerVersion("v1.0", "0.96"))
        assertTrue(isNewerVersion("v0.96.1", "0.96"))
        assertFalse(isNewerVersion("v0.96", "0.96"))
        assertFalse(isNewerVersion("v0.96.0", "0.96"))
        assertFalse(isNewerVersion("v0.95", "0.96"))
        assertFalse(isNewerVersion("v1.0-beta", "0.96"))
        assertFalse(isNewerVersion("../../other", "0.96"))
        assertFalse(isNewerVersion("v999999999999999999999999", "0.96"))
    }

    @Test fun onlyNewerStableReleasesProduceACanonicalVayanaLink() {
        val json = """{"tag_name":"v0.97","draft":false,"prerelease":false,"html_url":"https://example.com/untrusted"}"""
        assertEquals(AppRelease("0.97", "https://github.com/rjwarrier/Vayana/releases/tag/v0.97"), newerStableRelease(json, "0.96"))
        assertNull(newerStableRelease(json, "0.97"))
        assertNull(newerStableRelease(json.replace("\"draft\":false", "\"draft\":true"), "0.96"))
        assertNull(newerStableRelease(json.replace("\"prerelease\":false", "\"prerelease\":true"), "0.96"))
    }

    @Test fun successfulChecksAreLimitedToOnceADayAndClockRollbackCanRecover() {
        val day = 24L * 60 * 60 * 1000
        assertTrue(shouldCheckRelease(day, 0))
        assertFalse(shouldCheckRelease(day + 1, day))
        assertFalse(shouldCheckRelease(day * 2 - 1, day))
        assertTrue(shouldCheckRelease(day * 2, day))
        assertTrue(shouldCheckRelease(day - 1, day))
    }
}
