package com.vayana.core.sync.snapshot

import com.vayana.core.backup.PortableAnnotation
import com.vayana.core.backup.PortableAsset
import com.vayana.core.backup.PortableBook
import com.vayana.core.backup.PortableBookAlias
import com.vayana.core.backup.PortableReadingSession
import com.vayana.core.backup.PortableShelf
import com.vayana.core.backup.PortableShelfMembership
import com.vayana.core.backup.PortableSnapshot
import com.vayana.core.backup.PortableTombstone
import com.vayana.core.backup.PortableVocabularyCard
import com.vayana.core.backup.PortableWordLookupCounter
import com.vayana.core.backup.PortableSnapshotLatestPath
import com.vayana.core.backup.mergePortableSnapshotSlices
import com.vayana.core.backup.parsePortableAnnotations
import com.vayana.core.backup.parsePortableCloudBooks
import com.vayana.core.backup.parsePortableReadingSessions
import com.vayana.core.backup.parsePortableShelfMemberships
import com.vayana.core.backup.parsePortableShelves
import com.vayana.core.backup.parsePortableTombstones
import com.vayana.core.backup.parsePortableVocabularyCards
import com.vayana.core.backup.parsePortableWordLookupCounters
import com.vayana.core.backup.portableSnapshotSlicePaths
import com.vayana.core.backup.repointPortableSnapshotSlices
import com.vayana.core.backup.toSlicedJsonDocuments
import com.vayana.core.common.ReadingIntervals
import com.vayana.core.database.model.PhysicalBookOwnership
import com.vayana.core.sync.asset.CloudAssetCipher
import java.io.File
import java.security.MessageDigest
import java.security.SecureRandom
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue
import org.json.JSONObject

/**
 * Keeps this app and the web app (web/) reading each other's files. web/tests/golden/library is a small library as
 * this app publishes it; web/tests/golden/from-web holds files the web app wrote.
 *
 * After an intended format change, regenerate the library by running this test with VAYANA_WRITE_WEB_GOLDEN=1.
 */
class WebGoldenLibraryTest {

    private val golden = File("../../web/tests/golden")
    private val passphrase = "golden-passphrase-\u263a"

    @Test
    fun theWebAppsSampleLibraryIsWhatThisAppPublishes() {
        val folder = File(golden, "library")
        val files = libraryFiles()
        if (System.getenv("VAYANA_WRITE_WEB_GOLDEN") == "1") {
            folder.deleteRecursively()
            files.forEach { (path, bytes) -> File(folder, path).apply { parentFile.mkdirs() }.writeBytes(bytes) }
        }
        if (!folder.isDirectory) return // A checkout without the web app.

        val saved = folder.walkTopDown().filter { it.isFile }.associate { it.relativeTo(folder).invariantSeparatorsPath to it.readBytes() }
        assertEquals(files.keys.sorted(), saved.keys.sorted())
        files.forEach { (path, bytes) ->
            // Zips are compared unpacked: the packed bytes depend on the Java version.
            assertEquals(readable(path, bytes), readable(path, saved.getValue(path)), "$path is out of date, see the class comment")
        }
    }

    @Test
    fun filesTheWebAppWroteOpenHere() {
        val folder = File(golden, "from-web")
        if (!folder.isDirectory) return
        val about = JSONObject(File(folder, "about.json").readText())
        val asset = about.getJSONObject("asset")
        val aad = "vayana.asset.v1:${asset.getString("id")}:${asset.getString("sha256")}:${asset.getLong("sizeBytes")}"

        val book = CloudAssetCipher().decrypt(
            File(folder, "asset.bin").readBytes(), about.getString("passphrase").toCharArray(), aad.toByteArray(),
        )
        assertEquals(about.getString("text"), book.toString(Charsets.UTF_8))
        assertEquals(asset.getString("sha256"), sha256(book))

        val slice = JSONObject(unzipSnapshotJson(File(folder, "slice.zip").readBytes()))
        assertEquals(about.getString("text"), slice.getJSONArray("books").getJSONObject(0).getString("title"))
    }

