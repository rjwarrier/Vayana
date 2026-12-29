package com.vayana.feature.settings

import android.Manifest
import android.content.pm.PackageManager
import android.content.res.Resources
import android.net.Uri
import android.os.Build
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import android.text.format.Formatter
import androidx.compose.animation.AnimatedContent
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowRight
import androidx.compose.material.icons.outlined.AutoStories
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.FileDownload
import androidx.compose.material.icons.outlined.FileUpload
import androidx.compose.material.icons.outlined.FormatSize
import androidx.compose.material.icons.outlined.MoreVert
import androidx.compose.material.icons.outlined.Restore
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.material3.rememberTopAppBarState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalResources
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.core.content.ContextCompat
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.vayana.core.datastore.settings.ChoiceSetting
import com.vayana.core.datastore.settings.ImportedFont
import com.vayana.core.datastore.settings.Setting
import com.vayana.core.datastore.settings.SettingsRegistry
import com.vayana.core.datastore.settings.SettingsSnapshot
import com.vayana.core.datastore.settings.valueFor
import com.vayana.core.designsystem.component.asString
import com.vayana.core.designsystem.sharecard.ShareProfileNameCard
import com.vayana.core.designsystem.sharecard.ShareSealCard
import com.vayana.core.designsystem.theme.DisplayProfile
import com.vayana.core.designsystem.theme.LocalFloatingNavigationInset
import com.vayana.core.designsystem.theme.PagedLazyColumn
import com.vayana.core.designsystem.theme.VayanaCircularProgressIndicator
import com.vayana.core.designsystem.theme.vayanaAnimateContentSize
import com.vayana.core.designsystem.theme.vayanaContentTransform
import com.vayana.core.designsystem.tokens.Elevations
import com.vayana.core.designsystem.tokens.Paddings
import com.vayana.core.designsystem.tokens.Radii
import com.vayana.core.designsystem.tokens.Sizes
import com.vayana.core.designsystem.tokens.Spacing
import com.vayana.core.designsystem.tokens.Strokes
import com.vayana.core.resources.R
import kotlinx.coroutines.launch

internal val SettingsPagePadding = Paddings.screenHorizontal
private val SettingsContentMaxWidth = Sizes.settingsContentMaxWidth
private val SettingsTwoColumnBreakpoint = Sizes.twoColumnBreakpoint
internal val SettingsCategoryBadgeSize = Sizes.badge
internal const val VAYANA_GITHUB_URL = "https://github.com/rjwarrier/Vayana"
internal const val VAYANA_RELEASES_URL = "https://github.com/rjwarrier/Vayana/releases"
internal const val VAYANA_SUPPORT_URL = "https://www.buymeacoffee.com/ranjithj"

