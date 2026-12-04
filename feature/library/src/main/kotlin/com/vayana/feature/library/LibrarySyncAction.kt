package com.vayana.feature.library

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.res.stringResource
import com.vayana.core.designsystem.component.VayanaDropdownMenu
import com.vayana.core.designsystem.component.VayanaMenuGroup
import com.vayana.core.designsystem.component.VayanaMenuItem
import com.vayana.core.designsystem.dialog.ExpressiveDialogHeader
import com.vayana.core.designsystem.dialog.ExpressiveDialogSurface
import com.vayana.core.designsystem.theme.DisplayProfile
import com.vayana.core.designsystem.theme.isMonochromeEink
import com.vayana.core.designsystem.theme.LocalDisplayProfile
import com.vayana.core.designsystem.theme.VayanaCircularProgressIndicator
import com.vayana.core.designsystem.tokens.*
import com.vayana.core.resources.R
import kotlinx.coroutines.launch

private enum class LibrarySyncBadge {
    SUCCESS,
    FAILED,
    RECOMMENDED,
}

/** Shared toolbar action and sync feedback for Library and Desk. */
@Composable
internal fun LibrarySyncAction(
    fullSyncRecommended: Boolean,
    syncProgress: GitHubSyncProgressState?,
    onSyncProgressDismissed: () -> Unit,
    onSyncNow: suspend (Boolean, GitHubSyncMode) -> GitHubSyncNowResult,
    snackbarHostState: SnackbarHostState,
    modifier: Modifier = Modifier,
    embedded: Boolean = false,
) {
    val context = LocalContext.current
    val rootView = LocalView.current
    val coroutineScope = rememberCoroutineScope()
    var syncExpanded by remember { mutableStateOf(false) }
    var syncRunning by remember { mutableStateOf(false) }
    var syncBadge by remember { mutableStateOf<LibrarySyncBadge?>(null) }
    // The progress sheet can be put away while a sync runs; the Sync button brings it back.
    var progressSheetHidden by remember { mutableStateOf(false) }
    // A sync started from Library still shows as running on Desk, and the other way round.
    val syncInProgress = syncRunning || syncProgress?.isRunning == true
    var initialSyncConfirmationMessage by remember { mutableStateOf<String?>(null) }
    val syncStartedMessage = stringResource(R.string.library_sync_started)
    val showProgressDescription = stringResource(R.string.library_sync_show_progress_content_description)
    val syncProgressOnlyCompleteMessage = stringResource(R.string.library_sync_progress_only_complete)
    val syncProgressOnlyConflictsMessage = stringResource(R.string.library_sync_progress_only_conflicts)
    val syncProgressOnlyFailedMessage = stringResource(R.string.library_sync_progress_only_failed)
    val syncDisabledMessage = stringResource(R.string.library_sync_disabled)
    val syncConfigMissingMessage = stringResource(R.string.library_sync_config_missing)
    val syncCompleteMessage = stringResource(R.string.library_sync_complete)
    val syncNewerBuildMessage = stringResource(R.string.library_sync_newer_build)
    val syncOlderBuildMessage = stringResource(R.string.library_sync_older_build)
    val syncOlderUnknownBuildMessage = stringResource(R.string.library_sync_older_build_unknown_version)
    val unknownSyncDevice = stringResource(R.string.sync_status_unknown_device)
    val syncCompleteWithCloudMessage = stringResource(R.string.library_sync_complete_with_cloud)
    val syncPartialMessage = stringResource(R.string.library_sync_partial)
    val syncConflictMessage = stringResource(R.string.library_sync_conflicts)
    val syncPullFailedMessage = stringResource(R.string.library_sync_pull_failed)
    val syncMetadataFailedMessage = stringResource(R.string.library_sync_metadata_failed)
    val initialSyncConfirmationTitle = stringResource(R.string.library_sync_initial_confirm_title)
    val initialSyncConfirmationBody = stringResource(R.string.library_sync_initial_confirm_body)
    val initialSyncConfirmationDetail = stringResource(R.string.library_sync_initial_confirm_detail)
    val initialSyncConfirm = stringResource(R.string.library_sync_initial_confirm_yes)
    val initialSyncCancel = stringResource(R.string.library_sync_initial_confirm_no)
    val displayedSyncBadge = when {
        syncBadge == LibrarySyncBadge.FAILED -> LibrarySyncBadge.FAILED
        fullSyncRecommended -> LibrarySyncBadge.RECOMMENDED
        else -> syncBadge
    }

    suspend fun runSyncNow(allowInitialSync: Boolean, mode: GitHubSyncMode) {
        snackbarHostState.currentSnackbarData?.dismiss()
        syncBadge = null
        val startedSnackbar = coroutineScope.launch {
            snackbarHostState.showSnackbar(syncStartedMessage)
        }
        val keepScreenOnBeforeSync = rootView.keepScreenOn
        if (mode == GitHubSyncMode.FULL) rootView.keepScreenOn = true
        val result = try {
            onSyncNow(allowInitialSync, mode)
        } finally {
            if (mode == GitHubSyncMode.FULL) rootView.keepScreenOn = keepScreenOnBeforeSync
        }
        when (result) {
            is GitHubSyncNowResult.Complete -> {
                syncBadge = if (result.pullFailed || !result.metadataSynced || result.failed > 0) {
                    LibrarySyncBadge.FAILED
                } else {
                    LibrarySyncBadge.SUCCESS
                }
                startedSnackbar.cancel()
                snackbarHostState.currentSnackbarData?.dismiss()
                val message = if (mode == GitHubSyncMode.READING_PROGRESS_ONLY) {
                    when {
                        result.pullFailed || !result.metadataSynced -> syncProgressOnlyFailedMessage.format(result.failureMessage?.syncFailureHeadline()?.resolve(context.resources).orEmpty())
                        result.conflicts > 0 -> syncProgressOnlyConflictsMessage.format(
                            result.progressUpdated,
                            result.progressUploaded,
                            result.conflicts,
                        )
                        else -> syncProgressOnlyCompleteMessage.format(result.progressUpdated, result.progressUploaded)
                    }
                } else {
                    when {
                        result.pullFailed -> syncPullFailedMessage.format(result.failureMessage?.syncFailureHeadline()?.resolve(context.resources).orEmpty())
                        !result.metadataSynced -> syncMetadataFailedMessage.format(
                            result.uploaded,
                            result.failed,
                            result.failureMessage?.syncFailureHeadline()?.resolve(context.resources).orEmpty(),
                        )
                        result.conflicts > 0 -> syncConflictMessage.format(result.uploaded, result.progressUpdated, result.conflicts)
                        result.failed == 0 && (result.cloudBooksCreated > 0 || result.cloudBooksUpdated > 0) -> syncCompleteWithCloudMessage.format(
                            result.cloudBooksCreated,
                            result.cloudBooksUpdated,
                            result.uploaded,
                            result.progressUpdated,
                        )
                        result.failed == 0 -> syncCompleteMessage.format(result.uploaded, result.progressUpdated)
                        else -> syncPartialMessage.format(result.uploaded, result.failed, result.progressUpdated)
                    }
                }
                snackbarHostState.showSnackbar(message)
                result.newerRemoteBuild?.let { newer ->
                    snackbarHostState.showSnackbar(
                        syncNewerBuildMessage.format(newer.deviceLabel ?: unknownSyncDevice, newer.versionName, newer.buildNumber),
                    )
                }
                result.olderRemoteBuild?.let { older ->
                    val device = older.deviceLabel ?: unknownSyncDevice
                    snackbarHostState.showSnackbar(
                        if (older.versionName.isBlank()) syncOlderUnknownBuildMessage.format(device)
                        else syncOlderBuildMessage.format(device, older.versionName),
                    )
                }
            }
            is GitHubSyncNowResult.InitialSyncConfirmationRequired -> {
                syncBadge = LibrarySyncBadge.FAILED
                startedSnackbar.cancel()
                snackbarHostState.currentSnackbarData?.dismiss()
                initialSyncConfirmationMessage = result.message?.resolve(context.resources)
            }
            GitHubSyncNowResult.SyncDisabled -> {
                syncBadge = LibrarySyncBadge.FAILED
                startedSnackbar.cancel()
                snackbarHostState.currentSnackbarData?.dismiss()
                snackbarHostState.showSnackbar(syncDisabledMessage)
            }
            GitHubSyncNowResult.ConfigIncomplete -> {
                syncBadge = LibrarySyncBadge.FAILED
                startedSnackbar.cancel()
                snackbarHostState.currentSnackbarData?.dismiss()
                snackbarHostState.showSnackbar(syncConfigMissingMessage)
            }
        }
    }

    fun handleSyncNow(mode: GitHubSyncMode = GitHubSyncMode.FULL, allowInitialSync: Boolean = false) {
        if (syncRunning) return
        coroutineScope.launch {
            syncRunning = true
            progressSheetHidden = false
            try {
                runSyncNow(allowInitialSync, mode)
            } finally {
                syncRunning = false
            }
        }
    }

    Box(modifier = modifier, propagateMinConstraints = true) {
        LibrarySyncTopBarIconButton(
            // While syncing, the button shows the progress sheet again instead of offering another sync.
            onClick = { if (syncInProgress) progressSheetHidden = false else syncExpanded = true },
            enabled = true,
            badge = displayedSyncBadge.takeUnless { syncInProgress },
            embedded = embedded,
            hint = stringResource(when {
                syncInProgress -> R.string.library_sync_show_progress_content_description
                displayedSyncBadge == LibrarySyncBadge.RECOMMENDED -> R.string.library_full_sync_recommended_content_description
                else -> R.string.library_sync_now_content_description
            }),
        ) {
            if (syncInProgress) {
                VayanaCircularProgressIndicator(
                    modifier = Modifier
                        .size(Sizes.icon)
                        .semantics { contentDescription = showProgressDescription },
                )
            } else {
                Icon(
                    imageVector = Icons.Outlined.Sync,
                    contentDescription = stringResource(
                        if (displayedSyncBadge == LibrarySyncBadge.RECOMMENDED) {
                            R.string.library_full_sync_recommended_content_description
                        } else {
                            R.string.library_sync_now_content_description
                        },
                    ),
                    modifier = Modifier.size(Sizes.icon),
                )
            }
        }
        VayanaDropdownMenu(
            expanded = syncExpanded,
            onDismissRequest = { syncExpanded = false },
            groups = listOf(
                VayanaMenuGroup(
                    listOf(
                        VayanaMenuItem(
                            label = stringResource(R.string.library_sync_all),
                            icon = Icons.Outlined.Sync,
                            onClick = { handleSyncNow(GitHubSyncMode.FULL) },
                        ),
                        VayanaMenuItem(
                            label = stringResource(R.string.library_sync_reading_progress_only),
                            icon = Icons.Outlined.AutoStories,
                            onClick = { handleSyncNow(GitHubSyncMode.READING_PROGRESS_ONLY) },
                        ),
                    ),
                ),
            ),
        )
    }
    // A sync that ends while its sheet is put away: a failure brings the sheet back so its reason can be read; a
    // success just clears it (the snackbar already says so).
    val finishedWhileHidden = syncProgress?.takeIf { progressSheetHidden && !it.isRunning }
    LaunchedEffect(finishedWhileHidden) {
        val finished = finishedWhileHidden ?: return@LaunchedEffect
        if (finished.step == GitHubSyncProgressStep.FAILED) progressSheetHidden = false else onSyncProgressDismissed()
    }
    if (syncProgress != null && !progressSheetHidden) {
        GitHubSyncProgressSheet(
            progress = syncProgress,
            // Tapping outside, swiping down or Back only puts a running sync's sheet away; once it has finished,
            // closing clears it.
            onDismissRequest = {
                if (syncProgress.isRunning) progressSheetHidden = true else onSyncProgressDismissed()
            },
        )
    }

    initialSyncConfirmationMessage?.let { message ->
        ExpressiveDialogSurface(onDismissRequest = { initialSyncConfirmationMessage = null }) {
            ExpressiveDialogHeader(
                icon = Icons.Outlined.Sync,
                title = initialSyncConfirmationTitle,
                supportingText = initialSyncConfirmationBody,
                containerColor = MaterialTheme.colorScheme.primaryContainer,
                contentColor = MaterialTheme.colorScheme.onPrimaryContainer,
            )
            if (message.isNotBlank()) {
                Surface(
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(Radii.medium),
                    color = MaterialTheme.colorScheme.surfaceContainer,
                    border = BorderStroke(Strokes.outline, MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.35f)),
                ) {
                    Text(
                        text = initialSyncConfirmationDetail.format(message),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(Spacing.md),
                    )
                }
            }
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(Spacing.sm, Alignment.End),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                FilledTonalButton(
                    onClick = { initialSyncConfirmationMessage = null },
                    shape = Radii.buttonShape,
                ) {
                    Text(initialSyncCancel)
                }
                Button(
                    onClick = {
                        initialSyncConfirmationMessage = null
                        handleSyncNow(allowInitialSync = true)
                    },
                    shape = Radii.buttonShape,
                ) {
                    Text(initialSyncConfirm)
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun LibrarySyncTopBarIconButton(
    onClick: () -> Unit,
    enabled: Boolean,
    badge: LibrarySyncBadge?,
    embedded: Boolean,
    hint: String,
    modifier: Modifier = Modifier,
    content: @Composable () -> Unit,
) {
    val touchSize = if (LocalDisplayProfile.current == DisplayProfile.E_INK) Sizes.touchTargetEink else Sizes.touchTarget
    TooltipBox(
        positionProvider = TooltipDefaults.rememberTooltipPositionProvider(TooltipAnchorPosition.Above),
        tooltip = { PlainTooltip { Text(hint) } },
        state = rememberTooltipState(),
    ) {
        Box(modifier = modifier.size(touchSize)) {
            Surface(
                modifier = Modifier.fillMaxSize(),
                shape = CircleShape,
                color = if (embedded) Color.Transparent else MaterialTheme.colorScheme.surfaceContainerLow,
                contentColor = MaterialTheme.colorScheme.onSurface.copy(alpha = if (enabled) 1f else 0.42f),
                border = if (embedded) null else BorderStroke(
                    if (isMonochromeEink()) Strokes.hairlineEink else Strokes.outline,
                    MaterialTheme.colorScheme.outlineVariant,
                ),
            ) {
                IconButton(
                    onClick = onClick,
                    enabled = enabled,
                    modifier = Modifier.fillMaxSize(),
                ) {
                    content()
                }
            }
            if (badge != null) {
                LibrarySyncStatusBadge(
                    badge = badge,
                    modifier = Modifier.align(Alignment.TopEnd),
                )
            }
        }
    }
}

@Composable
private fun LibrarySyncStatusBadge(
    badge: LibrarySyncBadge,
    modifier: Modifier = Modifier,
) {
    val containerColor = when (badge) {
        LibrarySyncBadge.SUCCESS -> MaterialTheme.colorScheme.primary
        LibrarySyncBadge.FAILED -> MaterialTheme.colorScheme.error
        LibrarySyncBadge.RECOMMENDED -> MaterialTheme.colorScheme.tertiary
    }
    val contentColor = when (badge) {
        LibrarySyncBadge.SUCCESS -> MaterialTheme.colorScheme.onPrimary
        LibrarySyncBadge.FAILED -> MaterialTheme.colorScheme.onError
        LibrarySyncBadge.RECOMMENDED -> MaterialTheme.colorScheme.onTertiary
    }
    val icon = when (badge) {
        LibrarySyncBadge.SUCCESS -> Icons.Outlined.Check
        LibrarySyncBadge.FAILED -> Icons.Outlined.Close
        LibrarySyncBadge.RECOMMENDED -> null
    }
    Surface(
        modifier = modifier.size(if (badge == LibrarySyncBadge.RECOMMENDED) Sizes.iconSmall / 2 else Sizes.iconSmall),
        shape = CircleShape,
        color = containerColor,
        contentColor = contentColor,
        tonalElevation = Elevations.level1,
    ) {
        Box(contentAlignment = Alignment.Center) {
            if (icon != null) {
                Icon(
                    imageVector = icon,
                    contentDescription = null,
                    modifier = Modifier.size(Sizes.swatchSmall),
                )
            }
        }
    }
}