    /** The sample library after changes made in the web app, see web/scripts/write-golden.ts. */
    @Test
    fun whatTheWebAppPublishesMeansTheSameHere() {
        val published = File(golden, "from-web/published")
        if (!published.isDirectory) return
        val merged = libraryOf(published)
        val before = booksOf(File(golden, "library/expected.json").readText())
        val books = booksOf(merged)
        val at = 1_800_000_800_000

        val reading = books.getValue("reading")
        assertEquals("epubcfi(/6/20!/4/2/1:0)", reading.lastLocator)
        assertEquals(listOf(0.8f, at, 720L), listOf(reading.readingPercent, reading.lastReadAt, reading.totalReadingSeconds))
        assertEquals("READING", books.getValue("paused").readingDisposition)
        val finished = books.getValue("rated")
        assertEquals(listOf<Any?>("ACTIVE", 1f, at, 4.5f), listOf(finished.readingDisposition, finished.readingPercent, finished.finishedReadingAt, finished.rating))
        val again = books.getValue("stale-progress") // Finished, and started again a moment later.
        assertEquals(listOf("READING", 0f, before.getValue("stale-progress").startedReadingAt), listOf(again.readingDisposition, again.readingPercent, again.startedReadingAt))
        assertNull(again.finishedReadingAt)
        assertNull(again.lastLocator)
        val stopped = books.getValue("finished")
        assertEquals(listOf("DNF", before.getValue("finished").lastLocator), listOf(stopped.readingDisposition, stopped.lastLocator))

        val pdf = before.getValue("pdf")
        val cover = PortableAsset("web-cover-0000001", "cd".repeat(32), 99, at)
        assertEquals(pdf.copy(rating = 3.5f, ratingUpdatedAt = at, readNextAddedAt = at, readNextUpdatedAt = at, updatedAt = at, coverAsset = cover), books["pdf"])
        val queued = before.getValue("queued")
        assertEquals(queued.copy(title = "A title from the web", tagsCsv = "web, made up", updatedAt = at), books["queued"])
        assertNull(books["rated-later-here"])
        assertEquals(at, books.getValue("deleted").deletionUpdatedAt)

        // Added there: a file, and a printed book whose last page was reached a moment later.
        val added = books.getValue("book-web")
        assertEquals(PortableAsset("web-asset-0000001", "ab".repeat(32), 1234, at) to cover, added.fileAsset to added.coverAsset)
        assertEquals(added.fileAsset?.sha256, added.fileHash)
        assertEquals(
            listOf("Added on the web", "Ann Author", "Tales", "2.5", "Two\nlines", "one, two", "EPUB", "ACTIVE"),
            listOf(added.title, added.author, added.series, added.seriesNumber, added.description, added.tagsCsv, added.format, added.readingDisposition),
        )
        assertEquals(listOf<Any?>(at, at, 0f, null, null), listOf(added.createdAt, added.updatedAt, added.readingPercent, added.startedReadingAt, added.lastReadAt))
        val printed = books.getValue("printed-web")
        assertEquals(
            listOf<Any?>("PHYSICAL", 300, 1f, at - 3_600_000, at + 1, PhysicalBookOwnership.BORROWED, 1_802_865_600_000, at + 2),
            listOf(
                printed.format, printed.pageEstimate, printed.readingPercent, printed.startedReadingAt, printed.finishedReadingAt,
                printed.physicalOwnership, printed.borrowReturnAt, printed.updatedAt,
            ),
        )

        val annotations = parsePortableAnnotations(merged).associateBy { it.syncId }
        val highlight = annotation("annotation-web", "reading", "epubcfi(/6/4!/4/6,/1:0,/1:9)")
        assertEquals(
            highlight.copy(colorKey = "pink", chapterTitle = "Two", readerNote = "From the web", createdAt = at, updatedAt = at),
            annotations["annotation-web"],
        )
        val removed = annotations.getValue("annotation-1")
        assertEquals(listOf<Any?>(true, at, "A note"), listOf(removed.isDeleted, removed.updatedAt, removed.readerNote))
        assertEquals(PortableShelf("shelf-web", "From the web", at, at), parsePortableShelves(merged).single { it.syncId == "shelf-web" })
        assertEquals(listOf(PortableShelfMembership("reading", "shelf-web", at)), parsePortableShelfMemberships(merged))
        assertEquals(
            listOf("annotation-1" to "annotation", "rated-later-here" to "book", "shelf_membership:reading:shelf-1" to "shelf_membership"),
            parsePortableTombstones(merged).filter { it.deletedAt == at }.map { it.syncId to it.entityType }.sortedBy { it.first },
        )

        // Answered "easy" there, and a word saved there.
        val day = 24 * 60 * 60_000L
        assertEquals(
            listOf(
                PortableVocabularyCard("vocabulary-1", "vayana", "reading", "A sentence.", "reading", "Title of reading", 1_000, at, false, at + 4 * day, 4, 2.65f, 1),
                PortableVocabularyCard("vocabulary-web", "susurrus", "A whispering sound.", "The susurrus of leaves.", "reading", "Title of reading", at, null, false),
            ),
            parsePortableVocabularyCards(merged).sortedBy { it.syncId },
        )

        // Looked up there, and half an hour with a printed book entered by hand.
        assertTrue(PortableWordLookupCounter("susurrus", "Web", 1, at) in parsePortableWordLookupCounters(merged))
        assertEquals(1800L, printed.totalReadingSeconds)
        assertEquals(
            PortableReadingSession("session-log", "printed-web", at - 3_600_000, at - 1_800_000, 1800, 40, 52, bookFileHash = "physical:made-up", deviceName = "Web"),
            parsePortableReadingSessions(merged).single { it.syncId == "session-log" },
        )

        // The checks of ReadingSessionRepositoryImpl.mergeCloudSession, which skips a session that fails one.
        val session = parsePortableReadingSessions(merged).single { it.syncId == "session-web" }
        val intervals = ReadingIntervals.decode(checkNotNull(session.activeIntervals))
        assertTrue(intervals.size > 1 && intervals.all { it.start >= session.startedAt && it.end <= session.endedAt })
        assertEquals((ReadingIntervals.millis(intervals) / 1000).coerceAtLeast(1), session.durationSeconds)
        assertEquals(listOf<Any?>("reading", "hash-reading", "Web"), listOf(session.bookSyncId, session.bookFileHash, session.deviceName))
    }

