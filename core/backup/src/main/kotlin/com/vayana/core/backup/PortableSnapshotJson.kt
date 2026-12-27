package com.vayana.core.backup

import com.vayana.core.database.model.isCommunityQuoteLocator
import java.security.MessageDigest
import org.json.JSONArray
import org.json.JSONObject

/**
 * Reads just the "annotations" array out of a full portable snapshot - the counterpart to
 * [parsePortableCloudBooks]/[parsePortableReadingProgressSnapshot], which read other slices of
 * the same document. There is no full-snapshot reader by design: each sync consumer decodes only
 * the fields it actually merges.
 */
fun parsePortableAnnotations(jsonText: String): List<PortableAnnotation> {
    require(jsonText.length <= MaxPortableSnapshotJsonChars) { "Portable snapshot is too large" }
    val root = JSONObject(jsonText)
    val array = root.optJSONArray("annotations") ?: return emptyList()
    require(array.length() <= MaxPortableSnapshotAnnotations) { "Portable snapshot has too many annotations" }
    return buildList {
        for (index in 0 until array.length()) {
            val obj = array.optJSONObject(index) ?: continue
            val syncId = obj.optSnapshotBoundedString("syncId", MaxSnapshotSyncIdChars) ?: continue
            val bookSyncId = obj.optSnapshotBoundedString("bookSyncId", MaxSnapshotSyncIdChars) ?: continue
            val type = obj.optSnapshotBoundedString("type", MaxSnapshotEnumChars) ?: continue
            val colorKey = obj.optSnapshotBoundedString("colorKey", MaxSnapshotEnumChars) ?: continue
            val locator = obj.optSnapshotBoundedString("locator", MaxSnapshotLocatorChars) ?: continue
            val createdAt = obj.optLong("createdAt", 0L).takeIf { it > 0L } ?: continue
            val updatedAt = obj.optLong("updatedAt", 0L).takeIf { it > 0L } ?: continue
            add(
                PortableAnnotation(
                    syncId = syncId,
                    bookSyncId = bookSyncId,
                    type = type,
                    colorKey = colorKey,
                    locator = locator,
                    chapterTitle = obj.optSnapshotBoundedString("chapterTitle", MaxSnapshotTitleChars),
                    chapterHref = obj.optSnapshotBoundedString("chapterHref", MaxSnapshotLocatorChars),
                    selectedText = obj.optPortableStringOrNull("selectedText").orEmpty().take(MaxSnapshotTextChars),
                    readerNote = obj.optSnapshotBoundedString("readerNote", MaxSnapshotTextChars),
                    reviewQuestion = obj.optSnapshotBoundedString("reviewQuestion", 2000),
                    createdAt = createdAt,
                    updatedAt = updatedAt,
                    isDeleted = obj.optBoolean("isDeleted", false),
                ),
            )
        }
    }
}

fun parsePortableReadingSessions(jsonText: String): List<PortableReadingSession> {
    require(jsonText.length <= MaxPortableSnapshotJsonChars) { "Portable snapshot is too large" }
    val root = JSONObject(jsonText)
    val array = root.optJSONArray("readingSessions") ?: return emptyList()
    require(array.length() <= MaxPortableSnapshotReadingSessions) { "Portable snapshot has too many reading sessions" }
    return buildList {
        for (index in 0 until array.length()) {
            val obj = array.optJSONObject(index) ?: continue
            val syncId = obj.optSnapshotBoundedString("syncId", MaxSnapshotSyncIdChars) ?: continue
            val bookSyncId = obj.optSnapshotBoundedString("bookSyncId", MaxSnapshotSyncIdChars) ?: continue
            val startedAt = obj.optLong("startedAt", 0L).takeIf { it > 0L } ?: continue
            val endedAt = obj.optLong("endedAt", 0L).takeIf { it >= startedAt } ?: continue
            val intervals = if (obj.has("activeIntervals") && !obj.isNull("activeIntervals")) obj.optString("activeIntervals").takeIf { it.length <= 60_000 } else null
            val durationSeconds = obj.optLong("durationSeconds", 0L).takeIf { it > 0L || (it == 0L && intervals == "") } ?: continue
            add(
                PortableReadingSession(
                    syncId = syncId,
                    bookSyncId = bookSyncId,
                    startedAt = startedAt,
                    endedAt = endedAt,
                    durationSeconds = durationSeconds,
                    activeIntervals = intervals,
                    bookFileHash = obj.optSnapshotBoundedString("bookFileHash", MaxSnapshotFileHashChars),
                    deviceName = obj.optSnapshotBoundedString("deviceName", MaxSnapshotDeviceNameChars),
                    listenedSeconds = obj.optLong("listenedSeconds", 0L).coerceIn(0L, durationSeconds),
                    startPage = if (obj.has("startPage") && !obj.isNull("startPage")) obj.optInt("startPage", -1).takeIf { it >= 0 } else null,
                    endPage = if (obj.has("endPage") && !obj.isNull("endPage")) obj.optInt("endPage", -1).takeIf { it >= 0 } else null,
                ),
            )
        }
    }
}

