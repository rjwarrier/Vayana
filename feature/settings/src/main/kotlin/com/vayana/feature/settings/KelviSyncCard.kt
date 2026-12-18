package com.vayana.feature.settings

import android.content.Context
import android.content.Intent
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.core.net.toUri
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.vayana.core.kelvi.KelviStatus
import com.vayana.core.kelvi.KelviSync
import com.vayana.core.resources.R
import com.vayana.core.designsystem.tokens.Spacing
import dagger.hilt.android.lifecycle.HiltViewModel
import java.text.DateFormat
import java.util.Date
import javax.inject.Inject
import kotlinx.coroutines.launch
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.stateIn

@HiltViewModel
internal class KelviSyncViewModel @Inject constructor(private val sync: KelviSync,
    availability: com.vayana.core.kelvi.KelviAvailability) : ViewModel() {
    val installed = availability.installed.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), false)
    val status = sync.status
    val details = sync.details
    fun refresh() { viewModelScope.launch { sync.syncNow() } }
}

@Composable
internal fun KelviSyncCard(viewModel: KelviSyncViewModel = hiltViewModel()) {
    val installed by viewModel.installed.collectAsStateWithLifecycle()
    if (!installed) return
    val status by viewModel.status.collectAsStateWithLifecycle()
    val details by viewModel.details.collectAsStateWithLifecycle()
    val context = LocalContext.current
    Surface(modifier = Modifier.fillMaxWidth(), shape = MaterialTheme.shapes.large,
        color = MaterialTheme.colorScheme.surfaceContainerLow) {
        Column(Modifier.padding(Spacing.lg), verticalArrangement = Arrangement.spacedBy(Spacing.sm)) {
            Text(stringResource(R.string.kelvi_sync_title), style = MaterialTheme.typography.titleMedium)
            Text(stringResource(when (status) {
                KelviStatus.NOT_INSTALLED -> R.string.kelvi_sync_missing
                KelviStatus.PERMISSION_DENIED -> R.string.kelvi_sync_permission
                KelviStatus.FAILED -> R.string.kelvi_sync_failed
                KelviStatus.CONNECTED -> R.string.kelvi_sync_connected
                else -> R.string.kelvi_sync_summary
            }), style = MaterialTheme.typography.bodyMedium)
            if (status == KelviStatus.CONNECTED) Text(stringResource(R.string.kelvi_sync_summary))
            if (details.lastSuccessAt > 0) {
                Text(stringResource(R.string.kelvi_sync_last_success,
                    DateFormat.getDateTimeInstance(DateFormat.SHORT, DateFormat.SHORT).format(Date(details.lastSuccessAt))))
                Text(stringResource(R.string.kelvi_sync_counts, details.books, details.sessions))
            }
            Button(onClick = viewModel::refresh, enabled = !details.syncing) {
                Text(stringResource(R.string.kelvi_sync_now))
            }
            if (details.syncing) {
                Text(stringResource(R.string.reader_sync_dot_syncing))
                LinearProgressIndicator(modifier = Modifier.fillMaxWidth())
            }
            TextButton(onClick = { openKelvi(context) }) { Text(stringResource(R.string.kelvi_open)) }
        }
    }
}

private fun openKelvi(context: Context) {
    val intent = context.packageManager.getLaunchIntentForPackage("com.mj.kelvi")
        ?: Intent(Intent.ACTION_VIEW, "https://github.com/rjwarrier/Kelvi/releases".toUri())
    runCatching { context.startActivity(intent) }
}