    /** Only books with a file are read, so those of the sample library that have none get a made-up one. */
    private fun booksOf(snapshot: String) = JSONObject(snapshot).run {
        val books = getJSONArray("books")
        val asset = JSONObject(mapOf("id" to "made-up", "sha256" to "0".repeat(64), "sizeBytes" to 1, "uploadedAt" to 1))
        for (index in 0 until books.length()) books.getJSONObject(index).run { if (isNull("fileAsset")) put("fileAsset", asset) }
        parsePortableCloudBooks(toString()).associateBy { it.syncId }
    }

    /** Reads a published manifest with its slices, taking those that did not change from the sample library. */
    private fun libraryOf(published: File): String {
        val manifest = File(published, PortableSnapshotLatestPath).readText()
        val slices = portableSnapshotSlicePaths(manifest).mapValues { (_, path) ->
            val file = File(published, path).takeIf { it.isFile } ?: File(golden, "library/$path")
            readable(path, file.readBytes())
        }
        return mergePortableSnapshotSlices(manifest, slices)
    }

    private fun readable(path: String, bytes: ByteArray): String = when {
        path.endsWith(".zip") -> unzipSnapshotJson(bytes)
        path.endsWith(".bin") -> sha256(bytes)
        else -> bytes.toString(Charsets.UTF_8).replace("\r\n", "\n")
    }