fun parsePortableWordLookupCounters(jsonText: String): List<PortableWordLookupCounter> {
    require(jsonText.length <= MaxPortableSnapshotJsonChars) { "Portable snapshot is too large" }
    val root = JSONObject(jsonText)
    val array = root.optJSONArray("wordLookupCounters") ?: return emptyList()
    require(array.length() <= MaxPortableSnapshotWordLookupCounters) { "Portable snapshot has too many word lookup counters" }
    return buildList {
        for (index in 0 until array.length()) {
            val obj = array.optJSONObject(index) ?: continue
            val word = obj.optSnapshotBoundedString("word", MaxSnapshotWordChars)?.lowercase() ?: continue
            val writerOrigin = obj.optSnapshotBoundedString("writerOrigin", MaxSnapshotWriterOriginChars) ?: continue
            val count = obj.optInt("count", 0).takeIf { it > 0 } ?: continue
            val lastLookedUpAt = obj.optLong("lastLookedUpAt", 0L).takeIf { it > 0L } ?: continue
            add(
                PortableWordLookupCounter(
                    word = word,
                    writerOrigin = writerOrigin,
                    count = count,
                    lastLookedUpAt = lastLookedUpAt,
                ),
            )
        }
    }
}


fun parsePortableShelves(jsonText: String): List<PortableShelf> {
    require(jsonText.length <= MaxPortableSnapshotJsonChars) { "Portable snapshot is too large" }
    val root = JSONObject(jsonText)
    val array = root.optJSONArray("shelves") ?: return emptyList()
    require(array.length() <= MaxPortableSnapshotShelves) { "Portable snapshot has too many shelves" }
    return buildList {
        for (index in 0 until array.length()) {
            val obj = array.optJSONObject(index) ?: continue
            val syncId = obj.optSnapshotBoundedString("syncId", MaxSnapshotSyncIdChars) ?: continue
            val name = obj.optSnapshotBoundedString("name", MaxSnapshotTitleChars) ?: continue
            val createdAt = obj.optLong("createdAt", 0L).takeIf { it > 0L } ?: continue
            val updatedAt = obj.optLong("updatedAt", 0L).takeIf { it > 0L } ?: continue
            add(PortableShelf(syncId = syncId, name = name, createdAt = createdAt, updatedAt = updatedAt))
        }
    }
}

fun parsePortableShelfMemberships(jsonText: String): List<PortableShelfMembership> {
    require(jsonText.length <= MaxPortableSnapshotJsonChars) { "Portable snapshot is too large" }
    val root = JSONObject(jsonText)
    val array = root.optJSONArray("shelfMemberships") ?: return emptyList()
    require(array.length() <= MaxPortableSnapshotShelfMemberships) { "Portable snapshot has too many shelf memberships" }
    return buildList {
        for (index in 0 until array.length()) {
            val obj = array.optJSONObject(index) ?: continue
            val bookSyncId = obj.optSnapshotBoundedString("bookSyncId", MaxSnapshotSyncIdChars) ?: continue
            val shelfSyncId = obj.optSnapshotBoundedString("shelfSyncId", MaxSnapshotSyncIdChars) ?: continue
            val createdAt = obj.optLong("createdAt", 0L).takeIf { it > 0L } ?: continue
            add(PortableShelfMembership(bookSyncId = bookSyncId, shelfSyncId = shelfSyncId, createdAt = createdAt))
        }
    }
}

fun parsePortableVocabularyCards(jsonText: String): List<PortableVocabularyCard> {
    require(jsonText.length <= MaxPortableSnapshotJsonChars) { "Portable snapshot is too large" }
    val root = JSONObject(jsonText)
    val array = root.optJSONArray("vocabularyCards") ?: return emptyList()
    require(array.length() <= MaxPortableSnapshotVocabularyCards) { "Portable snapshot has too many vocabulary cards" }
    return buildList {
        for (index in 0 until array.length()) {
            val obj = array.optJSONObject(index) ?: continue
            val syncId = obj.optSnapshotBoundedString("syncId", MaxSnapshotSyncIdChars) ?: continue
            val word = obj.optSnapshotBoundedString("word", MaxSnapshotWordChars) ?: continue
            val definition = obj.optSnapshotBoundedString("definition", MaxSnapshotTextChars) ?: continue
            val createdAt = obj.optLong("createdAt", 0L).takeIf { it > 0L } ?: continue
            add(
                PortableVocabularyCard(
                    syncId = syncId,
                    word = word,
                    definition = definition,
                    sentence = obj.optSnapshotBoundedString("sentence", MaxSnapshotTextChars),
                    bookSyncId = obj.optSnapshotBoundedString("bookSyncId", MaxSnapshotSyncIdChars),
                    bookTitle = obj.optSnapshotBoundedString("bookTitle", MaxSnapshotTitleChars),
                    createdAt = createdAt,
                    lastReviewedAt = obj.optLong("lastReviewedAt", 0L).takeIf { it > 0L },
                    known = obj.optBoolean("known", false),
                    dueAt = obj.optLong("dueAt", 0L).takeIf { it > 0L },
                    // Bounded so a damaged snapshot can't schedule a card centuries out or with a broken ease.
                    intervalDays = obj.optInt("intervalDays", 0).coerceIn(0, 36_500),
                    easeFactor = obj.optDouble("easeFactor", 2.5).toFloat().takeIf { it.isFinite() }?.coerceIn(1.3f, 5f) ?: 2.5f,
                    repetitions = obj.optInt("repetitions", 0).coerceAtLeast(0),
                ),
            )
        }
    }
}

