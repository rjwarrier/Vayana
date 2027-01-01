package com.vayana.core.kelvi

import android.content.Context
import android.database.ContentObserver
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.util.AtomicFile
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.vayana.core.common.ApplicationScope
import com.vayana.core.common.DispatcherProvider
import com.vayana.core.filesystem.StorageRoots
import dagger.hilt.EntryPoint
import dagger.hilt.InstallIn
import dagger.hilt.android.EntryPointAccessors
import dagger.hilt.android.qualifiers.ApplicationContext
import dagger.hilt.components.SingletonComponent
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileNotFoundException
import java.util.concurrent.TimeUnit
import javax.inject.Inject
import javax.inject.Singleton
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive

enum class KelviStatus { IDLE, CONNECTED, NOT_INSTALLED, PERMISSION_DENIED, FAILED }

data class KelviSyncDetails(
    val lastSuccessAt: Long = 0,
    val books: Int = 0,
    val sessions: Int = 0,
    val syncing: Boolean = false,
)

@Singleton
class KelviSync @Inject internal constructor(
    @ApplicationContext private val context: Context,
    private val importer: KelviImporter,
    private val storageRoots: StorageRoots,
    private val dispatchers: DispatcherProvider,
    @ApplicationScope private val scope: CoroutineScope,
) {
    private val lock = Mutex()
    private val mutableStatus = MutableStateFlow(KelviStatus.IDLE)
    val status: StateFlow<KelviStatus> = mutableStatus
    private val preferences = context.getSharedPreferences("kelvi_sync", Context.MODE_PRIVATE)
    private val mutableDetails = MutableStateFlow(KelviSyncDetails(
        preferences.getLong("last_success", 0), preferences.getInt("books", 0), preferences.getInt("sessions", 0),
    ))
    val details: StateFlow<KelviSyncDetails> = mutableDetails
    @Volatile private var lastAttempt = 0L
    private var observing = false
    private val observer = object : ContentObserver(Handler(Looper.getMainLooper())) {
        override fun onChange(selfChange: Boolean) { scope.launch { syncNow() } }
    }

    fun start() {
        WorkManager.getInstance(context).enqueueUniquePeriodicWork(
            "kelvi.usage", ExistingPeriodicWorkPolicy.KEEP,
            PeriodicWorkRequestBuilder<KelviSyncWorker>(15, TimeUnit.MINUTES).build(),
        )
        onForeground()
    }

    fun onForeground() {
        if (!observing) observing = runCatching {
            context.contentResolver.registerContentObserver(SnapshotUri, true, observer)
        }.isSuccess
        if (System.currentTimeMillis() - lastAttempt > 2_000L) scope.launch { syncNow() }
    }

    suspend fun syncNow(): Boolean = lock.withLock {
        withContext(dispatchers.io) {
            lastAttempt = System.currentTimeMillis()
            mutableDetails.value = mutableDetails.value.copy(syncing = true)
            try {
                if (context.packageManager.resolveContentProvider(SnapshotUri.authority!!, 0) == null) {
                    mutableStatus.value = KelviStatus.NOT_INSTALLED
                    return@withContext true
                }
                val cursor = preferences.getLong("cursor", 0)
                val fullDue = System.currentTimeMillis() - preferences.getLong("last_full", 0) > FullSyncIntervalMillis
                var json = readSnapshot(if (fullDue || cursor <= 0) SnapshotUri else SnapshotUri.buildUpon()
                    .appendQueryParameter("since", (cursor - SinceOverlapMillis).toString()).build())
                var snapshot = KelviSnapshot.parse(json)
                if (snapshot.since != null && snapshot.sourceId != preferences.getString("source", null)) {
                    json = readSnapshot(SnapshotUri)
                    snapshot = KelviSnapshot.parse(json)
                }
                relocateLegacyCovers()
                val covers = importCovers(snapshot)
                // Every Kelvi install this phone has read keeps a full-snapshot archive named after its source id.
                val localSources = File(context.filesDir, "kelvi-usage").listFiles()
                    ?.filter { it.name.endsWith(".json") }?.map { it.name.removeSuffix(".json") }.orEmpty()
                    .toSet() + snapshot.sourceId
                val removedEarlier = preferences.getStringSet(RemovedBooksKey, emptySet()).orEmpty()
                val changes = importer.importSnapshot(snapshot, covers, localSources, removedEarlier)
                if (changes.removed.isNotEmpty() || changes.revived.isNotEmpty()) {
                    preferences.edit().putStringSet(RemovedBooksKey, removedEarlier - changes.revived + changes.removed).apply()
                }
                val success = System.currentTimeMillis()
                if (snapshot.since == null) {
                    val archive = AtomicFile(File(context.filesDir, "kelvi-usage/${snapshot.sourceId}.json"))
                    archive.baseFile.parentFile!!.mkdirs()
                    val stream = archive.startWrite()
                    try {
                        stream.write(json.toByteArray(Charsets.UTF_8))
                        archive.finishWrite(stream)
                    } catch (error: Throwable) {
                        archive.failWrite(stream)
                        throw error
                    }
                    preferences.edit().putLong("last_full", success).apply()
                }
                mutableStatus.value = KelviStatus.CONNECTED
                val sessions = importer.sessionCount(snapshot)
                preferences.edit().putLong("last_success", success).putInt("books", snapshot.books.size)
                    .putInt("sessions", sessions).putString("source", snapshot.sourceId)
                    .putLong("cursor", snapshot.exportedAt).apply()
                mutableDetails.value = KelviSyncDetails(success, snapshot.books.size, sessions)
                true
            } catch (error: CancellationException) {
                throw error
            } catch (_: SecurityException) {
                mutableStatus.value = KelviStatus.PERMISSION_DENIED
                true
            } catch (_: Exception) {
                mutableStatus.value = KelviStatus.FAILED
                false
            } finally {
                mutableDetails.value = mutableDetails.value.copy(syncing = false)
            }
        }
    }

    private fun readSnapshot(uri: Uri): String =
        context.contentResolver.openInputStream(uri)?.use { input ->
            val output = ByteArrayOutputStream()
            val buffer = ByteArray(8192)
            while (true) {
                val count = input.read(buffer)
                if (count < 0) break
                require(output.size().toLong() + count <= MaxSnapshotBytes) { "Kelvi snapshot exceeds limit" }
                output.write(buffer, 0, count)
            }
            output.toString(Charsets.UTF_8.name())
        } ?: throw FileNotFoundException("Kelvi snapshot unavailable")

    /** Moves covers saved by earlier versions (see [KelviImporter.relocateCovers]) into the library's covers folder. */
    private suspend fun relocateLegacyCovers() {
        val legacy = File(context.filesDir, LegacyCoversDirectory)
        if (!legacy.isDirectory) return
        importer.relocateCovers(legacy) { old ->
            runCatching {
                val target = File(storageRoots.coversDir, "kelvi-${old.name}")
                if (!target.isFile || target.length() != old.length()) {
                    val staging = File(target.path + ".part")
                    old.copyTo(staging, overwrite = true)
                    check(staging.renameTo(target)) { "Could not save migrated cover" }
                }
                storageRoots.relativize(target)
            }.getOrNull()
        }
        // Every cover a book still used now has a copy in the library; the rest were replaced versions.
        legacy.deleteRecursively()
    }

    /** Library-relative paths (under `covers/`) of each book's Kelvi cover, so the library and backups include them. */
    private suspend fun importCovers(snapshot: KelviSnapshot): Map<String, String> {
        val directory = storageRoots.coversDir
        val covers = mutableMapOf<String, String>()
        for (book in snapshot.books) {
            currentCoroutineContext().ensureActive()
            if (!book.optBoolean("coverAvailable")) continue
            val id = book.getString("id")
            val prefix = "kelvi-${snapshot.sourceId}-$id-"
            val target = File(directory, "$prefix${book.optLong("coverUpdatedAt")}.img")
            if (target.isFile && target.length() > 0) { covers[id] = storageRoots.relativize(target); continue }
            val archive = AtomicFile(target)
            var output: java.io.FileOutputStream? = null
            try {
                val input = context.contentResolver.openInputStream(Uri.parse("content://com.mj.kelvi.usage/covers/$id")) ?: continue
                input.use {
                    output = archive.startWrite()
                    val buffer = ByteArray(8192)
                    var total = 0L
                    while (true) {
                        currentCoroutineContext().ensureActive()
                        val count = input.read(buffer)
                        if (count < 0) break
                        total += count
                        require(total <= 8L * 1024 * 1024)
                        output!!.write(buffer, 0, count)
                    }
                    require(total > 0)
                }
                archive.finishWrite(output)
                covers[id] = storageRoots.relativize(target)
                directory.listFiles()?.filter { it != target && it.name.startsWith(prefix) && it.name.endsWith(".img") }
                    ?.forEach { it.delete() }
            } catch (error: CancellationException) {
                output?.let(archive::failWrite)
                throw error
            } catch (_: Exception) {
                output?.let(archive::failWrite)
            }
        }
        return covers
    }
}

private const val LegacyCoversDirectory = "kelvi-covers"
/** Sync ids of books removed because Kelvi no longer listed them, so they can come back if it lists them again. */
private const val RemovedBooksKey = "removed_books"
internal val SnapshotUri: Uri = Uri.parse("content://com.mj.kelvi.usage/snapshot")
private const val MaxSnapshotBytes = 64L * 1024 * 1024
private const val FullSyncIntervalMillis = 24L * 60 * 60 * 1000
// Kelvi can commit a session a moment after it reads the export clock.
private const val SinceOverlapMillis = 10L * 60 * 1000

@EntryPoint
@InstallIn(SingletonComponent::class)
internal interface KelviSyncEntryPoint {
    fun kelviSync(): KelviSync
}

class KelviSyncWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result =
        if (EntryPointAccessors.fromApplication(applicationContext, KelviSyncEntryPoint::class.java).kelviSync().syncNow()) {
            Result.success()
        } else Result.retry()
}