@Composable
fun SettingsRoute(
    onBack: () -> Unit,
    onHelpClick: () -> Unit,
    onDiagnosticsClick: () -> Unit,
    onDataUsageClick: () -> Unit,
    onPrivacyClick: () -> Unit,
    modifier: Modifier = Modifier,
    onOpenLibrary: () -> Unit = {},
) {
    val viewModel: SettingsViewModel = hiltViewModel()
    val settings by viewModel.settings.collectAsStateWithLifecycle()
    val backupState by viewModel.backupState.collectAsStateWithLifecycle()
    val automaticBackup by viewModel.automaticBackup.collectAsStateWithLifecycle()
    val backupFolderFiles by viewModel.backupFolderFiles.collectAsStateWithLifecycle()
    val restorePreview by viewModel.restorePreview.collectAsStateWithLifecycle()
    val githubSyncSettingsTransferState by viewModel.githubSyncSettingsTransferState.collectAsStateWithLifecycle()
    val githubConnectionTestState by viewModel.githubConnectionTestState.collectAsStateWithLifecycle()
    val pendingCloudDeletions by viewModel.pendingCloudDeletions.collectAsStateWithLifecycle()
    val readerFontImportState by viewModel.readerFontImportState.collectAsStateWithLifecycle()
    val manualUpdateCheck by viewModel.manualUpdateCheck.collectAsStateWithLifecycle()
    val requestNotificationPermission = rememberNotificationPermissionRequest()
    LaunchedEffect(settings.readingReminderEnabled) {
        if (settings.readingReminderEnabled) requestNotificationPermission()
    }

    SettingsScreen(
        modifier = modifier,
        settings = settings,
        backupState = backupState,
        automaticBackup = automaticBackup,
        backupFolderFiles = backupFolderFiles,
        restorePreview = restorePreview,
        githubSyncSettingsTransferState = githubSyncSettingsTransferState,
        githubConnectionTestState = githubConnectionTestState,
        pendingCloudDeletions = pendingCloudDeletions,
        readerFontImportState = readerFontImportState,
        manualUpdateCheck = manualUpdateCheck,
        onCheckUpdatesNow = if (viewModel.updateChecksAvailable) viewModel::checkForUpdatesNow else null,
        onBack = onBack,
        onOpenLibrary = onOpenLibrary,
        onHelpClick = onHelpClick,
        onDiagnosticsClick = onDiagnosticsClick,
        onDataUsageClick = onDataUsageClick,
        onPrivacyClick = onPrivacyClick,
        onUpdate = { setting, value ->
            viewModel.update(setting, value)
            if (setting == SettingsRegistry.BorrowReminders && value == true) requestNotificationPermission()
        },
        onReset = viewModel::reset,
        onResetAll = viewModel::resetAll,
        onResetPage = viewModel::resetSettings,
        onCreateBackup = viewModel::createBackup,
        onChooseAutomaticBackupFolder = viewModel::chooseAutomaticBackupFolder,
        onSetAutomaticBackupKeepCount = viewModel::setAutomaticBackupKeepCount,
        onSetAutomaticBackupFrequency = viewModel::setAutomaticBackupFrequency,
        onDisableAutomaticBackup = viewModel::disableAutomaticBackup,
        onRefreshBackupFolderFiles = viewModel::refreshBackupFolderFiles,
        onPickRestoreFile = viewModel::inspectRestoreFile,
        onConfirmRestore = viewModel::restoreBackup,
        onExportGitHubSyncSettings = viewModel::exportGitHubSyncSettings,
        onImportGitHubSyncSettings = viewModel::importGitHubSyncSettings,
        onTestGitHubConnection = viewModel::testGitHubConnection,
        onImportReaderFont = viewModel::importReaderFont,
        onDownloadMalayalamFont = viewModel::downloadMalayalamFont,
        onSelectReaderCustomFont = viewModel::selectReaderCustomFont,
        onDismissGitHubSyncSettingsTransferState = viewModel::dismissGitHubSyncSettingsTransferState,
        onDismissGitHubConnectionTestState = viewModel::dismissGitHubConnectionTestState,
        onDismissRestorePreview = viewModel::dismissRestorePreview,
        onDismissBackupState = viewModel::dismissBackupState,
        onDismissReaderFontImportState = viewModel::dismissReaderFontImportState,
    )
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun SettingsScreen(
    modifier: Modifier = Modifier,
    settings: SettingsSnapshot,
    backupState: BackupUiState,
    automaticBackup: com.vayana.feature.settings.backup.AutomaticBackupState,
    backupFolderFiles: BackupFolderFilesState,
    restorePreview: RestorePreviewState,
    githubSyncSettingsTransferState: GitHubSyncSettingsTransferState,
    githubConnectionTestState: GitHubConnectionTestState,
    pendingCloudDeletions: Int,
    readerFontImportState: ReaderFontImportState,
    manualUpdateCheck: ManualUpdateCheckState,
    /** Null when this build doesn't check for updates itself (foss); the update controls are then hidden. */
    onCheckUpdatesNow: (() -> Unit)?,
    onBack: () -> Unit,
    onOpenLibrary: () -> Unit,
    onHelpClick: () -> Unit,
    onDiagnosticsClick: () -> Unit,
    onDataUsageClick: () -> Unit,
    onPrivacyClick: () -> Unit,
    onUpdate: (Setting<Any>, Any) -> Unit,
    onReset: (Setting<out Any>) -> Unit,
    onResetAll: () -> Unit,
    onResetPage: (List<Setting<out Any>>) -> Unit,
    onCreateBackup: (Uri) -> Unit,
    onChooseAutomaticBackupFolder: (Uri) -> Unit,
    onSetAutomaticBackupKeepCount: (Int) -> Unit,
    onSetAutomaticBackupFrequency: (com.vayana.feature.settings.backup.AutomaticBackupFrequency) -> Unit,
    onDisableAutomaticBackup: () -> Unit,
    onRefreshBackupFolderFiles: () -> Unit,
    onPickRestoreFile: (Uri) -> Unit,
    onConfirmRestore: (Uri) -> Unit,
    onExportGitHubSyncSettings: (Uri) -> Unit,
    onImportGitHubSyncSettings: (Uri) -> Unit,
    onTestGitHubConnection: () -> Unit,
    onImportReaderFont: (Uri) -> Unit,
    onDownloadMalayalamFont: (MalayalamFont) -> Unit,
    onSelectReaderCustomFont: (String?) -> Unit,
    onDismissGitHubSyncSettingsTransferState: () -> Unit,
    onDismissGitHubConnectionTestState: () -> Unit,
    onDismissReaderFontImportState: () -> Unit,
    onDismissRestorePreview: () -> Unit,
    onDismissBackupState: () -> Unit,
) {
    BoxWithConstraints(modifier = modifier.fillMaxSize()) {
        var editingSettingKey by rememberSaveable { mutableStateOf<String?>(null) }
        var selectedPage by rememberSaveable { mutableStateOf<SettingsPage?>(null) }
        var returnPage by rememberSaveable { mutableStateOf<SettingsPage?>(null) }
        var query by rememberSaveable { mutableStateOf("") }
        var targetKey by rememberSaveable { mutableStateOf<String?>(null) }
        var showResetDialog by remember { mutableStateOf(false) }
        var resetPage by remember { mutableStateOf<SettingsPage?>(null) }
        var menuOpen by remember { mutableStateOf(false) }
        val homeState = rememberLazyListState()
        val searchState = rememberLazyListState()
        val pageStates = SettingsPage.entries.associateWith { rememberLazyListState() }
        val scope = rememberCoroutineScope()
        val resources = LocalResources.current
        val languageTags = resources.configuration.locales.toLanguageTags()
        val searchIndex = remember(resources, languageTags) { SettingsRegistry.all.associateWith { it.searchTokens(resources) } }
        val visibleSettings = remember(query, settings, searchIndex) {
            SettingsRegistry.all.filter { it.isVisibleFor(settings) && settingsSearchMatches(searchIndex.getValue(it), query) }
        }
        val useTwoPane = maxWidth >= SettingsTwoColumnBreakpoint
        val scrollBehavior = TopAppBarDefaults.pinnedScrollBehavior(rememberTopAppBarState())
        val openPage: (SettingsPage, String?) -> Unit = { page, anchor ->
            when (page) {
                SettingsPage.HELP -> onHelpClick()
                SettingsPage.DIAGNOSTICS -> onDiagnosticsClick()
                SettingsPage.PRIVACY -> onPrivacyClick()
                else -> { selectedPage = page; targetKey = anchor; returnPage = null }
            }
        }
        val hub: @Composable (PaddingValues) -> Unit = { padding ->
            SettingsHub(
                contentPadding = padding,
                query = query,
                visibleSettings = visibleSettings,
                settings = settings,
                state = if (query.isBlank()) homeState else searchState,
                selectedPage = selectedPage.takeIf { useTwoPane },
                onQueryChange = { query = it; scope.launch { searchState.scrollToItem(0) } },
                onPageSelected = openPage,
            )
        }
        val destinationContent: @Composable (SettingsPage?, PaddingValues) -> Unit = { page, padding ->
            when (page) {
                null -> if (useTwoPane) {
                    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                        Text(stringResource(R.string.settings_tablet_select_category), style = MaterialTheme.typography.titleMedium)
                    }
                } else hub(padding)
                SettingsPage.ABOUT -> SettingsAboutDetail(padding, pageStates.getValue(page), settings.checkUpdatesOnLaunch,
                    onCheckedChange = { onUpdate(SettingsRegistry.CheckUpdatesOnLaunch.asAny(), it) },
                    manualUpdateCheck = manualUpdateCheck, onCheckNow = onCheckUpdatesNow)
                SettingsPage.STORAGE -> SettingsStorageDetail(padding, pageStates.getValue(page), onDataUsageClick, onPrivacyClick) {
                    openPage(SettingsPage.LIBRARY, SettingsRegistry.RecentlyDeletedRetention.key)
                    returnPage = SettingsPage.STORAGE
                }
                else -> SettingsPageDetail(
                    contentPadding = padding,
                    page = page,
                    showPageTitle = useTwoPane,
                    state = pageStates.getValue(page),
                    targetKey = settingsAnchorFor(page, selectedPage, targetKey),
                    onTargetShown = { if (selectedPage == page) targetKey = null },
                    onEdit = { editingSettingKey = it.key },
                    settings = settings,
                    githubSyncSettingsTransferState = githubSyncSettingsTransferState,
                    githubConnectionTestState = githubConnectionTestState,
                    pendingCloudDeletions = pendingCloudDeletions,
                    readerFontImportState = readerFontImportState,
                    backupState = backupState,
                    automaticBackup = automaticBackup,
                    backupFolderFiles = backupFolderFiles,
                    onUpdate = onUpdate,
                    onReset = onReset,
                    onCreateBackup = onCreateBackup,
                    onChooseAutomaticBackupFolder = onChooseAutomaticBackupFolder,
                    onSetAutomaticBackupKeepCount = onSetAutomaticBackupKeepCount,
                    onSetAutomaticBackupFrequency = onSetAutomaticBackupFrequency,
                    onDisableAutomaticBackup = onDisableAutomaticBackup,
                    onRefreshBackupFolderFiles = onRefreshBackupFolderFiles,
                    onPickRestoreFile = onPickRestoreFile,
                    onDismissBackupState = onDismissBackupState,
                    onExportGitHubSyncSettings = onExportGitHubSyncSettings,
                    onImportGitHubSyncSettings = onImportGitHubSyncSettings,
                    onTestGitHubConnection = onTestGitHubConnection,
                    onImportReaderFont = onImportReaderFont,
                    onDownloadMalayalamFont = onDownloadMalayalamFont,
                    onSelectReaderCustomFont = onSelectReaderCustomFont,
                    onDismissGitHubSyncSettingsTransferState = onDismissGitHubSyncSettingsTransferState,
                    onDismissGitHubConnectionTestState = onDismissGitHubConnectionTestState,
                    onDismissReaderFontImportState = onDismissReaderFontImportState,
                    onOpenLibrary = onOpenLibrary,
                )
            }
        }
        BackHandler(enabled = returnPage != null || (!useTwoPane && selectedPage != null)) {
            selectedPage = returnPage; returnPage = null; targetKey = null
        }
        Scaffold(
            modifier = Modifier.fillMaxSize(),
            topBar = {
                TopAppBar(
                    title = { Text(stringResource(if (useTwoPane) R.string.settings_title else selectedPage?.title ?: R.string.settings_title), style = MaterialTheme.typography.titleLarge) },
                    navigationIcon = {
                        IconButton(onClick = {
                            if (returnPage != null || (!useTwoPane && selectedPage != null)) {
                                selectedPage = returnPage; returnPage = null; targetKey = null
                            } else onBack()
                        }) { Icon(Icons.AutoMirrored.Outlined.ArrowBack, stringResource(R.string.settings_back_content_description)) }
                    },
                    actions = {
                        val canResetPage = selectedPage?.registeredSettings()?.isNotEmpty() == true
                        if (useTwoPane || selectedPage == null || canResetPage) {
                            Box {
                                IconButton(onClick = { menuOpen = true }) { Icon(Icons.Outlined.MoreVert, stringResource(R.string.settings_menu)) }
                                DropdownMenu(expanded = menuOpen, onDismissRequest = { menuOpen = false }) {
                                    DropdownMenuItem(
                                        text = { Text(stringResource(if (canResetPage) R.string.settings_reset_page else R.string.settings_reset_all_content_description)) },
                                        onClick = { menuOpen = false; resetPage = selectedPage.takeIf { canResetPage }; showResetDialog = true },
                                    )
                                    if (useTwoPane && canResetPage) {
                                        DropdownMenuItem(
                                            text = { Text(stringResource(R.string.settings_reset_all_content_description)) },
                                            onClick = { menuOpen = false; resetPage = null; showResetDialog = true },
                                        )
                                    }
                                }
                            }
                        }
                    },
                    scrollBehavior = scrollBehavior,
                    colors = TopAppBarDefaults.topAppBarColors(containerColor = MaterialTheme.colorScheme.background),
                    windowInsets = WindowInsets(0, 0, 0, 0),
                )
            },
            containerColor = MaterialTheme.colorScheme.background,
        ) { padding ->
            if (useTwoPane) {
                Row(Modifier.fillMaxSize()) {
                    Box(Modifier.weight(0.42f)) { hub(padding) }
                    Surface(Modifier.width(Strokes.hairline).fillMaxHeight(), color = MaterialTheme.colorScheme.outlineVariant) {}
                    AnimatedContent(selectedPage, transitionSpec = vayanaContentTransform(), modifier = Modifier.weight(0.58f), label = "TabletSettingsDetail") { page ->
                        destinationContent(page, padding)
                    }
                }
            } else {
                AnimatedContent(selectedPage, transitionSpec = vayanaContentTransform(), label = "SettingsNav") { page -> destinationContent(page, padding) }
            }
        }
        if (showResetDialog) {
            AlertDialog(
                onDismissRequest = { showResetDialog = false },
                title = { Text(resetPage?.let { stringResource(R.string.settings_reset_page_title, stringResource(it.title)) } ?: stringResource(R.string.settings_reset_all_title)) },
                text = { Text(stringResource(if (resetPage == null) R.string.settings_reset_all_body else R.string.settings_reset_page_body)) },
                confirmButton = {
                    TextButton(onClick = {
                        showResetDialog = false
                        val page = resetPage
                        if (page == null) onResetAll() else onResetPage(page.registeredSettings())
                    }) { Text(stringResource(R.string.settings_reset_all_confirm), color = MaterialTheme.colorScheme.error) }
                },
                dismissButton = { TextButton(onClick = { showResetDialog = false }) { Text(stringResource(R.string.settings_reset_all_cancel)) } },
                shape = RoundedCornerShape(Radii.extraLargeIncreased),
            )
        }

        if (backupState == BackupUiState.Restoring) {
            AlertDialog(
                onDismissRequest = {},
                title = { Text(stringResource(R.string.settings_restore_working_title)) },
                text = {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(Spacing.sm),
                    ) {
                        VayanaCircularProgressIndicator(modifier = Modifier.size(Sizes.iconSmall))
                        Text(stringResource(R.string.settings_restore_working))
                    }
                },
                confirmButton = {},
                shape = RoundedCornerShape(Radii.extraLargeIncreased),
                containerColor = MaterialTheme.colorScheme.surfaceContainerHigh,
                tonalElevation = Elevations.shadowLarge,
            )
        }

        when (restorePreview) {
            is RestorePreviewState.Loading -> {
                AlertDialog(
                    onDismissRequest = onDismissRestorePreview,
                    confirmButton = {},
                    text = {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(Spacing.sm),
                        ) {
                            VayanaCircularProgressIndicator(modifier = Modifier.size(Sizes.iconSmall))
                            Text(stringResource(R.string.settings_restore_reading))
                        }
                    },
                    shape = RoundedCornerShape(Radii.extraLargeIncreased),
                    containerColor = MaterialTheme.colorScheme.surfaceContainerHigh,
                    tonalElevation = Elevations.shadowLarge,
                )
            }
            is RestorePreviewState.Failed -> {
                AlertDialog(
                    onDismissRequest = onDismissRestorePreview,
                    icon = {
                        Surface(
                            shape = RoundedCornerShape(Radii.large),
                            color = MaterialTheme.colorScheme.errorContainer,
                            contentColor = MaterialTheme.colorScheme.onErrorContainer,
                        ) {
                            Icon(imageVector = Icons.Outlined.Restore, contentDescription = null, modifier = Modifier.padding(Spacing.md))
                        }
                    },
                    title = { Text(stringResource(R.string.settings_restore_read_error_title)) },
                    text = { Text(restorePreview.message.asString()) },
                    confirmButton = {
                        Button(onClick = onDismissRestorePreview, shape = RoundedCornerShape(Radii.full)) {
                            Text(stringResource(R.string.settings_reset_all_cancel))
                        }
                    },
                    shape = RoundedCornerShape(Radii.extraLargeIncreased),
                    containerColor = MaterialTheme.colorScheme.surfaceContainerHigh,
                    tonalElevation = Elevations.shadowLarge,
                )
            }
            is RestorePreviewState.Ready -> {
                val inspection = restorePreview.inspection
                AlertDialog(
                    onDismissRequest = onDismissRestorePreview,
                    icon = {
                        Surface(
                            shape = RoundedCornerShape(Radii.large),
                            color = if (inspection.isCompatible) {
                                MaterialTheme.colorScheme.errorContainer
                            } else {
                                MaterialTheme.colorScheme.surfaceContainerHighest
                            },
                            contentColor = if (inspection.isCompatible) {
                                MaterialTheme.colorScheme.onErrorContainer
                            } else {
                                MaterialTheme.colorScheme.onSurfaceVariant
                            },
                        ) {
                            Icon(imageVector = Icons.Outlined.Restore, contentDescription = null, modifier = Modifier.padding(Spacing.md))
                        }
                    },
                    title = { Text(stringResource(R.string.settings_restore_review_title)) },
                    text = {
                        Column(modifier = Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(Spacing.sm)) {
                            if (!inspection.isCompatible) {
                                Text(
                                    text = stringResource(R.string.settings_restore_incompatible),
                                    color = MaterialTheme.colorScheme.error,
                                    style = MaterialTheme.typography.bodyMedium,
                                )
                            }
                            Text(
                                text = stringResource(
                                    R.string.settings_restore_summary_created,
                                    inspection.manifest.createdAt.formatBackupDate(),
                                ),
                                style = MaterialTheme.typography.bodyMedium,
                            )
                            if (inspection.manifest.appVersion.isNotBlank()) {
                                Text(
                                    text = stringResource(R.string.settings_restore_summary_app_version, inspection.manifest.appVersion),
                                    style = MaterialTheme.typography.bodyMedium,
                                )
                            }
                            Text(
                                text = stringResource(R.string.settings_restore_summary_books, inspection.bookCount),
                                style = MaterialTheme.typography.bodyMedium,
                            )
                            Text(
                                text = stringResource(R.string.settings_restore_summary_notes, inspection.annotationCount),
                                style = MaterialTheme.typography.bodyMedium,
                            )
                            Text(
                                text = stringResource(R.string.settings_restore_summary_size, inspection.totalBytes.formatByteSize()),
                                style = MaterialTheme.typography.bodyMedium,
                            )
                            Text(
                                text = inspection.importedFontCount?.let { count ->
                                    stringResource(R.string.settings_restore_summary_customizations, count, inspection.pronunciationBookCount)
                                } ?: stringResource(R.string.settings_restore_summary_customizations_missing),
                                style = MaterialTheme.typography.bodyMedium,
                            )
                            HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.25f))
                            Text(
                                text = stringResource(R.string.settings_restore_confirm_body),
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                    },
                    confirmButton = {
                        if (inspection.isCompatible) {
                            Button(
                                onClick = { onConfirmRestore(restorePreview.uri) },
                                shape = RoundedCornerShape(Radii.full),
                                colors = ButtonDefaults.buttonColors(
                                    containerColor = MaterialTheme.colorScheme.error,
                                    contentColor = MaterialTheme.colorScheme.onError,
                                ),
                            ) {
                                Text(stringResource(R.string.settings_restore_confirm_action))
                            }
                        }
                    },
                    dismissButton = {
                        FilledTonalButton(onClick = onDismissRestorePreview, shape = RoundedCornerShape(Radii.full)) {
                            Text(stringResource(R.string.settings_reset_all_cancel))
                        }
                    },
                    shape = RoundedCornerShape(Radii.extraLargeIncreased),
                    containerColor = MaterialTheme.colorScheme.surfaceContainerHigh,
                    tonalElevation = Elevations.shadowLarge,
                )
            }
            RestorePreviewState.Idle -> Unit
        }
        editingSettingKey?.let { key ->
            SettingsRegistry.all.firstOrNull { it.key == key }?.let { setting ->
                SettingEditor(setting, settings.valueFor(setting), onUpdate, onReset) { editingSettingKey = null }
            }
        }

    }
}