fun parsePortableBookAliases(jsonText: String): List<PortableBookAlias> {
    require(jsonText.length <= MaxPortableSnapshotJsonChars) { "Portable snapshot is too large" }
    val root = JSONObject(jsonText)
    val array = root.optJSONArray("bookAliases") ?: return emptyList()
    require(array.length() <= MaxPortableSnapshotBookAliases) { "Portable snapshot has too many book aliases" }
    return buildList {
        for (index in 0 until array.length()) {
            val obj = array.optJSONObject(index) ?: continue
            val syncId = obj.optSnapshotBoundedString("syncId", MaxSnapshotSyncIdChars) ?: continue
            val fileHash = obj.optSnapshotBoundedString("fileHash", MaxSnapshotFileHashChars) ?: continue
            val createdAt = obj.optLong("createdAt", 0L).takeIf { it > 0L } ?: continue
            add(PortableBookAlias(syncId = syncId, fileHash = fileHash, createdAt = createdAt))
        }
    }
}

fun parsePortableTombstones(jsonText: String): List<PortableTombstone> {
    require(jsonText.length <= MaxPortableSnapshotJsonChars) { "Portable snapshot is too large" }
    val root = JSONObject(jsonText)
    val array = root.optJSONArray("tombstones") ?: return emptyList()
    require(array.length() <= MaxPortableSnapshotTombstones) { "Portable snapshot has too many tombstones" }
    return buildList {
        for (index in 0 until array.length()) {
            val obj = array.optJSONObject(index) ?: continue
            val syncId = obj.optSnapshotBoundedString("syncId", MaxSnapshotSyncIdChars) ?: continue
            val entityType = obj.optSnapshotBoundedString("entityType", MaxSnapshotEnumChars) ?: continue
            val deletedAt = obj.optLong("deletedAt", 0L).takeIf { it > 0L } ?: continue
            add(PortableTombstone(syncId = syncId, entityType = entityType, deletedAt = deletedAt))
        }
    }
}

private fun JSONObject.optSnapshotBoundedString(name: String, maxChars: Int): String? =
    optPortableStringOrNull(name)?.takeIf { it.length <= maxChars }

private const val MaxPortableSnapshotJsonChars = 16 * 1024 * 1024
private const val MaxPortableSnapshotAnnotations = 100_000
private const val MaxPortableSnapshotReadingSessions = 200_000
private const val MaxPortableSnapshotWordLookupCounters = 100_000
private const val MaxPortableSnapshotShelves = 20_000
private const val MaxPortableSnapshotShelfMemberships = 100_000
private const val MaxPortableSnapshotVocabularyCards = 100_000
private const val MaxPortableSnapshotBookAliases = 20_000
private const val MaxPortableSnapshotTombstones = 100_000
private const val MaxSnapshotSyncIdChars = 120
private const val MaxSnapshotEnumChars = 40
private const val MaxSnapshotLocatorChars = 16_384
private const val MaxSnapshotTitleChars = 512
private const val MaxSnapshotTextChars = 16_384
private const val MaxSnapshotWordChars = 120
private const val MaxSnapshotWriterOriginChars = 120
private const val MaxSnapshotFileHashChars = 256
private const val MaxSnapshotDeviceNameChars = 200
private const val MaxSnapshotPathChars = 240
const val PortableSnapshotLatestPath = "vayana/snapshot-latest.json"
/** 2: community quotes split into [PortableCommunityQuoteShardKeys], and progress pushes write [ReadingProgressSliceKey]. */
const val CurrentPortableSnapshotSliceVersion = 2

/**
 * The key of the single community-quotes slice that snapshots before quote shards wrote, and the change counter
 * (see SyncSliceVersions) every quote shard shares.
 */
const val LegacyCommunityQuotesKey = "communityQuotes"

/**
 * The reading-progress slice: positions, read-next and disposition fields of the books whose progress moved since
 * the books slice was written. Progress pushes rewrite only this small file instead of every book; readers apply it
 * on top of the books slice ([applyPortableReadingProgressSlice]) and the next full publish folds it back into books.
 * Builds that predate it ignore it and read the books slice, whose positions are older but never newer than these.
 */
const val ReadingProgressSliceKey = "readingProgress"

private const val CommunityQuoteShardCount = 16

/**
 * Community quotes travel in this many slices, each holding the quotes of the books that hash to it, so fetching
 * one book's quotes re-sends a sixteenth of them rather than all (about 5 MB zipped for 12k quotes).
 */
val PortableCommunityQuoteShardKeys: List<String> get() = PortableSnapshotSlice.CommunityQuoteShards.map { it.key }

/** Every key that can hold community quotes: the legacy single slice and the shards. */
fun isCommunityQuoteSliceKey(sliceKey: String): Boolean =
    sliceKey == LegacyCommunityQuotesKey || sliceKey.startsWith("$LegacyCommunityQuotesKey.")

/** The change counter that tracks [sliceKey]: every quote shard shares the community quotes one. */
fun portableSnapshotSliceVersionKey(sliceKey: String): String =
    if (isCommunityQuoteSliceKey(sliceKey)) LegacyCommunityQuotesKey else sliceKey

/** Which quote shard holds a book's quotes. String.hashCode is specified, so every device agrees. */
internal fun communityQuoteShard(bookSyncId: String): Int = Math.floorMod(bookSyncId.hashCode(), CommunityQuoteShardCount)

