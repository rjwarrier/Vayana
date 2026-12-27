package com.vayana.core.backup

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import org.json.JSONObject

class SlicedPortableReadingProgressPatchTest {
    private val manifest = """
        {
          "exportedAt": 1000,
          "books": [
            {"syncId": "book-a", "fileHash": "hash-a", "lastLocator": "epubcfi(/6/2)", "readingPercent": 0.1, "lastReadAt": 900, "updatedAt": 900}
          ],
          "slices": {
            "annotations": "vayana/snapshot-slices/1000/annotations.json",
            "readingSessions": "vayana/snapshot-slices/1000/reading-sessions.json",
            "wordLookupCounters": "vayana/snapshot-slices/1000/word-lookup-counters.json",
            "tombstones": "vayana/snapshot-slices/1000/tombstones.json"
          }
        }
    """.trimIndent()

    private val sessionsSlice = """
        {"readingSessions": [{"syncId": "s-old", "bookSyncId": "book-a", "startedAt": 100, "endedAt": 200, "durationSeconds": 100}]}
    """.trimIndent()

    @Test
    fun patchesBookPositionInManifestAndSessionsInFreshSlice() {
        val result = patchSlicedPortableReadingProgress(
            manifestJson = manifest,
            sliceJsonByKey = mapOf("readingSessions" to sessionsSlice),
            patches = listOf(patch(lastReadAt = 2000)),
            exportedAt = 3000,
            readingSessions = listOf(PortableReadingSession("s-new", "book-a", 1500, 1600, 100)),
        )

        assertEquals(1, result.patched)
        assertEquals(1, result.sessionsAdded)
        val newSessionsPath = "vayana/snapshot-slices/3000/reading-sessions.zip"
        assertEquals(setOf(newSessionsPath), result.sliceWrites.keys)
        val sessions = JSONObject(result.sliceWrites.getValue(newSessionsPath)).getJSONArray("readingSessions")
        assertEquals(listOf("s-old", "s-new"), (0 until sessions.length()).map { sessions.getJSONObject(it).getString("syncId") })

        val root = JSONObject(result.manifestJson)
        val book = root.getJSONArray("books").getJSONObject(0)
        assertEquals("epubcfi(/6/8)", book.getString("lastLocator"))
        assertEquals(3000L, root.getLong("exportedAt"))
        val slices = root.getJSONObject("slices")
        assertEquals(newSessionsPath, slices.getString("readingSessions"))
        // Untouched slices keep pointing at their existing files.
        assertEquals("vayana/snapshot-slices/1000/annotations.json", slices.getString("annotations"))
        assertEquals("vayana/snapshot-slices/1000/tombstones.json", slices.getString("tombstones"))
    }

    private val booksSlice = """
        {"books": [
          {"syncId": "book-a", "title": "A", "fileHash": "hash-a", "lastLocator": "epubcfi(/6/2)", "readingPercent": 0.1, "lastReadAt": 900, "updatedAt": 900},
          {"syncId": "book-b", "title": "B", "fileHash": "hash-b", "lastLocator": "epubcfi(/6/2)", "readingPercent": 0.3, "lastReadAt": 900, "updatedAt": 900}
        ]}
    """.trimIndent()

    private val compactManifest = JSONObject(manifest).apply {
        remove("books")
        getJSONObject("slices").put("books", "vayana/snapshot-slices/1000/books.zip")
    }.toString()

    @Test
    fun aCompactSnapshotGetsPositionsInItsSmallReadingProgressSliceAndKeepsItsBooksFile() {
        val result = patchSlicedPortableReadingProgress(
            manifestJson = compactManifest,
            sliceJsonByKey = mapOf("books" to booksSlice),
            patches = listOf(patch(lastReadAt = 2000)),
            exportedAt = 3000,
        )

        assertEquals(1, result.patched)
        val (progressPath, progressJson) = result.sliceWrites.entries.single()
        assertEquals("vayana/snapshot-slices/3000/reading-progress.zip", progressPath)
        val entries = JSONObject(progressJson).getJSONArray("books")
        assertEquals(1, entries.length(), "only the book that moved")
        assertEquals("epubcfi(/6/8)", entries.getJSONObject(0).getString("lastLocator"))
        assertEquals(false, entries.getJSONObject(0).has("title"), "progress fields only")
        val root = JSONObject(result.manifestJson)
        assertEquals(false, root.has("books"))
        assertEquals("vayana/snapshot-slices/1000/books.zip", root.getJSONObject("slices").getString("books"))
        assertEquals(progressPath, root.getJSONObject("slices").getString(ReadingProgressSliceKey))

        val books = parsePortableReadingProgresses(applyPortableReadingProgressSlice(booksSlice, progressJson)).associateBy { it.syncId }
        assertEquals("epubcfi(/6/8)", books.getValue("book-a").lastLocator)
        assertEquals("epubcfi(/6/2)", books.getValue("book-b").lastLocator)
    }

