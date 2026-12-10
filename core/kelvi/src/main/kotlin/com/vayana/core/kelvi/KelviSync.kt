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

enum class KelviStatus { IDLE, CONNECTED, NOT_INSTALLED, PERMISSION_DENIED, FAILED }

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
                importer.importSnapshot(snapshot)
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
                true
            } catch (error: CancellationException) {
                throw error
            } catch (_: SecurityException) {
                mutableStatus.value = KelviStatus.PERMISSION_DENIED
                true
            } catch (_: Exception) {
                mutableStatus.value = KelviStatus.FAILED
                false
            }
        }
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