/** Which snapshot format this device writes. Readers understand both. */
object PortableSnapshotFormat {
    /**
     * The compact format: books leave the manifest for their own slice, and every slice is written zipped (books
     * 240 KB -> 64 KB, so each progress push uploads about a third). Versions up to 0.92 can't read it. Only tests of
     * the plain format, which older snapshots still use, switch it off.
     */
    @Volatile var compact: Boolean = true
}

/** Whether a slice is published zipped. Community quotes always are; the rest in the compact format. */
fun isCompressedPortableSnapshotSlice(sliceKey: String): Boolean =
    isCommunityQuoteSliceKey(sliceKey) || PortableSnapshotFormat.compact

fun PortableSnapshot.toJsonString(): String =
    JSONObject()
        .put("formatVersion", formatVersion)
        .put("exportedAt", exportedAt)
        .put("deviceLabel", deviceLabel)
        .put("books", books.toJsonArray { it.toJson() })
        .put("annotations", annotations.toJsonArray { it.toJson() })
        .put("shelves", shelves.toJsonArray { it.toJson() })
        .put("shelfMemberships", shelfMemberships.toJsonArray { it.toJson() })
        .put("readingSessions", readingSessions.toJsonArray { it.toJson() })
        .put("vocabularyCards", vocabularyCards.toJsonArray { it.toJson() })
        .put("wordLookupCounters", wordLookupCounters.toJsonArray { it.toJson() })
        .put("bookAliases", bookAliases.toJsonArray { it.toJson() })
        .put("tombstones", tombstones.toJsonArray { it.toJson() })
        .put("settings", JSONObject(settings))
        .put("syncConflicts", syncConflicts.toJsonArray { it.toJson() })
        .toString(2)

class PortableSnapshotDocument(
    val path: String,
    /** The slice this document holds, or null for the latest-pointer manifest. */
    val sliceKey: String? = null,
    /** [portableSnapshotSliceDataHash] of [jsonText], known without rendering it; null for the manifest. */
    val dataHash: String? = null,
    render: () -> String,
) {
    /** Rendered on first use: a slice that is reused rather than uploaded never becomes text. */
    val jsonText: String by lazy(render)
}

fun PortableSnapshot.toSlicedJsonDocuments(compact: Boolean = PortableSnapshotFormat.compact): List<PortableSnapshotDocument> {
    val exported = PortableSnapshotSlice.published.filter { compact || it !== PortableSnapshotSlice.Books }
    val slices = exported.filter { it.key !in unchangedSliceKeys }.map { slice ->
        val records = sliceRecords(slice)
        PortableSnapshotDocument(
            path = slice.path(exportedAt),
            sliceKey = slice.key,
            dataHash = sha256Hex(records.toString()),
            render = { sliceJson(slice, records).toString() },
        )
    }
    val manifest = JSONObject()
        .put("formatVersion", formatVersion)
        .put("exportedAt", exportedAt)
        .put("deviceLabel", deviceLabel)
        .put("sliceVersion", CurrentPortableSnapshotSliceVersion)
        .putOptional(
            "appBuild",
            appBuild?.let { build ->
                JSONObject()
                    .put("versionName", build.versionName)
                    .put("versionCode", build.versionCode)
                    .put("buildNumber", build.buildNumber)
                    .put("builtAt", build.builtAt)
            },
        )
        .apply { if (!compact) put("books", books.toJsonArray { it.toJson() }) }
        .put("settings", JSONObject(settings))
        .put("syncConflicts", syncConflicts.toJsonArray { it.toJson() })
        .put(
            "slices",
            JSONObject().also { root ->
                exported.forEach { slice -> root.put(slice.key, slice.path(exportedAt)) }
            },
        )
    // Compact, like every sync document: indentation was a fifth of each upload, and every reader parses JSON.
    val manifestText = manifest.toString()
    return slices + PortableSnapshotDocument(path = PortableSnapshotLatestPath, render = { manifestText })
}

/**
 * The slice layout a snapshot manifest was written in: 0 for one from before slices were versioned. An app writing an
 * older layout than [CurrentPortableSnapshotSliceVersion] can't read everything this one publishes (it ignores the
 * community quote shards and the reading-progress slice) and needs updating.
 */
fun parsePortableSnapshotSliceVersion(jsonText: String): Int =
    runCatching { JSONObject(jsonText).optInt("sliceVersion", 0) }.getOrDefault(0)

/** The app build that published a snapshot (from its manifest), or null for snapshots older than the field. */
fun parsePortableAppBuild(jsonText: String): PortableAppBuild? = runCatching {
    val build = JSONObject(jsonText).optJSONObject("appBuild") ?: return null
    PortableAppBuild(
        versionName = build.optSnapshotBoundedString("versionName", MaxSnapshotEnumChars).orEmpty(),
        versionCode = build.optLong("versionCode", 0L),
        buildNumber = build.optSnapshotBoundedString("buildNumber", MaxSnapshotEnumChars) ?: return null,
        builtAt = build.optLong("builtAt", 0L),
    )
}.getOrNull()

fun portableSnapshotSlicePaths(jsonText: String): Map<String, String> {
    require(jsonText.length <= MaxPortableSnapshotJsonChars) { "Portable snapshot is too large" }
    val root = JSONObject(jsonText)
    val slices = root.optJSONObject("slices") ?: return emptyMap()
    return buildMap {
        PortableSnapshotSlice.entries.forEach { slice ->
            val path = slices.optSnapshotBoundedString(slice.key, MaxSnapshotPathChars) ?: return@forEach
            if (slice.isValidPath(path)) put(slice.key, path)
        }
    }
}