@Composable
private fun SettingsHub(
    contentPadding: PaddingValues,
    query: String,
    visibleSettings: List<Setting<out Any>>,
    settings: SettingsSnapshot,
    state: LazyListState,
    selectedPage: SettingsPage?,
    onQueryChange: (String) -> Unit,
    onPageSelected: (SettingsPage, String?) -> Unit,
) {
    val resources = LocalResources.current
    val normalized = query.trim()
    val languageTags = resources.configuration.locales.toLanguageTags()
    val pageMatches = remember(normalized, resources, languageTags) {
        if (normalized.isEmpty()) emptyList() else settingsHomeSections.flatMap { it.pages }.filter { page ->
            settingsSearchMatches(resources.getString(page.title) + " " + resources.getString(page.summary), normalized)
        }
    }
    val customMatches = remember(normalized, resources, languageTags, pageMatches) {
        if (normalized.isEmpty()) emptyList() else settingsCustomSearchEntries.filter { entry ->
            settingsSearchMatches(resources.getString(entry.title) + " " + resources.getString(entry.keywords), normalized)
        }.filterNot { it.page in pageMatches && it.title == it.page.title }
    }
    PagedLazyColumn(
        showPageButtons = false,
        modifier = Modifier.fillMaxSize(),
        state = state,
        contentPadding = settingsContentPadding(contentPadding),
    ) {
        item(key = "search") { SettingsContentContainer { SettingsSearchField(query, onQueryChange) } }
        if (normalized.isEmpty()) {
            settingsHomeSections.forEach { section ->
                item(key = "section-${section.title}") {
                    SettingsContentContainer {
                        Column {
                            SettingsSectionTitle(stringResource(section.title))
                            section.pages.forEachIndexed { index, page ->
                                SettingsConnectedSurface(index, section.pages.size, highlighted = page == selectedPage) {
                                    SettingsNavigationRow(stringResource(page.title), stringResource(page.summary), page.icon()) { onPageSelected(page, null) }
                                }
                            }
                        }
                    }
                }
            }
        } else {
            if (visibleSettings.isEmpty() && pageMatches.isEmpty() && customMatches.isEmpty()) {
                item { SettingsContentContainer { SettingsNoMatches() } }
            }
            items(pageMatches.size, key = { "page-${pageMatches[it]}" }) { index ->
                val page = pageMatches[index]
                SettingsContentContainer {
                    SettingsConnectedSurface(index, pageMatches.size) {
                        SettingsNavigationRow(stringResource(page.title), stringResource(page.summary), page.icon()) { onPageSelected(page, null) }
                    }
                }
            }
            items(customMatches.size, key = { "custom-${customMatches[it].content}" }) { index ->
                val entry = customMatches[index]
                SettingsContentContainer {
                    SettingsConnectedSurface(index, customMatches.size) {
                        SettingsNavigationRow(stringResource(entry.title), stringResource(entry.page.title)) { onPageSelected(entry.page, entry.content.name) }
                    }
                }
            }
            items(visibleSettings.size, key = { visibleSettings[it].key }) { index ->
                val setting = visibleSettings[index]
                val page = setting.settingsPage()
                val section = page.homeSection()
                SettingsContentContainer {
                    SettingsConnectedSurface(index, visibleSettings.size) {
                        SettingsNavigationRow(
                            stringResource(setting.titleRes),
                            stringResource(R.string.settings_search_location, stringResource(section.title), stringResource(page.title)) + " · " + settingValueLabel(setting, settings.valueFor(setting)),
                        ) { onPageSelected(page, setting.key) }
                    }
                }
            }
        }
    }
}

