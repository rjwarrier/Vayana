package com.vayana.core.sync.progress

import com.vayana.core.common.ApplicationScope
import com.vayana.core.diagnostics.DiagnosticCategory
import com.vayana.core.diagnostics.DiagnosticsLogStore
import com.vayana.core.sync.github.gitHubSyncConfig
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.collect
import kotlinx.coroutines.sync.withLock
import javax.inject.Inject
import javax.inject.Singleton
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/** Batches edits across screens, with a durable fallback for offline uploads. */
@Singleton
class ReadingStateSyncScheduler @Inject constructor(
    private val syncer: ReadingProgressOnlySyncer,
    private val diagnostics: DiagnosticsLogStore,
    private val pending: PendingReadingStateSync,
    private val retry: ReadingStateRetry,
    private val freshness: ReadingSyncFreshness,
    settings: com.vayana.core.datastore.settings.SettingsRepository,
    private val dispatchers: com.vayana.core.common.DispatcherProvider,
    @param:ApplicationScope scope: CoroutineScope,
) {
    private val mutex = kotlinx.coroutines.sync.Mutex()
    private val _status = kotlinx.coroutines.flow.MutableStateFlow(ReadingStateSyncStatus.IDLE)
    val status: kotlinx.coroutines.flow.StateFlow<ReadingStateSyncStatus> = _status
    private val queue = ReadingStateSyncQueue(scope, onFailure = { error ->
        _status.value = ReadingStateSyncStatus.FAILED
        diagnostics.record(DiagnosticCategory.SYNC, "ReadingStateSyncScheduler",
            "Reading state sync failed: ${error.message}")
    }) { force ->
        // A persistent worker may already have published this generation.
        if (!force || pending.token() != null) perform(force)
    }

    init {
        scope.launch(dispatchers.io) {
            var initialized = false
            settings.snapshot.map { if (it.githubSyncEnabled) it.gitHubSyncConfig() else null }
                .distinctUntilChanged().collect { config ->
                    if (initialized) freshness.invalidate()
                    initialized = true
                    if (config != null && pending.token() != null) {
                        try { retry.enqueue() }
                        catch (error: CancellationException) { throw error }
                        catch (error: Exception) {
                            diagnostics.record(DiagnosticCategory.SYNC, "ReadingStateSyncScheduler",
                                "Could not schedule recovered reading activity: ${error.message}")
                        }
                        queue.request(force = true)
                    }
                }
        }
    }

    suspend fun requestPublish() = kotlinx.coroutines.withContext(kotlinx.coroutines.NonCancellable + dispatchers.io) {
        // Persist before returning to the screen, including the fallback work's database transaction.
        val firstPendingEdit = pending.mark()
        if (firstPendingEdit) retry.enqueue()
        _status.value = ReadingStateSyncStatus.WAITING
        queue.request(force = true)
    }

    fun requestRefresh() = queue.request(force = false)

    suspend fun retryPending(): Boolean {
        if (pending.token() == null) return true
        return try {
            val result = perform(force = true)
            result.status in setOf(ReadingProgressSyncStatus.SYNC_DISABLED, ReadingProgressSyncStatus.CONFIG_INCOMPLETE) ||
                (result.status.isSuccessfulReadingSync() && pending.token() == null)
        } catch (error: CancellationException) { throw error }
        catch (error: Exception) {
            _status.value = ReadingStateSyncStatus.FAILED
            diagnostics.record(DiagnosticCategory.SYNC, "ReadingStateSyncScheduler",
                "Reading activity retry failed: ${error.message}")
            false
        }
    }

    private suspend fun perform(force: Boolean): ReadingProgressSyncResult = mutex.withLock {
        val generation = pending.token()
        if (force && generation == null) {
            return@withLock ReadingProgressSyncResult(ReadingProgressSyncStatus.NO_CHANGES)
        }
        if (!force && generation == null && freshness.isFresh()) {
            _status.value = ReadingStateSyncStatus.SYNCED
            return@withLock ReadingProgressSyncResult(ReadingProgressSyncStatus.THROTTLED)
        }
        val previousStatus = _status.value
        _status.value = ReadingStateSyncStatus.SYNCING
        val result = syncer.syncReadingProgress(force = force || generation != null)
        if (result.status.isSuccessfulReadingSync() && generation != null) pending.clear(generation)
        _status.value = when {
            result.status == ReadingProgressSyncStatus.SYNC_DISABLED -> ReadingStateSyncStatus.DISABLED
            result.status in setOf(ReadingProgressSyncStatus.CONFIG_INCOMPLETE, ReadingProgressSyncStatus.CLOUD_MISSING) -> ReadingStateSyncStatus.SETUP_REQUIRED
            result.status == ReadingProgressSyncStatus.FAILED ->
                if (com.vayana.core.sync.isOfflineSyncFailure(result.failureMessage)) ReadingStateSyncStatus.WAITING else ReadingStateSyncStatus.FAILED
            pending.token() != null -> ReadingStateSyncStatus.WAITING
            result.status == ReadingProgressSyncStatus.THROTTLED -> previousStatus
            else -> ReadingStateSyncStatus.SYNCED
        }
        result
    }
}

enum class ReadingStateSyncStatus { IDLE, SYNCING, SYNCED, WAITING, FAILED, DISABLED, SETUP_REQUIRED }

internal fun ReadingProgressSyncStatus.isSuccessfulReadingSync(): Boolean = this in setOf(
    ReadingProgressSyncStatus.NO_CHANGES, ReadingProgressSyncStatus.PUSHED,
    ReadingProgressSyncStatus.PULLED, ReadingProgressSyncStatus.SYNCED,
)

/** Never cancel a cloud write: edits made during a run become one follow-up run. */
internal class ReadingStateSyncQueue(
    scope: CoroutineScope,
    private val onFailure: (Exception) -> Unit = {},
    private val sync: suspend (force: Boolean) -> Unit,
) {
    private val requests = Channel<Unit>(Channel.CONFLATED)
    private val lock = Any()
    private var forcePending = false

    init {
        scope.launch {
            for (request in requests) {
                // A fixed window batches rapid edits without postponing sync indefinitely.
                delay(300)
                val force = synchronized(lock) {
                    while (requests.tryReceive().isSuccess) { /* Fold pending edits into this run. */ }
                    forcePending.also { forcePending = false }
                }
                try { sync(force) }
                catch (error: CancellationException) { throw error }
                catch (error: Exception) { onFailure(error) }
            }
        }
    }

    fun request(force: Boolean) {
        synchronized(lock) {
            forcePending = forcePending || force
            requests.trySend(Unit)
        }
    }
}