fun mergePortableSnapshotSlices(baseJson: String, sliceJsonByKey: Map<String, String>): String {
    require(baseJson.length <= MaxPortableSnapshotJsonChars) { "Portable snapshot is too large" }
    val root = JSONObject(baseJson)
    // Several slices can share one array (personal annotations and community quotes both fill "annotations").
    val arrays = LinkedHashMap<String, JSONArray>()
    PortableSnapshotSlice.entries.forEach { slice ->
        if (slice === PortableSnapshotSlice.ReadingProgress) return@forEach
        val sliceJson = sliceJsonByKey[slice.key] ?: return@forEach
        require(sliceJson.length <= MaxPortableSnapshotJsonChars) { "Portable snapshot slice is too large" }
        val records = JSONObject(sliceJson).optJSONArray(slice.jsonArrayName) ?: JSONArray()
        val merged = arrays.getOrPut(slice.jsonArrayName) { JSONArray() }
        for (index in 0 until records.length()) merged.put(records.get(index))
    }
    arrays.forEach { (name, records) -> root.put(name, records) }
    val progress = sliceJsonByKey[ReadingProgressSliceKey] ?: return root.toString()
    return applyPortableReadingProgressSlice(root.toString(), progress)
}

fun portableSnapshotHasSlices(jsonText: String): Boolean = portableSnapshotSlicePaths(jsonText).isNotEmpty()

/**
 * SHA-256 of the records in a document of the slice [sliceKey], ignoring per-export envelope fields such as
 * exportedAt and deviceLabel: equal hashes mean the same records. Order-sensitive, so it can only err toward
 * "different" (an extra upload). Null when the document can't be read.
 */
fun portableSnapshotSliceDataHash(sliceKey: String, jsonText: String): String? {
    val slice = PortableSnapshotSlice.of(sliceKey) ?: return null
    return runCatching {
        // Every document comes from the same toJson() writers, so equal records serialize identically.
        sha256Hex((JSONObject(jsonText).optJSONArray(slice.jsonArrayName) ?: JSONArray()).toString())
    }.getOrNull()
}

private fun sha256Hex(text: String): String =
    MessageDigest.getInstance("SHA-256").digest(text.toByteArray(Charsets.UTF_8)).joinToString("") { "%02x".format(it) }

/**
 * True when two latest-pointer manifests carry the same data (books, settings, conflicts, slice paths), ignoring
 * the per-export exportedAt, deviceLabel and appBuild. Key-order sensitive, so it can only err toward "different".
 */
fun portableSnapshotManifestDataEquals(first: String, second: String): Boolean = runCatching {
    // The publishing build says who wrote the data, not what it is: a newer build syncing unchanged data isn't news.
    fun data(jsonText: String) = JSONObject(jsonText).apply {
        remove("exportedAt")
        remove("deviceLabel")
        remove("appBuild")
    }.toString()
    data(first) == data(second)
}.getOrDefault(false)

/** Points the manifest's slice entries in [pathsByKey] at other (already published) slice files. */
fun repointPortableSnapshotSlices(manifestJson: String, pathsByKey: Map<String, String>): String {
    if (pathsByKey.isEmpty()) return manifestJson
    val root = JSONObject(manifestJson)
    val slices = root.optJSONObject("slices") ?: JSONObject().also { root.put("slices", it) }
    PortableSnapshotSlice.entries.forEach { slice ->
        val path = pathsByKey[slice.key] ?: return@forEach
        require(slice.isValidPath(path)) { "Invalid snapshot slice path" }
        slices.put(slice.key, path)
    }
    return root.toString()
}

data class SlicedPortableReadingProgressPatchResult(
    val manifestJson: String,
    /** New slice documents to write before the manifest, keyed by repository path. */
    val sliceWrites: Map<String, String>,
    val patched: Int,
    val sessionsAdded: Int,
    val wordLookupCountersMerged: Int,
    val tombstonesMerged: Int,
) {
    val changed: Int
        get() = patched + sessionsAdded + wordLookupCountersMerged + tombstonesMerged
}

/**
 * Progress-only push for a sliced snapshot: reading positions are patched in "books" (the manifest's, or the books
 * slice's when [sliceJsonByKey] holds one), while sessions, word-lookup counters and tombstones are patched in their
 * own slices. A changed slice is written to a fresh `snapshot-slices/<exportedAt>/` path (slice paths are never
 * rewritten in place, so a reader holding the previous manifest keeps a consistent view) and the manifest is
 * repointed at it. Unchanged slices keep their existing paths. A path ending in `.zip` is to be written zipped.
 */
