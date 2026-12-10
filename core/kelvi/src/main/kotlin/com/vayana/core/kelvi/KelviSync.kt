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
                val json = context.contentResolver.openInputStream(SnapshotUri)?.use { input ->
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
                val snapshot = KelviSnapshot.parse(json)
                val covers = importCovers(snapshot)
                importer.importSnapshot(snapshot, covers)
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
                mutableStatus.value = KelviStatus.CONNECTED
                val success = System.currentTimeMillis()
                preferences.edit().putLong("last_success", success).putInt("books", snapshot.books.size)
                    .putInt("sessions", snapshot.sessions.size).apply()
                mutableDetails.value = KelviSyncDetails(success, snapshot.books.size, snapshot.sessions.size)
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

    private suspend fun importCovers(snapshot: KelviSnapshot): Map<String, String> {
        val directory = File(context.filesDir, "kelvi-covers").apply { mkdirs() }
        val covers = mutableMapOf<String, String>()
        for (book in snapshot.books) {
            currentCoroutineContext().ensureActive()
            if (!book.optBoolean("coverAvailable")) continue
            val id = book.getString("id")
            val prefix = "${snapshot.sourceId}-$id-"
            val target = File(directory, "$prefix${book.optLong("coverUpdatedAt")}.img")
            if (target.isFile && target.length() > 0) { covers[id] = target.absolutePath; continue }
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
                covers[id] = target.absolutePath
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

internal val SnapshotUri: Uri = Uri.parse("content://com.mj.kelvi.usage/snapshot")
private const val MaxSnapshotBytes = 64L * 1024 * 1024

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