    /** Everything under web/tests/golden/library: the repository's files, and what they should be read as. */
    private fun libraryFiles(): Map<String, ByteArray> {
        val bookFile = "A sample book file. ".repeat(500).toByteArray()
        val asset = PortableAsset("golden-asset-0001", sha256(bookFile), bookFile.size.toLong(), 1_000)
        val aad = "vayana.asset.v1:${asset.id}:${asset.sha256}:${asset.sizeBytes}"
        val setup = """{"format":"vayana.github-sync-settings","formatVersion":1,"settings":{""" +
            """"sync.github_owner":"reader","sync.github_repository":"library","sync.github_token":"golden-token-not-real"}}"""

        val documents = snapshot(asset).toSlicedJsonDocuments()
        val slices = documents.filter { it.sliceKey != null }.associate { checkNotNull(it.sliceKey) to it }
        val sliceJson = slices.mapValues { it.value.jsonText }.toMutableMap()
        // A field added by a later version must survive in the web app.
        sliceJson["books"] = JSONObject(sliceJson.getValue("books"))
            .apply { getJSONArray("books").getJSONObject(0).put("futureField", JSONObject().put("kept", true)) }.toString()
        sliceJson["readingProgress"] = progressSlice
        val paths = slices.mapValues { it.value.path.removeSuffix(".json") + ".zip" } +
            ("readingProgress" to "vayana/snapshot-slices/5000/reading-progress.zip")
        val futurePath = "vayana/snapshot-slices/4000/future-slice.zip"
        val manifest = JSONObject(repointPortableSnapshotSlices(documents.last().jsonText, paths))
            .put("futureSetting", "kept")
            .apply { getJSONObject("slices").put("futureSlice", futurePath) }.toString()
        assertEquals(paths, portableSnapshotSlicePaths(manifest))

        return paths.entries.associate { (key, path) -> path to zipSnapshotJson(sliceJson.getValue(key)) } + mapOf(
            PortableSnapshotLatestPath to manifest.toByteArray(),
            futurePath to zipSnapshotJson("""{"futureSlice":[]}"""),
            "vayana/assets/go/ld/${asset.id}.bin" to encrypt(bookFile, aad),
            "setup.json.enc.bin" to encrypt(setup.toByteArray(), "vayana.github-sync-settings.v1"),
            "expected.json" to mergePortableSnapshotSlices(manifest, sliceJson).toByteArray(),
        )
    }

    private fun encrypt(bytes: ByteArray, aad: String): ByteArray =
        CloudAssetCipher(CountingRandom()).encrypt(bytes, passphrase.toCharArray(), aad.toByteArray())

    /** The same "random" bytes every time, so the sample files can be compared. Never use outside a test. */
    private class CountingRandom : SecureRandom() {
        private var next = 0
        override fun nextBytes(bytes: ByteArray) = bytes.indices.forEach { bytes[it] = next++.toByte() }
    }