fun patchSlicedPortableReadingProgress(
    manifestJson: String,
    sliceJsonByKey: Map<String, String>,
    patches: List<PortableReadingProgressPatch>,
    exportedAt: Long,
    readingSessions: List<PortableReadingSession> = emptyList(),
    wordLookupCounters: List<PortableWordLookupCounter> = emptyList(),
    tombstones: List<PortableTombstone> = emptyList(),
    restoredAt: Map<String, Long> = emptyMap(),
): SlicedPortableReadingProgressPatchResult {
    val sliceWrites = linkedMapOf<String, String>()
    val publishedBooks = sliceJsonByKey[PortableSnapshotSlice.Books.key]
    // Whether a book is deleted is only in books, so a restore rewrites that slice.
    val restoredBooks = publishedBooks?.let { restorePortableBooks(it, restoredAt, exportedAt) }
    restoredBooks?.let { sliceWrites[PortableSnapshotSlice.Books.publishPath(exportedAt)] = it }
    val booksSlice = restoredBooks ?: publishedBooks
    val progressSlice = sliceJsonByKey[ReadingProgressSliceKey]
    // Positions already pushed since books was written count as the cloud's: only newer ones join the progress slice.
    val currentBooks = booksSlice?.let { books -> progressSlice?.let { applyPortableReadingProgressSlice(books, it) } ?: books }
    val bookPatch = patchPortableReadingProgressOnly(jsonText = currentBooks ?: manifestJson, patches = patches, exportedAt = exportedAt, restoredAt = restoredAt)
    if (currentBooks != null && bookPatch.patched > 0) {
        sliceWrites[PortableSnapshotSlice.ReadingProgress.publishPath(exportedAt)] =
            readingProgressSliceJson(progressSlice, before = currentBooks, after = bookPatch.jsonText, exportedAt = exportedAt)
    }
    fun patchSlice(slice: PortableSnapshotSlice, patch: (String) -> PortableReadingProgressPatchResult): PortableReadingProgressPatchResult {
        val base = sliceJsonByKey[slice.key] ?: JSONObject().put(slice.jsonArrayName, JSONArray()).toString()
        val result = patch(base)
        if (result.sessionsAdded + result.wordLookupCountersMerged + result.tombstonesMerged > 0) {
            sliceWrites[slice.publishPath(exportedAt)] = result.jsonText
        }
        return result
    }
    val sessions = patchSlice(PortableSnapshotSlice.ReadingSessions) { json ->
        patchPortableReadingProgressOnly(json, emptyList(), exportedAt, readingSessions = readingSessions)
    }
    val counters = patchSlice(PortableSnapshotSlice.WordLookupCounters) { json ->
        patchPortableReadingProgressOnly(json, emptyList(), exportedAt, wordLookupCounters = wordLookupCounters)
    }
    val tombstonePatch = patchSlice(PortableSnapshotSlice.Tombstones) { json ->
        patchPortableReadingProgressOnly(json, emptyList(), exportedAt, tombstones = tombstones)
    }

    val changed = bookPatch.patched > 0 || sliceWrites.isNotEmpty()
    val manifest = if (!changed) {
        manifestJson
    } else {
        val root = JSONObject(if (booksSlice != null) manifestJson else bookPatch.jsonText)
        val slices = root.optJSONObject("slices") ?: JSONObject().also { root.put("slices", it) }
        PortableSnapshotSlice.entries.forEach { slice ->
            val path = slice.publishPath(exportedAt)
            if (path in sliceWrites) slices.put(slice.key, path)
        }
        root.put("exportedAt", exportedAt)
        root.toString()
    }
    return SlicedPortableReadingProgressPatchResult(
        manifestJson = manifest,
        sliceWrites = sliceWrites,
        // A rewritten books slice counts, or a restore on its own would never be uploaded.
        patched = bookPatch.patched + (if (restoredBooks != null) 1 else 0),
        sessionsAdded = sessions.sessionsAdded,
        wordLookupCountersMerged = counters.wordLookupCountersMerged,
        tombstonesMerged = tombstonePatch.tombstonesMerged,
    )
}

private fun PortableSnapshot.sliceJson(slice: PortableSnapshotSlice, records: JSONArray): JSONObject =
    JSONObject()
        .put("formatVersion", formatVersion)
        .put("exportedAt", exportedAt)
        .put("deviceLabel", deviceLabel)
        .put(slice.jsonArrayName, records)

private fun PortableSnapshot.sliceRecords(slice: PortableSnapshotSlice): JSONArray {
    val quoteShard = PortableSnapshotSlice.CommunityQuoteShards.indexOf(slice)
    if (quoteShard >= 0) {
        return annotations
            .filter { isCommunityQuoteLocator(it.locator) && communityQuoteShard(it.bookSyncId) == quoteShard }
            .toJsonArray { it.toJson() }
    }
    return when (slice) {
        PortableSnapshotSlice.Annotations -> annotations.filterNot { isCommunityQuoteLocator(it.locator) }.toJsonArray { it.toJson() }
        PortableSnapshotSlice.CommunityQuotes -> annotations.filter { isCommunityQuoteLocator(it.locator) }.toJsonArray { it.toJson() }
        PortableSnapshotSlice.Shelves -> shelves.toJsonArray { it.toJson() }
        PortableSnapshotSlice.ShelfMemberships -> shelfMemberships.toJsonArray { it.toJson() }
        PortableSnapshotSlice.ReadingSessions -> readingSessions.toJsonArray { it.toJson() }
        PortableSnapshotSlice.VocabularyCards -> vocabularyCards.toJsonArray { it.toJson() }
        PortableSnapshotSlice.WordLookupCounters -> wordLookupCounters.toJsonArray { it.toJson() }
        PortableSnapshotSlice.BookAliases -> bookAliases.toJsonArray { it.toJson() }
        PortableSnapshotSlice.Tombstones -> tombstones.toJsonArray { it.toJson() }
        PortableSnapshotSlice.Books -> books.toJsonArray { it.toJson() }
        else -> error("Slice ${slice.key} is not exported")
    }
}

