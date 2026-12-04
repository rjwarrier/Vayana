package com.vayana.core.sync.asset

import com.vayana.core.backup.PortableBook
import com.vayana.core.backup.PortableReadingProgressPatch
import com.vayana.core.backup.PortableSnapshot
import com.vayana.core.backup.PortableSnapshotFormat
import com.vayana.core.backup.ReadingProgressSliceKey
import com.vayana.core.backup.parsePortableReadingProgresses
import com.vayana.core.backup.portableSnapshotSlicePaths
import com.vayana.core.sync.snapshot.RemotePortableSnapshotSlice
import com.vayana.core.sync.snapshot.SnapshotSliceCache
import com.vayana.core.sync.snapshot.getLatestPortableSnapshotDocument
import com.vayana.core.sync.snapshot.pushPortableReadingProgress
import com.vayana.core.sync.snapshot.putPortableSnapshotDocuments
import java.net.URLDecoder
import java.security.MessageDigest
import java.util.Base64
import kotlin.test.AfterTest
import kotlin.test.BeforeTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlinx.coroutines.runBlocking
import org.json.JSONArray
import org.json.JSONObject

/**
 * Two devices syncing through one in-memory GitHub repository: full publishes, a progress push between them, reads
 * of what the other wrote, and pruning, all against a fake that keeps real state (branch, commits, trees, blobs), so
 * the requests have to fit together the way they do against GitHub.
 */
class WholeSyncTest {
    @BeforeTest
    fun compactFormat() {
        PortableSnapshotFormat.compact = true
        SnapshotSliceCache.clear()
    }

    @AfterTest
    fun clearCaches() {
        SnapshotSliceCache.clear()
    }

    @Test
    fun publishPushReadAndPruneAcrossTwoDevices() = runBlocking {
        val github = FakeGitHub()
        val phone = store(github, "Phone")
        val tablet = store(github, "Tablet")

        // The phone publishes first: one book, a tenth read.
        phone.putPortableSnapshotDocuments(snapshot(1000, percent = 0.1f), "vayana/snapshots/phone.json", expectedLatestSha = null)
        github.assertConsistent()

        // The tablet reads it, then pushes a position: only the small reading-progress slice and the pointer change.
        val seenByTablet = tablet.getLatestPortableSnapshotDocument()
        assertEquals(0.1f, positionIn(seenByTablet.jsonFor(RemotePortableSnapshotSlice.Books)))
        val booksBefore = github.files().keys.filter { it.endsWith("/books.zip") }
        val push = tablet.pushPortableReadingProgress(seenByTablet, listOf(patch(0.5f, readAt = 2000)), exportedAt = 2000)
        assertEquals(1, push.patched)
        assertEquals(booksBefore, github.files().keys.filter { it.endsWith("/books.zip") })
        assertTrue("vayana/snapshot-slices/2000/reading-progress.zip" in github.files())
        github.assertConsistent()

        // The phone sees the tablet's position on top of its own books file.
        val seenByPhone = phone.getLatestPortableSnapshotDocument()
        assertEquals(0.5f, positionIn(seenByPhone.jsonFor(RemotePortableSnapshotSlice.Books)))

        // Full publishes from the phone with that position merged in: a new books file drops the overlay, and once
        // enough newer sets exist the first ones are pruned, file by file.
        var previous = seenByPhone
        for ((index, exportedAt) in listOf(3000L, 4000L, 5000L, 6000L).withIndex()) {
            phone.putPortableSnapshotDocuments(
                snapshot(exportedAt, percent = 0.5f + index * 0.1f),
                "vayana/snapshots/phone.json",
                expectedLatestSha = previous.sha,
                previous = previous,
            )
            github.assertConsistent()
            previous = phone.getLatestPortableSnapshotDocument()
        }
        val manifest = github.files().getValue("vayana/snapshot-latest.json").toString(Charsets.UTF_8)
        assertTrue(ReadingProgressSliceKey !in portableSnapshotSlicePaths(manifest))
        val sliceFiles = github.files().keys.filter { it.startsWith("vayana/snapshot-slices/") }
        fun directoryOf(path: String) = path.removePrefix("vayana/snapshot-slices/").substringBefore('/').toLong()
        // The newest three sets stay whole for a device mid-read; older ones keep only what the pointer still names.
        val referenced = portableSnapshotSlicePaths(manifest).values.toSet()
        val stale = sliceFiles.filter { directoryOf(it) < 4000 && it !in referenced }
        assertEquals(emptyList(), stale)
        assertTrue("vayana/snapshot-slices/2000/reading-progress.zip" !in sliceFiles)
        assertTrue(sliceFiles.any { directoryOf(it) == 6000L })

        // The tablet, reading afresh, gets the phone's latest position.
        SnapshotSliceCache.clear()
        val latest = tablet.getLatestPortableSnapshotDocument()
        assertEquals(0.8f, positionIn(latest.jsonFor(RemotePortableSnapshotSlice.Books)), 0.0001f)
    }