@Composable
private fun settingsContentPadding(contentPadding: PaddingValues) = PaddingValues(
    start = SettingsPagePadding,
    top = contentPadding.calculateTopPadding() + Spacing.md,
    end = SettingsPagePadding,
    bottom = contentPadding.calculateBottomPadding() + Spacing.xl + LocalFloatingNavigationInset.current,
)

@Composable
private fun SettingsStorageDetail(
    contentPadding: PaddingValues,
    state: LazyListState,
    onDataUsageClick: () -> Unit,
    onPrivacyClick: () -> Unit,
    onRetentionClick: () -> Unit,
) {
    PagedLazyColumn(showPageButtons = false, state = state, contentPadding = settingsContentPadding(contentPadding)) {
        item {
            SettingsContentContainer {
                Column {
                    SettingsSectionTitle(stringResource(R.string.settings_page_storage))
                    SettingsConnectedSurface(0, 3) {
                        SettingsNavigationRow(stringResource(R.string.data_usage_title), stringResource(R.string.settings_open_data_usage_subtitle)) { onDataUsageClick() }
                    }
                    SettingsConnectedSurface(1, 3) {
                        SettingsNavigationRow(stringResource(R.string.settings_storage_recognition), stringResource(R.string.settings_storage_recognition_summary)) { onPrivacyClick() }
                    }
                    SettingsConnectedSurface(2, 3) {
                        SettingsNavigationRow(stringResource(R.string.settings_section_retention), stringResource(R.string.settings_storage_retention_summary)) { onRetentionClick() }
                    }
                }
            }
        }
    }
}