/**
 * One file of a sliced snapshot. Community (Goodreads) quotes travel apart from personal annotations, in the same
 * "annotations" array shape: they are almost all of the records but rarely change, so editing one highlight no
 * longer re-sends thousands of quotes. Older snapshots keep quotes inside [Annotations], which still reads fine.
 * [Books] is only written in the compact format ([PortableSnapshotFormat]); otherwise books stay in the manifest.
 */
private class PortableSnapshotSlice(val key: String, val jsonArrayName: String, private val fileName: String) {
    companion object {
        val Annotations = PortableSnapshotSlice("annotations", "annotations", "annotations.json")
        /** Every community quote in one file: what snapshots before quote shards wrote. Read, never written. */
        val CommunityQuotes = PortableSnapshotSlice(LegacyCommunityQuotesKey, "annotations", "community-quotes.json")
        val CommunityQuoteShards = (0 until CommunityQuoteShardCount).map { shard ->
            val suffix = shard.toString(16)
            PortableSnapshotSlice("$LegacyCommunityQuotesKey.$suffix", "annotations", "community-quotes-$suffix.json")
        }
        val Shelves = PortableSnapshotSlice("shelves", "shelves", "shelves.json")
        val ShelfMemberships = PortableSnapshotSlice("shelfMemberships", "shelfMemberships", "shelf-memberships.json")
        val ReadingSessions = PortableSnapshotSlice("readingSessions", "readingSessions", "reading-sessions.json")
        val VocabularyCards = PortableSnapshotSlice("vocabularyCards", "vocabularyCards", "vocabulary-cards.json")
        val WordLookupCounters = PortableSnapshotSlice("wordLookupCounters", "wordLookupCounters", "word-lookup-counters.json")
        val BookAliases = PortableSnapshotSlice("bookAliases", "bookAliases", "book-aliases.json")
        val Tombstones = PortableSnapshotSlice("tombstones", "tombstones", "tombstones.json")
        val Books = PortableSnapshotSlice("books", "books", "books.json")
        /** Positions pushed since [Books] was last written, applied on top of it; see [ReadingProgressSliceKey]. */
        val ReadingProgress = PortableSnapshotSlice(ReadingProgressSliceKey, "books", "reading-progress.json")

        /** Every slice a manifest may name. */
        val entries: List<PortableSnapshotSlice> = listOf(Annotations, CommunityQuotes) + CommunityQuoteShards + listOf(
            Shelves, ShelfMemberships, ReadingSessions, VocabularyCards, WordLookupCounters, BookAliases, Tombstones, Books,
            ReadingProgress,
        )

        /** The slices a full publish writes: quotes in shards, and positions inside [Books]. */
        val published: List<PortableSnapshotSlice> = entries.filter { it !== CommunityQuotes && it !== ReadingProgress }

        fun of(key: String): PortableSnapshotSlice? = entries.firstOrNull { it.key == key }
    }

    fun path(exportedAt: Long): String = "vayana/snapshot-slices/$exportedAt/$fileName"

    /** Where a progress push writes this slice: zipped (`.zip`) when the format says so. */
    fun publishPath(exportedAt: Long): String =
        if (isCompressedPortableSnapshotSlice(key)) path(exportedAt).removeSuffix(".json") + ".zip" else path(exportedAt)

    // Any slice may be zipped: readers decide by the extension, so the writer can switch format without breaking them.
    fun isValidPath(path: String): Boolean = path.length <= MaxSnapshotPathChars &&
        (pathRegex.matches(path) || compressedPathRegex.matches(path))

    private val pathRegex = Regex("^vayana/snapshot-slices/[1-9][0-9]*/${Regex.escape(fileName)}$")
    private val compressedPathRegex = Regex("^vayana/snapshot-slices/[1-9][0-9]*/${Regex.escape(fileName.removeSuffix(".json"))}\\.zip$")
}

private fun PortableBook.toJson(): JSONObject =
    JSONObject()
        .put("syncId", syncId)
        .put("title", title)
        .putOptional("author", author)
        .putOptional("series", series)
        .putOptional("seriesNumber", seriesNumber)
        .putOptional("description", description)
        .putOptional("tagsCsv", tagsCsv)
        .put("format", format)
        .put("fileHash", fileHash)
        .put("fileAvailability", fileAvailability)
        .put("fileAvailableLocally", fileAvailableLocally)
        .putOptional("fileAsset", fileAsset?.toJson())
        .put("coverAvailableLocally", coverAvailableLocally)
        .putOptional("coverAsset", coverAsset?.toJson())
        .putOptional("lastLocator", lastLocator)
        .put("readingPercent", readingPercent.toDouble())
        .put("rating", rating.toDouble())
        .putOptional("ratingUpdatedAt", ratingUpdatedAt)
        .putOptional("groupId", groupId)
        .put("isDeleted", isDeleted)
        .putOptional("wordCount", wordCount)
        .putOptional("pageEstimate", pageEstimate)
        .put("createdAt", createdAt)
        .put("updatedAt", updatedAt)
        .putOptional("lastReadAt", lastReadAt)
        .putOptional("startedReadingAt", startedReadingAt)
        .putOptional("finishedReadingAt", finishedReadingAt)
        .put("totalReadingSeconds", totalReadingSeconds)
        .putOptional("customFontSizePercent", customFontSizePercent)
        .putOptional("customLineHeight", customLineHeight?.toDouble())
        .putOptional("customFontFamily", customFontFamily)
        .putOptional("customSideMarginPercent", customSideMarginPercent)
        .putOptional("readNextAddedAt", readNextAddedAt)
        .putOptional("readNextUpdatedAt", readNextUpdatedAt)
        .put("readNextPinned", readNextPinned)
        .put("readingDisposition", readingDisposition)
        .putOptional("dispositionReason", dispositionReason)
        .putOptional("dispositionUpdatedAt", dispositionUpdatedAt)
        .putOptional("deletionUpdatedAt", deletionUpdatedAt)
        .putOptional("goodreadsUrl", goodreadsUrl)
        .putOptional("goodreadsRating", goodreadsRating?.toDouble())
        .putOptional("goodreadsRatingsCount", goodreadsRatingsCount)
        .putOptional("originalPublicationYear", originalPublicationYear)
        .putOptional("physicalOwnership", physicalOwnership)
        .putOptional("borrowReturnAt", borrowReturnAt)
        .putOptional("gutenbergId", gutenbergId)
        .putOptional("source", source)
        .putOptional("syncUuid", syncUuid)
        .putOptional("sourceUpdatedAt", sourceUpdatedAt)
        .apply { if (sourceHasCover) put("sourceHasCover", true) }
        .putOptional("sourceMetadata", sourceMetadata)