    @Test
    fun aLaterPushAddsToTheReadingProgressSliceAndOnlyNewerPositionsCount() {
        val first = patchSlicedPortableReadingProgress(
            manifestJson = compactManifest,
            sliceJsonByKey = mapOf("books" to booksSlice),
            patches = listOf(patch(lastReadAt = 2000)),
            exportedAt = 3000,
        ).sliceWrites.values.single()

        val second = patchSlicedPortableReadingProgress(
            manifestJson = compactManifest,
            sliceJsonByKey = mapOf("books" to booksSlice, ReadingProgressSliceKey to first),
            // book-a's position is older than the one already pushed; book-b's is new.
            patches = listOf(patch(lastReadAt = 1500).copy(lastLocator = "epubcfi(/6/4)"), patch(lastReadAt = 2500).copy(fileHash = "hash-b")),
            exportedAt = 4000,
        )

        assertEquals(1, second.patched)
        val progress = second.sliceWrites.getValue("vayana/snapshot-slices/4000/reading-progress.zip")
        val books = parsePortableReadingProgresses(applyPortableReadingProgressSlice(booksSlice, progress)).associateBy { it.syncId }
        assertEquals("epubcfi(/6/8)", books.getValue("book-a").lastLocator)
        assertEquals("epubcfi(/6/8)", books.getValue("book-b").lastLocator)
        assertEquals(2, JSONObject(progress).getJSONArray("books").length())
    }

    @Test
    fun aReadingProgressEntryOlderThanTheBooksSliceChangesNothing() {
        // A build without the progress slice patched books itself after this entry was pushed.
        val progress = """{"exportedAt": 2000, "books": [{"syncId": "book-a", "fileHash": "hash-a", "lastLocator": "epubcfi(/6/4)", "readingPercent": 0.2, "lastReadAt": 800, "updatedAt": 800}]}"""
        val books = parsePortableReadingProgresses(applyPortableReadingProgressSlice(booksSlice, progress)).associateBy { it.syncId }
        assertEquals("epubcfi(/6/2)", books.getValue("book-a").lastLocator)
    }

    /** What a Kindle writes when a book is rated there: the entry may hold nothing but the rating. */
    private fun kindleRating(rating: Double, at: Long) =
        """{"exportedAt": 2000, "books": [{"syncId": "book-a", "fileHash": "hash-a", "rating": $rating, "ratingUpdatedAt": $at}]}"""

    @Test
    fun aRatingInTheReadingProgressSliceReachesThisDevice() {
        val rated = applyPortableReadingProgressSlice(booksSlice, kindleRating(4.5, at = 1500))

        val state = parsePortableReadingProgressSnapshot(rated).ratingStates.single()
        assertEquals("book-a", state.syncId)
        assertEquals(4.5f, state.rating)
        assertEquals(1500L, state.updatedAt)
        // A rating must not make the cloud's title or tags look newer than ones edited here.
        val before = JSONObject(booksSlice).getJSONArray("books").getJSONObject(0)
        val after = JSONObject(rated).getJSONArray("books").getJSONObject(0)
        assertEquals(before.getLong("updatedAt"), after.getLong("updatedAt"))
        assertEquals(before.getString("lastLocator"), after.getString("lastLocator"))
    }

    @Test
    fun onlyANewerRatingInTheReadingProgressSliceCountsIncludingAClearedOne() {
        val rated = applyPortableReadingProgressSlice(booksSlice, kindleRating(4.5, at = 1500))

        val older = applyPortableReadingProgressSlice(rated, kindleRating(2.0, at = 1400))
        assertEquals(4.5f, parsePortableReadingProgressSnapshot(older).ratingStates.single().rating)
        val cleared = applyPortableReadingProgressSlice(rated, kindleRating(0.0, at = 1600))
        assertEquals(0f, parsePortableReadingProgressSnapshot(cleared).ratingStates.single().rating)
    }