@Composable
private fun SettingsPageDetail(
    contentPadding: PaddingValues,
    page: SettingsPage,
    showPageTitle: Boolean,
    state: LazyListState,
    targetKey: String?,
    onTargetShown: () -> Unit,
    onEdit: (Setting<out Any>) -> Unit,
    settings: SettingsSnapshot,
    githubSyncSettingsTransferState: GitHubSyncSettingsTransferState,
    githubConnectionTestState: GitHubConnectionTestState,
    pendingCloudDeletions: Int,
    readerFontImportState: ReaderFontImportState,
    backupState: BackupUiState,
    automaticBackup: com.vayana.feature.settings.backup.AutomaticBackupState,
    backupFolderFiles: BackupFolderFilesState,
    onUpdate: (Setting<Any>, Any) -> Unit,
    onReset: (Setting<out Any>) -> Unit,
    onCreateBackup: (Uri) -> Unit,
    onChooseAutomaticBackupFolder: (Uri) -> Unit,
    onSetAutomaticBackupKeepCount: (Int) -> Unit,
    onSetAutomaticBackupFrequency: (com.vayana.feature.settings.backup.AutomaticBackupFrequency) -> Unit,
    onDisableAutomaticBackup: () -> Unit,
    onRefreshBackupFolderFiles: () -> Unit,
    onPickRestoreFile: (Uri) -> Unit,
    onDismissBackupState: () -> Unit,
    onExportGitHubSyncSettings: (Uri) -> Unit,
    onImportGitHubSyncSettings: (Uri) -> Unit,
    onTestGitHubConnection: () -> Unit,
    onImportReaderFont: (Uri) -> Unit,
    onDownloadMalayalamFont: (MalayalamFont) -> Unit,
    onSelectReaderCustomFont: (String?) -> Unit,
    onDismissGitHubSyncSettingsTransferState: () -> Unit,
    onDismissGitHubConnectionTestState: () -> Unit,
    onDismissReaderFontImportState: () -> Unit,
    onOpenLibrary: () -> Unit,
) {
    val kelviViewModel: KelviSyncViewModel = hiltViewModel()
    val kelviInstalled by kelviViewModel.installed.collectAsStateWithLifecycle()
    val sections = page.sections().filter { kelviInstalled || it.custom != SettingsCustomContent.KELVI }
        .map { it.copy(settings = it.settings.filter { setting -> setting.isVisibleFor(settings) }) }
        .filter { it.settings.isNotEmpty() || it.custom != null }
    val keys = (if (showPageTitle) listOf("page-title") else emptyList()) + sections.flatMap { section -> (if (section.title != page.title) listOf("section-${section.title}") else emptyList()) + section.settings.map { it.key } + listOfNotNull(section.custom?.name) }
    var highlightedKey by remember(page) { mutableStateOf<String?>(null) }
    LaunchedEffect(page, targetKey, keys) {
        if (targetKey != null) {
            val index = keys.indexOf(targetKey)
            if (index >= 0) { state.scrollToItem(index); highlightedKey = targetKey }
            onTargetShown()
        }
    }
    PagedLazyColumn(
        showPageButtons = false,
        modifier = Modifier.fillMaxSize(),
        state = state,
        contentPadding = settingsContentPadding(contentPadding),
    ) {
        if (showPageTitle) {
            item(key = "page-title") {
                SettingsContentContainer { Text(stringResource(page.title), style = MaterialTheme.typography.headlineSmall, modifier = Modifier.fillMaxWidth().padding(top = Spacing.md)) }
            }
        }
        sections.forEach { section ->
            if (section.title != page.title) {
                item(key = "section-${section.title}") { SettingsContentContainer { SettingsSectionTitle(stringResource(section.title)) } }
            }
            items(section.settings.size, key = { section.settings[it].key }) { index ->
                val setting = section.settings[index]
                SettingsContentContainer {
                    SettingsConnectedSurface(index, section.settings.size, highlighted = highlightedKey == setting.key) {
                        SettingRow(
                            setting, settings.valueFor(setting), onUpdate, onEdit, onReset,
                            reselectCurrentChoice = setting == SettingsRegistry.ReaderFontFamily && settings.readerCustomFontId != null,
                        )
                    }
                }
            }
            section.custom?.let { custom ->
                item(key = custom.name) {
                    SettingsContentContainer {
                        Box(Modifier.fillMaxWidth().then(
                            if (highlightedKey == custom.name) Modifier.border(Strokes.outline, MaterialTheme.colorScheme.primary, RoundedCornerShape(Radii.largeIncreased)) else Modifier,
                        )) {
                        when (custom) {
                            SettingsCustomContent.IMPORT -> SettingsNavigationCard(
                                title = stringResource(R.string.settings_library_import_title),
                                subtitle = stringResource(R.string.settings_library_import_subtitle),
                                icon = Icons.Outlined.AutoStories,
                                onClick = onOpenLibrary,
                            )
                            SettingsCustomContent.HOME_LIBRARY -> HomeLibraryCard()
                            SettingsCustomContent.LANGUAGE -> AppLanguageCard()
                            SettingsCustomContent.SYNC_HEALTH -> GitHubSyncHealthCard(settings, githubConnectionTestState, pendingCloudDeletions)
                            SettingsCustomContent.KELVI -> KelviSyncCard(kelviViewModel)
                            SettingsCustomContent.BACKUP -> BackupRestoreCard(
                                backupState = backupState,
                                automaticBackup = automaticBackup,
                                backupFolderFiles = backupFolderFiles,
                                onCreateBackup = onCreateBackup,
                                onChooseAutomaticBackupFolder = onChooseAutomaticBackupFolder,
                                onSetAutomaticBackupKeepCount = onSetAutomaticBackupKeepCount,
                                onSetAutomaticBackupFrequency = onSetAutomaticBackupFrequency,
                                onDisableAutomaticBackup = onDisableAutomaticBackup,
                                onRefreshBackupFolderFiles = onRefreshBackupFolderFiles,
                                onPickRestoreFile = onPickRestoreFile,
                                onDismissBackupState = onDismissBackupState,
                            )
                            SettingsCustomContent.DICTIONARIES -> DictionariesCard()
                            SettingsCustomContent.PROFILE -> Column(verticalArrangement = Arrangement.spacedBy(Spacing.md)) {
                                ShareProfileNameCard()
                                ShareSealCard()
                            }
                            SettingsCustomContent.FONTS -> ReaderCustomFontsCard(
                                fonts = settings.readerImportedFonts,
                                selectedFontId = settings.readerCustomFontId,
                                importState = readerFontImportState,
                                onImport = onImportReaderFont,
                                onDownload = onDownloadMalayalamFont,
                                onSelectFont = onSelectReaderCustomFont,
                                onDismissImportState = onDismissReaderFontImportState,
                            )
                            SettingsCustomContent.SYNC_TEST -> GitHubConnectionTestCard(githubConnectionTestState, onTestGitHubConnection, onDismissGitHubConnectionTestState)
                            SettingsCustomContent.SYNC_TRANSFER -> GitHubSyncSettingsTransferCard(githubSyncSettingsTransferState, onExportGitHubSyncSettings, onImportGitHubSyncSettings, onDismissGitHubSyncSettingsTransferState)
                            SettingsCustomContent.SYNC_HISTORY -> SyncHistoryCard()
                        }
                        }
                    }
                }
            }
        }
    }
}

