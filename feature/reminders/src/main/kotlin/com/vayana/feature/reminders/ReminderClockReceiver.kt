package com.vayana.feature.reminders

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.work.ExistingWorkPolicy
import androidx.work.OneTimeWorkRequest
import androidx.work.WorkManager
import dagger.hilt.android.EntryPointAccessors
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.first
import java.time.*
import java.util.concurrent.TimeUnit

/** Re-anchor pending local-time reminders after a time/zone change, even with no activity open. */
class ReminderClockReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val pending = goAsync()
        CoroutineScope(Dispatchers.IO).launch {
            try {
                val settings = EntryPointAccessors.fromApplication(context.applicationContext, RemindersEntryPoint::class.java).settingsRepository().snapshot.first()
                val now = ZonedDateTime.now(ZoneId.systemDefault())
                for (reading in listOf(true, false)) {
                    if (if (reading) !settings.readingReminderEnabled else !settings.borrowRemindersEnabled) continue
                    val worker = if (reading) ReadingReminderWorker::class.java else BorrowReminderWorker::class.java
                    val request = OneTimeWorkRequest.Builder(worker).setInitialDelay(nextReminderDelay(if (reading) settings.readingReminderHour else 9, now).toMillis(), TimeUnit.MILLISECONDS).build()
                    WorkManager.getInstance(context).enqueueUniqueWork(if (reading) "reminders.reading" else "reminders.borrowed", ExistingWorkPolicy.REPLACE, request).result.get()
                }
            } catch (failure: Exception) {
                android.util.Log.w("Vayana reminders", "Could not reschedule after clock change", failure)
            } finally { pending.finish() }
        }
    }
}