    @Test
    fun aPushRacingAFullPublishIsRefusedNotLost() = runBlocking {
        val github = FakeGitHub()
        val phone = store(github, "Phone")
        val tablet = store(github, "Tablet")
        phone.putPortableSnapshotDocuments(snapshot(1000, percent = 0.1f), "vayana/snapshots/phone.json", expectedLatestSha = null)
        val stale = tablet.getLatestPortableSnapshotDocument()
        val fresh = phone.getLatestPortableSnapshotDocument()
        phone.putPortableSnapshotDocuments(snapshot(2000, percent = 0.3f), "vayana/snapshots/phone.json", fresh.sha, previous = fresh)

        val refused = runCatching { tablet.pushPortableReadingProgress(stale, listOf(patch(0.9f, readAt = 2500)), exportedAt = 2500) }

        assertEquals(409, (refused.exceptionOrNull() as? GitHubAssetStoreException)?.statusCode)
        github.assertConsistent()
        assertEquals(0.3f, positionIn(phone.getLatestPortableSnapshotDocument().jsonFor(RemotePortableSnapshotSlice.Books)))
    }

    private fun store(github: FakeGitHub, device: String) = GitHubContentsAssetStore(
        repository = GitHubRepository(owner = "owner", name = "whole-sync-${github.id}", branch = "main", apiBaseUrl = "https://api.github.test"),
        token = "token",
        committerName = device,
        committerEmail = "sync@example.test",
        client = github,
        gitObjectWriteRetryDelayMillis = 0L,
    )

    private fun positionIn(booksJson: String): Float = parsePortableReadingProgresses(booksJson).single().readingPercent

    private fun patch(percent: Float, readAt: Long) = PortableReadingProgressPatch(
        fileHash = BookHash,
        lastLocator = "loc-${(percent * 100).toInt()}",
        readingPercent = percent,
        lastReadAt = readAt,
        startedReadingAt = 900,
        finishedReadingAt = null,
        totalReadingSeconds = 600,
    )

    private fun snapshot(exportedAt: Long, percent: Float) = PortableSnapshot(
        formatVersion = 1,
        exportedAt = exportedAt,
        deviceLabel = "Phone",
        books = listOf(book(percent, updatedAt = exportedAt)),
        annotations = emptyList(),
        shelves = emptyList(),
        shelfMemberships = emptyList(),
        readingSessions = emptyList(),
        vocabularyCards = emptyList(),
        wordLookupCounters = emptyList(),
        settings = emptyMap(),
    )

    private fun book(percent: Float, updatedAt: Long) = PortableBook(
        syncId = "book-1", title = "A Book", author = "Author", series = null, seriesNumber = null, description = null,
        tagsCsv = null, format = "EPUB", fileHash = BookHash, fileAvailability = "LOCAL", fileAvailableLocally = true,
        fileAsset = null, coverAvailableLocally = false, coverAsset = null, lastLocator = "loc-${(percent * 100).toInt()}",
        readingPercent = percent, rating = 0f, groupId = null, isDeleted = false, wordCount = null, pageEstimate = null,
        createdAt = 500, updatedAt = updatedAt, lastReadAt = updatedAt, startedReadingAt = 900, finishedReadingAt = null,
        totalReadingSeconds = 600, customFontSizePercent = null, customLineHeight = null, customFontFamily = null,
        customSideMarginPercent = null, readNextAddedAt = null,
    )

