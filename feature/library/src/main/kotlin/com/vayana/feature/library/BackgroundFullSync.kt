package com.vayana.feature.library

import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.ViewModelStore
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.vayana.core.common.ApplicationScope
import com.vayana.core.datastore.settings.SettingsRepository
import dagger.hilt.EntryPoint
import dagger.hilt.InstallIn
import dagger.hilt.android.EntryPointAccessors
import dagger.hilt.android.qualifiers.ApplicationContext
import dagger.hilt.components.SingletonComponent
import java.util.concurrent.TimeUnit
import javax.inject.Inject
import javax.inject.Singleton
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch

/**
 * Full syncs while the app is closed: every [PeriodicHours] on Wi-Fi with the battery not low, and once the phone is
 * back online after a full sync failed for want of a connection (the in-app retry dies with the app).
 */
@Singleton
class BackgroundFullSync @Inject constructor(
    @param:ApplicationContext private val context: Context,
    private val settingsRepository: SettingsRepository,
    @param:ApplicationScope private val scope: CoroutineScope,
) {
    private val preferences = context.getSharedPreferences("background_full_sync", Context.MODE_PRIVATE)

    /** Keeps the periodic sync scheduled while sync and background sync are both on. */
    fun start() {
        scope.launch {
            settingsRepository.snapshot
                .map { it.githubSyncEnabled && it.backgroundFullSync }
                .distinctUntilChanged()
                .collect { on ->
                    val workManager = WorkManager.getInstance(context)
                    if (on) {
                        val request = PeriodicWorkRequestBuilder<BackgroundFullSyncWorker>(PeriodicHours, TimeUnit.HOURS)
                            .setConstraints(
                                Constraints.Builder()
                                    .setRequiredNetworkType(NetworkType.UNMETERED)
                                    .setRequiresBatteryNotLow(true)
                                    .build(),
                            )
                            .build()
                        workManager.enqueueUniquePeriodicWork(PeriodicWorkName, ExistingPeriodicWorkPolicy.KEEP, request)
                    } else {
                        workManager.cancelUniqueWork(PeriodicWorkName)
                        workManager.cancelUniqueWork(RetryWorkName)
                    }
                }
        }
    }

    /** A full sync failed offline: run one as soon as there is a connection, whether or not the app is still open. */
    fun retryWhenOnline() {
        preferences.edit().putBoolean(RetryPendingKey, true).apply()
        val request = OneTimeWorkRequestBuilder<BackgroundFullSyncWorker>()
            .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
            .setInitialDelay(RetryDelayMinutes, TimeUnit.MINUTES)
            .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, RetryDelayMinutes, TimeUnit.MINUTES)
            .addTag(RetryTag)
            .build()
        WorkManager.getInstance(context).enqueueUniqueWork(RetryWorkName, ExistingWorkPolicy.KEEP, request)
    }

    /** A full sync completed, from anywhere: nothing left to retry, and the periodic one can wait. */
    fun fullSyncCompleted(now: Long = System.currentTimeMillis()) {
        preferences.edit().putBoolean(RetryPendingKey, false).putLong(LastCompleteKey, now).apply()
    }

    internal fun retryPending(): Boolean = preferences.getBoolean(RetryPendingKey, false)

    /** Whether a background run has anything to do: a pending retry, or no full sync for most of a period. */
    internal suspend fun due(isRetry: Boolean, now: Long = System.currentTimeMillis()): Boolean {
        val settings = settingsRepository.snapshot.first()
        if (!settings.githubSyncEnabled || !settings.backgroundFullSync) return false
        if (isRetry) return retryPending()
        return backgroundSyncDue(preferences.getLong(LastCompleteKey, 0L), now)
    }

    internal companion object {
        const val PeriodicHours = 6L
        const val RetryDelayMinutes = 1L
        const val PeriodicWorkName = "library.background_full_sync"
        const val RetryWorkName = "library.background_full_sync.retry"
        const val RetryTag = "retry"
        const val RetryPendingKey = "retry_pending"
        const val LastCompleteKey = "last_complete_at"
    }
}

/** The periodic run skips when the app (or a retry) completed a full sync within the last few hours. */
internal fun backgroundSyncDue(lastCompleteAt: Long, now: Long): Boolean =
    now - lastCompleteAt >= TimeUnit.HOURS.toMillis(BackgroundFullSync.PeriodicHours) * 3 / 4

@EntryPoint
@InstallIn(SingletonComponent::class)
internal interface BackgroundFullSyncEntryPoint : LibraryViewModelDependencies

/**
 * Runs the library's own full sync with no screen attached: the same code as the sync button, through a library
 * view model made for the run and cleared after it.
 */
class BackgroundFullSyncWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        val entryPoint = EntryPointAccessors.fromApplication(applicationContext, BackgroundFullSyncEntryPoint::class.java)
        val isRetry = BackgroundFullSync.RetryTag in tags
        if (!entryPoint.backgroundFullSync().due(isRetry)) return Result.success()
        val store = ViewModelStore()
        return try {
            val viewModel = ViewModelProvider(
                store,
                object : ViewModelProvider.Factory {
                    @Suppress("UNCHECKED_CAST")
                    override fun <T : ViewModel> create(modelClass: Class<T>): T = entryPoint.newLibraryViewModel() as T
                },
            )[LibraryViewModel::class.java]
            val result = viewModel.syncNow(mode = GitHubSyncMode.FULL, showProgress = false, background = true)
            when {
                result.isCompleteFullSync() -> Result.success()
                // Still offline (or offline again): WorkManager tries later, while the retry stays pending.
                isRetry && entryPoint.backgroundFullSync().retryPending() && runAttemptCount < MaxRetryAttempts -> Result.retry()
                else -> Result.success()
            }
        } finally {
            store.clear()
        }
    }

    private companion object {
        const val MaxRetryAttempts = 5
    }
}
