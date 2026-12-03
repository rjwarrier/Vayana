package com.vayana.core.sync.progress

import android.content.Context
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import dagger.hilt.EntryPoint
import dagger.hilt.InstallIn
import dagger.hilt.android.EntryPointAccessors
import dagger.hilt.android.qualifiers.ApplicationContext
import dagger.hilt.components.SingletonComponent
import java.util.UUID
import java.util.concurrent.TimeUnit
import javax.inject.Inject
import javax.inject.Singleton

/** Generation matching prevents an older upload from clearing edits made while it was running. */
@Singleton
class PendingReadingStateSync @Inject constructor(@ApplicationContext context: Context) {
    private val preferences = context.getSharedPreferences("pending_reading_state_sync", Context.MODE_PRIVATE)
    @Synchronized fun token(): String? = preferences.getString("generation", null)
    @Synchronized fun mark(): Boolean {
        val wasEmpty = token() == null
        check(preferences.edit().putString("generation", UUID.randomUUID().toString()).commit())
        return wasEmpty
    }
    @Synchronized fun clear(token: String): Boolean {
        if (token() != token) return false
        return preferences.edit().remove("generation").commit()
    }
}

@Singleton
class ReadingStateRetry @Inject constructor(@param:ApplicationContext private val context: Context) {
    /** Appending preserves an active cloud write; completed generations make follow-up jobs no-ops. */
    fun enqueue() {
        val request = OneTimeWorkRequestBuilder<ReadingStateSyncWorker>()
            .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
            .setInitialDelay(30, TimeUnit.SECONDS)
            .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
            .build()
        WorkManager.getInstance(context).enqueueUniqueWork(
            "reading-state-upload", ExistingWorkPolicy.APPEND_OR_REPLACE, request,
        ).result.get()
    }
}

@EntryPoint
@InstallIn(SingletonComponent::class)
internal interface ReadingStateSyncEntryPoint {
    fun scheduler(): ReadingStateSyncScheduler
}

class ReadingStateSyncWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        val outcome = EntryPointAccessors.fromApplication(applicationContext, ReadingStateSyncEntryPoint::class.java)
            .scheduler().retryPending()
        return if (outcome) Result.success() else Result.retry()
    }
}
