package com.vayana.core.backup

import kotlin.test.Test
import kotlin.test.assertEquals

class SnapshotSliceVersionTest {
    @Test
    fun manifestsFromOlderAppsReadAsOlderLayouts() {
        assertEquals(CurrentPortableSnapshotSliceVersion, parsePortableSnapshotSliceVersion("""{"sliceVersion":$CurrentPortableSnapshotSliceVersion}"""))
        assertEquals(1, parsePortableSnapshotSliceVersion("""{"sliceVersion":1,"slices":{"communityQuotes":"x"}}"""))
        // Before the field existed, and anything unreadable: the oldest layout.
        assertEquals(0, parsePortableSnapshotSliceVersion("""{"slices":{}}"""))
        assertEquals(0, parsePortableSnapshotSliceVersion("not json"))
    }
}