    private companion object {
        val BookHash = "f".repeat(64)
    }
}

/**
 * Just enough of GitHub's REST API for sync, with real state: a branch moved only by fast-forward (or force), commits
 * and trees named by their content, blobs by Git's own SHA, and Contents API folder listings and raw reads of the
 * branch head. Contents API writes fail the test: sync writes go through single commits.
 */
private class FakeGitHub : GitHubHttpClient {
    val id = nextId++
    private val blobs = HashMap<String, ByteArray>()
    /** Root tree id â†’ every file path in it â†’ blob id. */
    private val trees = HashMap<String, Map<String, String>>()
    /** Subtree id (for recursive reads) â†’ its paths relative to it â†’ blob id, or null for a folder. */
    private val subtrees = HashMap<String, Map<String, String?>>()
    private val commits = HashMap<String, Pair<String, List<String>>>()
    private var head: String

    init {
        val readme = putBlob("sync repository".toByteArray())
        val tree = putTree(mapOf("README.md" to readme))
        head = putCommit(tree, emptyList())
    }

    fun files(): Map<String, ByteArray> = synchronized(this) { headFiles().mapValues { blobs.getValue(it.value) } }

    /** The pointer names only files that exist, and nothing in the repository is an orphaned slice of another set. */
    fun assertConsistent() {
        val files = files()
        val manifest = files["vayana/snapshot-latest.json"]?.toString(Charsets.UTF_8) ?: return
        val referenced = portableSnapshotSlicePaths(manifest).values
        referenced.forEach { path -> assertTrue(path in files, "pointer names missing $path") }
    }

    @Synchronized
    override fun execute(request: GitHubHttpRequest): GitHubHttpResponse {
        val endpoint = request.url.substringAfter("/repos/owner/").substringAfter('/')
        val path = endpoint.substringBefore('?')
        return when {
            request.method == "GET" && path == "branches/main" -> ok(
                """{"name":"main","commit":{"sha":"$head","commit":{"tree":{"sha":"${commits.getValue(head).first}"}}}}""",
            )
            request.method == "GET" && path.startsWith("contents/") -> contents(decode(path.removePrefix("contents/")), request)
            request.method == "GET" && path.startsWith("git/blobs/") ->
                blobs[path.removePrefix("git/blobs/")]?.let { GitHubHttpResponse(200, it) } ?: notFound()
            request.method == "GET" && path.startsWith("git/trees/") -> recursiveTree(path.removePrefix("git/trees/"))
            request.method == "POST" && path == "git/blobs" -> {
                val body = JSONObject(request.body!!.toString(Charsets.UTF_8))
                created(putBlob(Base64.getDecoder().decode(body.getString("content"))))
            }
            request.method == "POST" && path == "git/trees" -> postTree(JSONObject(request.body!!.toString(Charsets.UTF_8)))
            request.method == "POST" && path == "git/commits" -> {
                val body = JSONObject(request.body!!.toString(Charsets.UTF_8))
                val parents = body.getJSONArray("parents").let { array -> List(array.length()) { array.getString(it) } }
                created(putCommit(body.getString("tree"), parents))
            }
            request.method == "PATCH" && path == "git/refs/heads/main" -> {
                val body = JSONObject(request.body!!.toString(Charsets.UTF_8))
                val target = body.getString("sha")
                val fastForward = commits[target]?.second?.contains(head) == true
                if (!fastForward && !body.optBoolean("force")) {
                    GitHubHttpResponse(422, """{"message":"Update is not a fast forward"}""".toByteArray())
                } else {
                    head = target
                    ok("""{"ref":"refs/heads/main","object":{"sha":"$target"}}""")
                }
            }
            request.method == "GET" && path.isEmpty() -> ok("""{"name":"repo","size":1,"private":true}""")
            else -> error("Sync shouldn't send ${request.method} ${request.url}")
        }
    }

