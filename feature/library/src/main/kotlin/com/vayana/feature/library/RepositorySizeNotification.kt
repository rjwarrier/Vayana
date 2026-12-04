package com.vayana.feature.library

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.text.format.Formatter
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.vayana.core.resources.R
import com.vayana.core.sync.setup.SyncRepositorySizeInfo

/** Warns that the sync repository has outgrown GitHub's recommended size; quietly skipped without permission. */
internal object RepositorySizeNotification {
    private const val ChannelId = "sync_storage"
    private const val NotificationId = 0x5153

    fun post(context: Context, size: SyncRepositorySizeInfo) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            return
        }
        if (!NotificationManagerCompat.from(context).areNotificationsEnabled()) return
        context.getSystemService(NotificationManager::class.java).createNotificationChannel(
            NotificationChannel(ChannelId, context.getString(R.string.sync_repository_too_big_channel), NotificationManager.IMPORTANCE_DEFAULT),
        )
        val openApp = context.packageManager.getLaunchIntentForPackage(context.packageName)?.let { intent ->
            PendingIntent.getActivity(context, NotificationId, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        }
        val body = context.getString(R.string.sync_repository_too_big_body)
        val notification = NotificationCompat.Builder(context, ChannelId)
            .setSmallIcon(R.drawable.ic_notification_reminder)
            .setContentTitle(context.getString(R.string.sync_repository_too_big_title, Formatter.formatShortFileSize(context, size.bytes)))
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setContentIntent(openApp)
            .setAutoCancel(true)
            .build()
        NotificationManagerCompat.from(context).notify(NotificationId, notification)
    }
}
