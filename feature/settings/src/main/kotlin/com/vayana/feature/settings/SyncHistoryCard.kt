package com.vayana.feature.settings

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.CleaningServices
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import com.vayana.core.designsystem.component.asString
import com.vayana.core.designsystem.theme.VayanaCircularProgressIndicator
import com.vayana.core.designsystem.theme.vayanaAnimateContentSize
import com.vayana.core.designsystem.tokens.Elevations
import com.vayana.core.designsystem.tokens.Paddings
import com.vayana.core.designsystem.tokens.Radii
import com.vayana.core.designsystem.tokens.Sizes
import com.vayana.core.designsystem.tokens.Spacing
import com.vayana.core.resources.R
import com.vayana.core.sync.setup.SyncHistoryCompactionOutcome
import com.vayana.core.sync.setup.SyncHistoryCompactor
import dagger.hilt.android.lifecycle.HiltViewModel
import javax.inject.Inject
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

@HiltViewModel
internal class SyncHistoryViewModel @Inject constructor(
    private val compactor: SyncHistoryCompactor,
) : ViewModel() {
    private val _state = MutableStateFlow<SyncHistoryState>(SyncHistoryState.Idle)
    val state: StateFlow<SyncHistoryState> = _state.asStateFlow()

    fun compact() {
        if (_state.value == SyncHistoryState.Working) return
        viewModelScope.launch {
            _state.value = SyncHistoryState.Working
            _state.value = SyncHistoryState.Finished(compactor.compact())
        }
    }

    fun dismiss() {
        if (_state.value != SyncHistoryState.Working) _state.value = SyncHistoryState.Idle
    }
}

internal sealed interface SyncHistoryState {
    data object Idle : SyncHistoryState
    data object Working : SyncHistoryState
    data class Finished(val outcome: SyncHistoryCompactionOutcome) : SyncHistoryState
}

/** Settings, Sync: squashes the sync repository's history, after the reader confirms. */
@Composable
internal fun SyncHistoryCard(viewModel: SyncHistoryViewModel = hiltViewModel()) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    var confirming by remember { mutableStateOf(false) }
    val working = state == SyncHistoryState.Working
    Surface(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(Radii.large),
        color = MaterialTheme.colorScheme.surfaceContainerLow,
        tonalElevation = Elevations.none,
    ) {
        Column(
            modifier = Modifier
                .padding(Paddings.card)
                .vayanaAnimateContentSize(),
            verticalArrangement = Arrangement.spacedBy(Spacing.md),
        ) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Spacing.md)) {
                SettingsIconBubble(icon = Icons.Outlined.CleaningServices, selected = false)
                Column(modifier = Modifier.weight(1f)) {
                    Text(stringResource(R.string.settings_sync_history_title), style = MaterialTheme.typography.titleMedium)
                    Text(
                        stringResource(R.string.settings_sync_history_subtitle),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
            FilledTonalButton(onClick = { confirming = true }, enabled = !working, modifier = Modifier.fillMaxWidth()) {
                if (working) {
                    VayanaCircularProgressIndicator(modifier = Modifier.size(Sizes.iconSmall))
                } else {
                    Icon(Icons.Outlined.CleaningServices, contentDescription = null, modifier = Modifier.size(Sizes.iconSmall))
                }
                Text(stringResource(R.string.settings_sync_history_action), modifier = Modifier.padding(start = Spacing.xs))
            }
            (state as? SyncHistoryState.Finished)?.outcome?.let { outcome ->
                BackupStatusRow(
                    message = when (outcome) {
                        SyncHistoryCompactionOutcome.Done -> stringResource(R.string.settings_sync_history_done)
                        SyncHistoryCompactionOutcome.MissingConfig -> stringResource(R.string.settings_sync_history_missing_config)
                        SyncHistoryCompactionOutcome.BranchMoved -> stringResource(R.string.settings_sync_history_branch_moved)
                        is SyncHistoryCompactionOutcome.Failed -> outcome.message.asString()
                    },
                    isError = outcome != SyncHistoryCompactionOutcome.Done,
                    onDismiss = viewModel::dismiss,
                )
            }
        }
    }
    if (confirming) {
        AlertDialog(
            onDismissRequest = { confirming = false },
            title = { Text(stringResource(R.string.settings_sync_history_confirm_title)) },
            text = { Text(stringResource(R.string.settings_sync_history_confirm_body)) },
            confirmButton = {
                TextButton(onClick = {
                    confirming = false
                    viewModel.compact()
                }) { Text(stringResource(R.string.settings_sync_history_confirm_yes)) }
            },
            dismissButton = {
                TextButton(onClick = { confirming = false }) { Text(stringResource(android.R.string.cancel)) }
            },
        )
    }
}