private fun PortableAsset.toJson(): JSONObject =
    JSONObject()
        .put("id", id)
        .put("sha256", sha256)
        .put("sizeBytes", sizeBytes)
        .put("uploadedAt", uploadedAt)

private fun PortableAnnotation.toJson(): JSONObject =
    JSONObject()
        .put("syncId", syncId)
        .put("bookSyncId", bookSyncId)
        .put("type", type)
        .put("colorKey", colorKey)
        .put("locator", locator)
        .putOptional("chapterTitle", chapterTitle)
        .putOptional("chapterHref", chapterHref)
        .put("selectedText", selectedText)
        .putOptional("readerNote", readerNote)
        .putOptional("reviewQuestion", reviewQuestion)
        .put("createdAt", createdAt)
        .put("updatedAt", updatedAt)
        .put("isDeleted", isDeleted)

private fun PortableShelf.toJson(): JSONObject =
    JSONObject()
        .put("syncId", syncId)
        .put("name", name)
        .put("createdAt", createdAt)
        .put("updatedAt", updatedAt)

private fun PortableShelfMembership.toJson(): JSONObject =
    JSONObject()
        .put("bookSyncId", bookSyncId)
        .put("shelfSyncId", shelfSyncId)
        .put("createdAt", createdAt)

private fun PortableReadingSession.toJson(): JSONObject =
    JSONObject()
        .put("syncId", syncId)
        .put("bookSyncId", bookSyncId)
        .put("startedAt", startedAt)
        .put("endedAt", endedAt)
        .put("durationSeconds", durationSeconds)
        .put("startPage", startPage)
        .put("endPage", endPage)
        .put("activeIntervals", activeIntervals)
        .put("bookFileHash", bookFileHash)
        .put("deviceName", deviceName)
        // Left out at 0, so sessions with no listening keep the bytes (and slice hashes) they had before.
        .apply { if (listenedSeconds > 0L) put("listenedSeconds", listenedSeconds) }

private fun PortableVocabularyCard.toJson(): JSONObject =
    JSONObject()
        .put("syncId", syncId)
        .put("word", word)
        .put("definition", definition)
        .putOptional("sentence", sentence)
        .putOptional("bookSyncId", bookSyncId)
        .putOptional("bookTitle", bookTitle)
        .put("createdAt", createdAt)
        .putOptional("lastReviewedAt", lastReviewedAt)
        .put("known", known)
        .putOptional("dueAt", dueAt)
        .put("intervalDays", intervalDays)
        .put("easeFactor", easeFactor.toDouble())
        .put("repetitions", repetitions)

private fun PortableWordLookupCounter.toJson(): JSONObject =
    JSONObject()
        .put("word", word)
        .put("writerOrigin", writerOrigin)
        .put("count", count)
        .put("lastLookedUpAt", lastLookedUpAt)

private fun PortableBookAlias.toJson(): JSONObject =
    JSONObject()
        .put("syncId", syncId)
        .put("fileHash", fileHash)
        .put("createdAt", createdAt)

private fun PortableTombstone.toJson(): JSONObject =
    JSONObject()
        .put("syncId", syncId)
        .put("entityType", entityType)
        .put("deletedAt", deletedAt)

private fun PortableSyncConflict.toJson(): JSONObject =
    JSONObject()
        .put("type", type)
        .put("syncId", syncId)
        .put("reason", reason)
        .put("detectedAt", detectedAt)
        .put("localDeviceLabel", localDeviceLabel)
        .putOptional("remoteDeviceLabel", remoteDeviceLabel)
        .put("local", local.toJson())
        .put("remote", remote.toJson())

private fun PortableReadingPositionAlternative.toJson(): JSONObject =
    JSONObject()
        .put("fileHash", fileHash)
        .putOptional("locator", locator)
        .put("readingPercent", readingPercent.toDouble())
        .putOptional("lastReadAt", lastReadAt)
        .put("updatedAt", updatedAt)

private fun <T> List<T>.toJsonArray(mapper: (T) -> JSONObject): JSONArray =
    JSONArray().also { array -> forEach { array.put(mapper(it)) } }

private fun JSONObject.putOptional(name: String, value: Any?): JSONObject =
    put(name, value ?: JSONObject.NULL)
