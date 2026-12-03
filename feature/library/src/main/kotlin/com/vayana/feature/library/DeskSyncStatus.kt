package com.vayana.feature.library

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import com.vayana.core.resources.R
import com.vayana.core.sync.progress.ReadingStateSyncStatus

@Composable
internal fun DeskSyncStatus(status: ReadingStateSyncStatus, onRetry: () -> Unit) {
    val text = when (status) {
        ReadingStateSyncStatus.SYNCING -> R.string.desk_sync_syncing
        ReadingStateSyncStatus.SYNCED -> R.string.desk_sync_synced
        ReadingStateSyncStatus.WAITING -> R.string.desk_sync_waiting
        ReadingStateSyncStatus.FAILED -> R.string.desk_sync_failed
        ReadingStateSyncStatus.SETUP_REQUIRED -> R.string.desk_sync_setup
        else -> return
    }
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically) {
        Text(stringResource(text), Modifier.weight(1f), style = MaterialTheme.typography.labelSmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant)
        if (status == ReadingStateSyncStatus.FAILED || status == ReadingStateSyncStatus.WAITING) {
            TextButton(onClick = onRetry) { Text(stringResource(R.string.desk_sync_retry)) }
        }
    }
}