@Composable
internal fun SettingsContentContainer(content: @Composable () -> Unit) {
    Box(
        modifier = Modifier.fillMaxWidth(),
        contentAlignment = Alignment.Center,
    ) {
        Box(modifier = Modifier.widthIn(max = SettingsContentMaxWidth)) {
            content()
        }
    }
}

@Composable
internal fun SettingsNavigationCard(
    title: String,
    subtitle: String,
    icon: ImageVector,
    onClick: () -> Unit,
) {
    Surface(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(Radii.medium),
        color = MaterialTheme.colorScheme.surfaceContainer,
        border = BorderStroke(Strokes.outline, MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.35f)),
        tonalElevation = Elevations.none,
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .clickable(onClick = onClick)
                .padding(Paddings.card),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(Spacing.md),
        ) {
            SettingsIconBubble(icon = icon, selected = false)
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = title,
                    style = MaterialTheme.typography.bodyLarge.copy(fontWeight = FontWeight.SemiBold),
                    color = MaterialTheme.colorScheme.onSurface,
                )
                Text(
                    text = subtitle,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            Icon(
                imageVector = Icons.AutoMirrored.Outlined.KeyboardArrowRight,
                contentDescription = null,
                tint = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
    }
}

@Composable
private fun ReaderCustomFontsCard(
    fonts: List<ImportedFont>,
    selectedFontId: String?,
    importState: ReaderFontImportState,
    onImport: (Uri) -> Unit,
    onDownload: (MalayalamFont) -> Unit,
    onSelectFont: (String?) -> Unit,
    onDismissImportState: () -> Unit,
) {
    val importLauncher = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        uri?.let(onImport)
    }
    val downloadingId = (importState as? ReaderFontImportState.Downloading)?.fontId
    val busy = downloadingId != null || importState is ReaderFontImportState.Working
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
            Text(
                text = stringResource(R.string.settings_reader_custom_fonts_subtitle),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )

            FilledTonalButton(
                onClick = { importLauncher.launch(arrayOf("font/*", "application/x-font-ttf", "application/x-font-otf", "application/font-woff", "application/font-woff2", "application/octet-stream", "*/*")) },
                enabled = !busy,
                modifier = Modifier.fillMaxWidth(),
            ) {
                if (importState is ReaderFontImportState.Working) {
                    VayanaCircularProgressIndicator(modifier = Modifier.size(Sizes.iconSmall))
                } else {
                    Icon(imageVector = Icons.Outlined.FileUpload, contentDescription = null, modifier = Modifier.size(Sizes.iconSmall))
                }
                Text(stringResource(R.string.settings_reader_custom_fonts_import), modifier = Modifier.padding(start = Spacing.xs))
            }

            if (fonts.isNotEmpty()) {
                FlowRow(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(Spacing.sm),
                ) {
                    fonts.forEach { font ->
                        FilterChip(
                            selected = selectedFontId == font.id,
                            onClick = { onSelectFont(font.id) },
                            label = { Text(font.displayName, maxLines = 1, overflow = TextOverflow.Ellipsis) },
                            leadingIcon = if (selectedFontId == font.id) {
                                { Icon(imageVector = Icons.Outlined.CheckCircle, contentDescription = null, modifier = Modifier.size(Sizes.iconSmall)) }
                            } else {
                                null
                            },
                        )
                    }
                }
                TextButton(onClick = { onSelectFont(null) }) {
                    Text(stringResource(R.string.settings_reader_custom_fonts_use_builtin))
                }
            }

            when (importState) {
                ReaderFontImportState.Idle, is ReaderFontImportState.Downloading -> Unit
                ReaderFontImportState.Working -> Text(
                    text = stringResource(R.string.settings_reader_custom_fonts_importing),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                is ReaderFontImportState.Imported -> BackupStatusRow(
                    message = stringResource(R.string.settings_reader_custom_fonts_imported, importState.displayName),
                    isError = false,
                    onDismiss = onDismissImportState,
                )
                is ReaderFontImportState.Failed -> BackupStatusRow(
                    message = stringResource(
                        R.string.settings_reader_custom_fonts_failed,
                        importState.message.asString(),
                    ),
                    isError = true,
                    onDismiss = onDismissImportState,
                )
            }

            val offered = MalayalamFont.entries.filter { offer -> fonts.none { it.id == offer.id } }
            if (offered.isNotEmpty()) {
                Column {
                    Text(
                        text = stringResource(R.string.settings_malayalam_fonts_title),
                        style = MaterialTheme.typography.titleSmall,
                    )
                    Text(
                        text = stringResource(R.string.settings_malayalam_fonts_subtitle),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                offered.forEach { offer ->
                    MalayalamFontRow(offer, downloading = downloadingId == offer.id, enabled = !busy, onDownload = { onDownload(offer) })
                }
            }
        }
    }
}