    private fun sha256(bytes: ByteArray): String =
        MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }

    private fun snapshot(asset: PortableAsset) = PortableSnapshot(
        formatVersion = 1,
        exportedAt = 4_000,
        deviceLabel = "Golden phone",
        books = listOf(
            book("reading", lastReadAt = 1_000, percent = 0.25f).copy(author = "R. K. Narayan", tagsCsv = "fiction,india", fileAsset = asset),
            book("stale-progress", lastReadAt = 3_000, percent = 0.75f),
            book("rated", lastReadAt = 1_000, percent = 0.5f).copy(rating = 2f, ratingUpdatedAt = 1_000),
            book("rated-later-here").copy(rating = 5f, ratingUpdatedAt = 3_000),
            book("queued").copy(readNextAddedAt = 1_000, readNextUpdatedAt = 1_000, readNextPinned = true),
            book("finished", lastReadAt = 1_000, percent = 1f).copy(startedReadingAt = 500, finishedReadingAt = 1_000),
            book("paused", lastReadAt = 1_000, percent = 0.5f)
                .copy(readingDisposition = "PAUSED", dispositionReason = "Travel", dispositionUpdatedAt = 1_500),
            book("deleted", lastReadAt = 1_000, percent = 0.5f).copy(isDeleted = true, deletionUpdatedAt = 2_000),
            book("pdf").copy(format = "PDF", title = "\u0d35\u0d3e\u0d2f\u0d28", seriesNumber = "2", series = "Scans"),
        ),
        annotations = listOf(
            annotation("annotation-1", "reading", "epubcfi(/6/4!/4/2/1:0,/1:0,/1:9)").copy(readerNote = "A note", reviewQuestion = "Why?"),
            annotation("annotation-2", "reading", "epubcfi(/6/4!/4/4/1:0,/1:0,/1:9)").copy(isDeleted = true, updatedAt = 2_000),
            annotation("quote-1", "reading", "goodreads:1").copy(selectedText = "A popular quote"),
        ),
        shelves = listOf(PortableShelf("shelf-1", "Favourites", 1_000, 1_000)),
        shelfMemberships = listOf(PortableShelfMembership("reading", "shelf-1", 1_000)),
        readingSessions = listOf(
            PortableReadingSession("session-1", "reading", 1_000, 61_000, 60, 1, 3, null, "hash-reading", "Golden phone"),
        ),
        vocabularyCards = listOf(
            PortableVocabularyCard("vocabulary-1", "vayana", "reading", "A sentence.", "reading", "Title of reading", 1_000, null, false),
        ),
        wordLookupCounters = listOf(PortableWordLookupCounter("vayana", "golden-phone", 2, 1_000)),
        bookAliases = listOf(PortableBookAlias("reading-copy", "hash-reading", 1_000)),
        tombstones = listOf(
            PortableTombstone("annotation-2", "annotation", 2_000),
            PortableTombstone("purged", "book_purge", 2_000),
            PortableTombstone("later-kind", "not_known_yet", 2_000),
        ),
        settings = mapOf("reading.daily_goal_minutes" to "30"),
    )

    private fun book(id: String, lastReadAt: Long? = null, percent: Float = 0f) = PortableBook(
        syncId = id, title = "Title of $id", author = null, series = null, seriesNumber = null, description = null, tagsCsv = null,
        format = "EPUB", fileHash = "hash-$id", fileAvailability = "AVAILABLE", fileAvailableLocally = true, fileAsset = null,
        coverAvailableLocally = false, coverAsset = null, lastLocator = lastReadAt?.let { "epubcfi(/6/4!/4/2/1:0)" },
        readingPercent = percent, rating = 0f, groupId = null, isDeleted = false, wordCount = null, pageEstimate = 200,
        createdAt = 100, updatedAt = lastReadAt ?: 100, lastReadAt = lastReadAt, startedReadingAt = lastReadAt,
        finishedReadingAt = null, totalReadingSeconds = 60, customFontSizePercent = null, customLineHeight = null,
        customFontFamily = null, customSideMarginPercent = null, readNextAddedAt = null,
    )

    private fun annotation(id: String, bookId: String, locator: String) = PortableAnnotation(
        syncId = id, bookSyncId = bookId, type = "HIGHLIGHT", colorKey = "yellow", locator = locator, chapterTitle = "One",
        chapterHref = null, selectedText = "Some text", readerNote = null, createdAt = 1_000, updatedAt = 1_000, isDeleted = false,
    )

    /** What phones and a Kindle pushed since the books were written: one entry for each rule. */
    private val progressSlice = """
        {"formatVersion": 1, "exportedAt": 5000, "deviceLabel": "Kindle", "books": [
          ${position("reading", 2_000, 0.5)},
          ${position("stale-progress", 2_000, 0.125)},
          {"syncId": "rated", "fileHash": "hash-rated", "rating": 4.5, "ratingUpdatedAt": 2000},
          {"syncId": "rated-later-here", "fileHash": "hash-rated-later-here", "rating": 1, "ratingUpdatedAt": 2000},
          {"syncId": "queued", "fileHash": "hash-queued", "readNextUpdatedAt": 2000, "readNextPinned": false},
          {"syncId": "finished", "fileHash": "hash-finished", "readingDisposition": "READING", "dispositionUpdatedAt": 2000,
            "lastLocator": "epubcfi(/6/2)", "readingPercent": 0, "startedReadingAt": 2000, "totalReadingSeconds": 60},
          {"syncId": "paused", "fileHash": "hash-paused", "readingDisposition": "DNF", "dispositionUpdatedAt": 1200},
          ${position("deleted", 3_000, 0.875)},
          ${position("not-in-the-library", 3_000, 0.875)}
        ]}
    """.trimIndent()

    private fun position(id: String, at: Long, percent: Double) =
        """{"syncId": "$id", "fileHash": "hash-$id", "lastLocator": "epubcfi(/6/8!/4/2/1:0)", "readingPercent": $percent, """ +
            """"lastReadAt": $at, "startedReadingAt": 1000, "totalReadingSeconds": 120, "updatedAt": $at}"""
}