    private fun contents(path: String, request: GitHubHttpRequest): GitHubHttpResponse {
        val files = headFiles()
        val accept = request.headers["Accept"].orEmpty()
        files[path]?.let { sha ->
            return when {
                accept.endsWith(".raw") || accept.contains("raw") -> GitHubHttpResponse(200, blobs.getValue(sha))
                else -> ok("""{"name":"${path.substringAfterLast('/')}","path":"$path","type":"file","sha":"$sha"}""")
            }
        }
        val prefix = "$path/"
        val children = files.keys.filter { it.startsWith(prefix) }.map { it.removePrefix(prefix).substringBefore('/') }.distinct()
        if (children.isEmpty()) return notFound()
        val listing = JSONArray()
        children.sorted().forEach { name ->
            val childPath = prefix + name
            val sha = files[childPath]
            listing.put(
                JSONObject().put("name", name).put("path", childPath)
                    .put("type", if (sha != null) "file" else "dir")
                    .put("sha", sha ?: subtreeOf(files, childPath)),
            )
        }
        return ok(listing.toString())
    }

    private fun recursiveTree(sha: String): GitHubHttpResponse {
        val entries = subtrees[sha] ?: return notFound()
        val tree = JSONArray()
        entries.toSortedMap().forEach { (relative, blob) ->
            tree.put(
                JSONObject().put("path", relative).put("mode", if (blob == null) "040000" else "100644")
                    .put("type", if (blob == null) "tree" else "blob").put("sha", blob ?: sha),
            )
        }
        return ok(JSONObject().put("sha", sha).put("tree", tree).put("truncated", false).toString())
    }

    private fun subtreeOf(files: Map<String, String>, directory: String): String {
        val prefix = "$directory/"
        val entries = HashMap<String, String?>()
        files.filterKeys { it.startsWith(prefix) }.forEach { (path, blob) ->
            val relative = path.removePrefix(prefix)
            entries[relative] = blob
            var folder = relative.substringBeforeLast('/', "")
            while (folder.isNotEmpty()) {
                entries[folder] = null
                folder = folder.substringBeforeLast('/', "")
            }
        }
        val sha = sha1("tree $directory " + entries.toSortedMap())
        subtrees[sha] = entries
        return sha
    }

    private fun postTree(body: JSONObject): GitHubHttpResponse {
        val files = HashMap(trees.getValue(body.getString("base_tree")))
        val entries = body.getJSONArray("tree")
        for (index in 0 until entries.length()) {
            val entry = entries.getJSONObject(index)
            val path = entry.getString("path")
            when {
                entry.has("content") -> files[path] = putBlob(entry.getString("content").toByteArray(Charsets.UTF_8))
                entry.isNull("sha") -> files.remove(path)
                else -> files[path] = entry.getString("sha").also { require(it in blobs) { "tree names unknown blob $it" } }
            }
        }
        return created(putTree(files))
    }

    private fun headFiles(): Map<String, String> = trees.getValue(commits.getValue(head).first)

    private fun putBlob(bytes: ByteArray): String = gitBlobSha(bytes).also { blobs[it] = bytes }

    private fun putTree(files: Map<String, String>): String = sha1("tree " + files.toSortedMap()).also { trees[it] = files.toMap() }

    private fun putCommit(tree: String, parents: List<String>): String {
        require(tree in trees) { "commit names unknown tree $tree" }
        return sha1("commit $tree $parents ${commits.size}").also { commits[it] = tree to parents }
    }

    private fun ok(json: String) = GitHubHttpResponse(200, json.toByteArray())
    private fun created(sha: String) = GitHubHttpResponse(201, """{"sha":"$sha"}""".toByteArray())
    private fun notFound() = GitHubHttpResponse(404, """{"message":"Not Found"}""".toByteArray())
    private fun decode(path: String) = path.split('/').joinToString("/") { URLDecoder.decode(it, "UTF-8") }

    private companion object {
        var nextId = 0
        fun sha1(text: String): String =
            MessageDigest.getInstance("SHA-1").digest(text.toByteArray()).joinToString("") { "%02x".format(it) }
    }
}
