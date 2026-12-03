package com.vayana.feature.library

import android.content.Context
import com.vayana.core.sync.progress.PendingReadingStateSync
import com.vayana.core.sync.progress.ReadingStateRetry
import androidx.work.*
import androidx.work.testing.WorkManagerTestInitHelper
import kotlin.test.BeforeTest
import kotlin.test.AfterTest
import kotlin.test.assertEquals
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlin.test.Test
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [28], manifest = Config.NONE)
class PendingReadingStateSyncTest {
    @Test fun pendingUploadSurvivesRecreationAndOlderUploadCannotClearNewerEdits() {
        val context = RuntimeEnvironment.getApplication() as Context
        context.getSharedPreferences("pending_reading_state_sync", Context.MODE_PRIVATE).edit().clear().commit()
        val first = PendingReadingStateSync(context)
        assertTrue(first.mark())
        val uploading = assertNotNull(first.token())
        val restarted = PendingReadingStateSync(context)
        assertNotNull(restarted.token())
        assertFalse(restarted.mark())
        assertFalse(restarted.clear(uploading))
        assertTrue(restarted.clear(assertNotNull(restarted.token())))
        assertNull(PendingReadingStateSync(context).token())
    }
}

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [28], manifest = Config.NONE)
class ReadingStateRetryWorkTest {
    private val context: Context get() = RuntimeEnvironment.getApplication()
    @BeforeTest fun setup() {
        val factory = object : WorkerFactory() {
            override fun createWorker(context: Context, name: String, parameters: WorkerParameters): ListenableWorker =
                object : CoroutineWorker(context, parameters) {
                    override suspend fun doWork(): Result = awaitCancellation()
                }
        }
        WorkManagerTestInitHelper.initializeTestWorkManager(context, Configuration.Builder().setWorkerFactory(factory).build())
    }
    @AfterTest fun close() {
        WorkManager.getInstance(context).cancelAllWork().result.get()
        WorkManagerTestInitHelper.closeWorkDatabase()
    }

    @Test fun retryNeedsConnectivityAndNeverCancelsAnActiveUpload() = runBlocking {
        val manager = WorkManager.getInstance(context)
        ReadingStateRetry(context).enqueue()
        val first = manager.getWorkInfosForUniqueWork("reading-state-upload").get().single()
        assertEquals(NetworkType.CONNECTED, first.constraints.requiredNetworkType)
        val driver = requireNotNull(WorkManagerTestInitHelper.getTestDriver(context))
        driver.setInitialDelayMet(first.id)
        driver.setAllConstraintsMet(first.id)
        withTimeout(10_000) {
            manager.getWorkInfosForUniqueWorkFlow("reading-state-upload").first { jobs ->
                jobs.any { it.id == first.id && it.state == WorkInfo.State.RUNNING }
            }
        }
        ReadingStateRetry(context).enqueue()
        val jobs = manager.getWorkInfosForUniqueWork("reading-state-upload").get()
        assertEquals(2, jobs.size)
        assertEquals(WorkInfo.State.RUNNING, jobs.single { it.id == first.id }.state)
        assertEquals(WorkInfo.State.BLOCKED, jobs.single { it.id != first.id }.state)
    }
}