    @Test
    fun aLaterPositionPushKeepsARatingInTheReadingProgressSlice() {
        val push = patchSlicedPortableReadingProgress(
            manifestJson = compactManifest,
            sliceJsonByKey = mapOf("books" to booksSlice, ReadingProgressSliceKey to kindleRating(4.5, at = 1500)),
            patches = listOf(patch(lastReadAt = 2500)),
            exportedAt = 4000,
        )

        val entry = JSONObject(push.sliceWrites.values.single()).getJSONArray("books").getJSONObject(0)
        assertEquals("epubcfi(/6/8)", entry.getString("lastLocator"))
        assertEquals(4.5, entry.optDouble("rating"))
        assertEquals(1500L, entry.optLong("ratingUpdatedAt"))
    }

    @Test
    fun nothingNewerLeavesManifestAndSlicesUntouched() {
        val result = patchSlicedPortableReadingProgress(
            manifestJson = manifest,
            sliceJsonByKey = mapOf("readingSessions" to sessionsSlice),
            patches = listOf(patch(lastReadAt = 500)),
            exportedAt = 3000,
            readingSessions = listOf(PortableReadingSession("s-old", "book-a", 100, 200, 100)),
        )

        assertEquals(0, result.changed)
        assertTrue(result.sliceWrites.isEmpty())
        assertEquals(manifest, result.manifestJson)
    }

    @Test
    fun missingSliceIsCreatedFromLocalData() {
        val result = patchSlicedPortableReadingProgress(
            manifestJson = manifest,
            sliceJsonByKey = emptyMap(),
            patches = emptyList(),
            exportedAt = 3000,
            wordLookupCounters = listOf(PortableWordLookupCounter("ephemeral", "en", 2, 1200)),
        )

        assertEquals(1, result.wordLookupCountersMerged)
        val path = "vayana/snapshot-slices/3000/word-lookup-counters.zip"
        assertEquals(path, JSONObject(result.manifestJson).getJSONObject("slices").getString("wordLookupCounters"))
        assertEquals(1, JSONObject(result.sliceWrites.getValue(path)).getJSONArray("wordLookupCounters").length())
    }

    private fun patch(lastReadAt: Long) = PortableReadingProgressPatch(
        fileHash = "hash-a",
        lastLocator = "epubcfi(/6/8)",
        readingPercent = 0.5f,
        lastReadAt = lastReadAt,
        startedReadingAt = 100,
        finishedReadingAt = null,
        totalReadingSeconds = 60,
    )

    private val deletedBooks = """
        {"books": [
          {"syncId": "book-a", "title": "A", "fileHash": "hash-a", "isDeleted": true, "deletionUpdatedAt": 1500, "updatedAt": 1500},
          {"syncId": "book-b", "title": "B", "fileHash": "hash-b", "isDeleted": true, "deletionUpdatedAt": 1500, "updatedAt": 1500}
        ]}
    """.trimIndent()

    private fun restore(books: String, at: Long) = patchSlicedPortableReadingProgress(
        manifestJson = compactManifest,
        sliceJsonByKey = mapOf("books" to books),
        patches = emptyList(),
        exportedAt = 3000,
        restoredAt = mapOf("book-a" to at),
    )

    @Test
    fun aRestoredBookIsPublishedLiveInAFreshBooksSlice() {
        val result = restore(deletedBooks, at = 2000)

        assertEquals(1, result.changed)
        val path = "vayana/snapshot-slices/3000/books.zip"
        assertEquals(setOf(path), result.sliceWrites.keys)
        assertEquals(path, JSONObject(result.manifestJson).getJSONObject("slices").getString("books"))
        val books = JSONObject(result.sliceWrites.getValue(path)).getJSONArray("books")
        val (a, b) = books.getJSONObject(0) to books.getJSONObject(1)
        assertEquals(listOf(false, 2000L, 1500L), listOf(a.getBoolean("isDeleted"), a.getLong("deletionUpdatedAt"), a.getLong("updatedAt")))
        assertTrue(b.getBoolean("isDeleted"))
        // Sent once: the next sync finds nothing to change.
        assertEquals(0, restore(result.sliceWrites.getValue(path), at = 2000).changed)
    }

    @Test
    fun aLaterDeleteElsewhereOutranksTheRestore() {
        assertEquals(0, restore(deletedBooks, at = 1500).changed)
    }

    @Test
    fun aDeleteKnownOnlyAsATombstoneIsOutrankedByTheRestoreTime() {
        val book = JSONObject(restore(booksSlice, at = 2000).sliceWrites.values.single()).getJSONArray("books").getJSONObject(0)
        assertEquals(2000L, book.getLong("deletionUpdatedAt"))
    }
}