@Composable
private fun MalayalamFontRow(font: MalayalamFont, downloading: Boolean, enabled: Boolean, onDownload: () -> Unit) {
    val size = Formatter.formatShortFileSize(LocalContext.current, font.sizeBytes.toLong())
    Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Column(modifier = Modifier.weight(1f)) {
            Text(text = font.displayName, style = MaterialTheme.typography.bodyLarge)
            Text(
                text = "${stringResource(font.about)} · $size",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        IconButton(onClick = onDownload, enabled = enabled) {
            if (downloading) {
                VayanaCircularProgressIndicator(modifier = Modifier.size(Sizes.iconSmall))
            } else {
                Icon(
                    imageVector = Icons.Outlined.FileDownload,
                    contentDescription = stringResource(R.string.settings_malayalam_font_download, font.displayName),
                )
            }
        }
    }
}

@Composable
private fun SettingsSearchField(query: String, onQueryChange: (String) -> Unit) {
    val focusManager = LocalFocusManager.current
    OutlinedTextField(
        value = query,
        onValueChange = onQueryChange,
        modifier = Modifier.fillMaxWidth(),
        singleLine = true,
        shape = RoundedCornerShape(Radii.full),
        colors = OutlinedTextFieldDefaults.colors(
            focusedContainerColor = MaterialTheme.colorScheme.surfaceContainerHigh,
            unfocusedContainerColor = MaterialTheme.colorScheme.surfaceContainerHigh,
            focusedBorderColor = MaterialTheme.colorScheme.primary,
            unfocusedBorderColor = MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.5f),
        ),
        leadingIcon = { Icon(Icons.Outlined.Search, contentDescription = null) },
        trailingIcon = {
            if (query.isNotEmpty()) {
                IconButton(onClick = { onQueryChange("") }) {
                    Icon(
                        imageVector = Icons.Outlined.Close,
                        contentDescription = stringResource(R.string.input_clear_content_description),
                    )
                }
            }
        },
        placeholder = {
            Text(
                text = stringResource(R.string.settings_search_placeholder),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        },
        keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
        keyboardActions = KeyboardActions(onSearch = { focusManager.clearFocus() }),
    )
}

@Composable
internal fun SettingsIconBubble(icon: ImageVector, selected: Boolean) {
    Surface(
        modifier = Modifier.size(Sizes.touchTarget),
        shape = RoundedCornerShape(Radii.large),
        color = if (selected) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.primaryContainer,
        contentColor = if (selected) MaterialTheme.colorScheme.onPrimary else MaterialTheme.colorScheme.onPrimaryContainer,
    ) {
        Box(contentAlignment = Alignment.Center) {
            Icon(imageVector = icon, contentDescription = null, modifier = Modifier.size(Sizes.icon))
        }
    }
}

@Composable
private fun SettingsNoMatches() {
    Surface(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(Radii.extraLargeIncreased),
        color = MaterialTheme.colorScheme.surfaceContainerHigh,
        tonalElevation = Elevations.shadowSmall,
    ) {
        Column(
            modifier = Modifier.padding(Paddings.card),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(Spacing.sm),
        ) {
            Surface(
                shape = RoundedCornerShape(Radii.large),
                color = MaterialTheme.colorScheme.surfaceContainerHighest,
                contentColor = MaterialTheme.colorScheme.primary,
            ) {
                Icon(
                    imageVector = Icons.Outlined.Search,
                    contentDescription = null,
                    modifier = Modifier
                        .padding(Spacing.md)
                        .size(Sizes.iconLarge),
                )
            }
            Text(
                text = stringResource(R.string.settings_no_matches_title),
                style = MaterialTheme.typography.titleMedium,
                color = MaterialTheme.colorScheme.onSurface,
            )
            Text(
                text = stringResource(R.string.settings_no_matches_body),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
    }
}

@Suppress("UNCHECKED_CAST")
internal fun Setting<out Any>.asAny(): Setting<Any> = this as Setting<Any>

private fun Setting<out Any>.searchTokens(resources: Resources): String {
    // Title, subtitle and keywords are resources, so settings search works in the reader's language.
    val keywords: Int? = when (this) {
        SettingsRegistry.CheckUpdatesOnLaunch -> R.string.settings_check_updates_now
        SettingsRegistry.ThemeMode -> R.string.settings_search_keywords_theme_mode
        SettingsRegistry.DisplayProfile -> R.string.settings_search_keywords_display_profile
        SettingsRegistry.EinkAudioFeatures -> R.string.settings_search_keywords_eink_audio_features
        SettingsRegistry.DarkVariant -> R.string.settings_search_keywords_dark_variant
        SettingsRegistry.Motion -> R.string.settings_search_keywords_motion
        SettingsRegistry.NavigationMode -> R.string.settings_search_keywords_navigation_mode
        SettingsRegistry.NavigationLabels -> R.string.settings_search_keywords_navigation_labels
        SettingsRegistry.ReaderFontSize -> R.string.settings_search_keywords_reader_font_size
        SettingsRegistry.ReaderLineHeight -> R.string.settings_search_keywords_reader_line_height
        SettingsRegistry.ReaderFontFamily -> R.string.settings_search_keywords_reader_font_family
        SettingsRegistry.ReaderTheme -> R.string.settings_search_keywords_reader_theme
        SettingsRegistry.ReaderSideMargin -> R.string.settings_search_keywords_reader_side_margin
        SettingsRegistry.ReaderTopMargin -> R.string.settings_search_keywords_reader_top_margin
        SettingsRegistry.ReaderBottomMargin -> R.string.settings_search_keywords_reader_bottom_margin
        SettingsRegistry.ReaderLinkVerticalMargins -> R.string.settings_search_keywords_reader_link_margins
        SettingsRegistry.ReaderHeaderGap -> R.string.settings_search_keywords_reader_header_gap
        SettingsRegistry.ReaderFooterGap -> R.string.settings_search_keywords_reader_footer_gap
        SettingsRegistry.ReaderPublisherStyles -> R.string.settings_search_keywords_reader_publisher_styles
        SettingsRegistry.ReaderTapZoneMode -> R.string.settings_search_keywords_reader_tap_zone_mode
        SettingsRegistry.ReaderControlsTapMode -> R.string.settings_search_keywords_reader_controls_tap_mode
        SettingsRegistry.ReaderVolumeKeys -> R.string.settings_search_keywords_reader_volume_keys
        SettingsRegistry.ReaderKeepAwake -> R.string.settings_search_keywords_reader_keep_awake
        SettingsRegistry.ReaderShowHeaders -> R.string.settings_search_keywords_reader_show_headers
        SettingsRegistry.ReaderShowFooter -> R.string.settings_search_keywords_reader_show_footer
        SettingsRegistry.ReaderAutoHideIndicators -> R.string.settings_search_keywords_reader_auto_hide_indicators
        SettingsRegistry.ReaderAutoMarkSelection -> R.string.settings_search_keywords_reader_auto_mark_selection
        SettingsRegistry.ReaderBionicReading -> R.string.settings_search_keywords_reader_bionic_reading
        SettingsRegistry.ReaderBolderText -> R.string.settings_search_keywords_reader_bolder_text
        SettingsRegistry.ReaderTextAlign -> R.string.settings_search_keywords_reader_text_align
        SettingsRegistry.ReaderHyphenation -> R.string.settings_search_keywords_reader_hyphenation
        SettingsRegistry.ReaderFullScreen -> R.string.settings_search_keywords_reader_full_screen
        SettingsRegistry.ReaderPageTurnAnimation -> R.string.settings_search_keywords_reader_page_turn_animation
        SettingsRegistry.EinkRefreshEveryPages -> R.string.settings_search_keywords_eink_refresh_every_pages
        SettingsRegistry.FinishedPercent -> R.string.settings_search_keywords_finished_percent
        SettingsRegistry.ReadingAutoSyncEveryPages -> R.string.settings_search_keywords_reading_auto_sync_every_pages
        SettingsRegistry.DynamicColor -> R.string.settings_search_keywords_dynamic_color
        SettingsRegistry.DateFormat -> R.string.settings_search_keywords_date_format
        SettingsRegistry.StartScreen -> R.string.settings_search_keywords_start_screen
        SettingsRegistry.RecentlyDeletedRetention -> R.string.settings_search_keywords_recently_deleted_retention
        SettingsRegistry.WeekStart -> R.string.settings_search_keywords_week_start
        SettingsRegistry.ReadAloudRate -> R.string.settings_search_keywords_read_aloud_rate
        SettingsRegistry.ReadAloudPitch -> R.string.settings_search_keywords_read_aloud_pitch
        SettingsRegistry.ReaderBrightness -> R.string.settings_search_keywords_reader_brightness
        SettingsRegistry.ReaderWarmLight -> R.string.settings_search_keywords_reader_warm_light
        SettingsRegistry.ReaderEdgeSwipeLight -> R.string.settings_search_keywords_reader_edge_swipe_light
        SettingsRegistry.DefaultCoverSource -> R.string.settings_search_keywords_default_cover_source
        SettingsRegistry.LandscapeTwoColumnLayout -> R.string.settings_search_keywords_landscape_two_column_layout
        SettingsRegistry.KindleDeviceName -> R.string.settings_search_keywords_kindle_device_name
        SettingsRegistry.GithubSyncEnabled -> R.string.settings_search_keywords_github_sync_enabled
        SettingsRegistry.BackgroundFullSync -> R.string.settings_search_keywords_background_full_sync
        SettingsRegistry.GithubOwner -> R.string.settings_search_keywords_github_owner
        SettingsRegistry.GithubRepository -> R.string.settings_search_keywords_github_repository
        SettingsRegistry.GithubBranch -> R.string.settings_search_keywords_github_branch
        SettingsRegistry.GithubToken -> R.string.settings_search_keywords_github_token
        SettingsRegistry.GithubSyncPassphrase -> R.string.settings_search_keywords_github_sync_passphrase
        else -> null
    }
    return listOfNotNull(
        resources.getString(settingsPage().title),
        resources.getString(settingsPage().homeSection().title),
        resources.getString(titleRes),
        (this as? ChoiceSetting<*>)?.options?.joinToString(" ") { resources.getString(it.labelRes) },
        subtitleRes?.let(resources::getString),
        keywords?.let(resources::getString),
    ).joinToString(" ")
}

/** One permission launcher for both reminder types. Permission is requested only in context. */
@Composable
private fun rememberNotificationPermissionRequest(): () -> Unit {
    val context = LocalContext.current
    val launcher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { }
    return {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) launcher.launch(Manifest.permission.POST_NOTIFICATIONS)
    }
}
