package com.vayana.core.sync.setup

import com.vayana.core.common.DispatcherProvider
import com.vayana.core.datastore.settings.SettingsRegistry
import com.vayana.core.datastore.settings.SettingsRepository
import com.vayana.core.resources.R
import com.vayana.core.resources.UiText
import com.vayana.core.resources.uiText
import com.vayana.core.sync.SyncOperationCoordinator
import com.vayana.core.sync.asset.GitHubAssetStoreException
import com.vayana.core.sync.asset.GitHubContentsAssetStore
import com.vayana.core.sync.asset.GitHubRepository
import javax.inject.Inject
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.withContext

sealed interface SyncHistoryCompactionOutcome {
    data object Done : SyncHistoryCompactionOutcome
    data object MissingConfig : SyncHistoryCompactionOutcome
    /** Another device saved while the cleanup ran: nothing was changed. */
    data object BranchMoved : SyncHistoryCompactionOutcome
    data class Failed(val message: UiText) : SyncHistoryCompactionOutcome
}

/** Squashes the sync repository's history to its current files, on the reader's request (Settings, Sync). */
class SyncHistoryCompactor @Inject constructor(
    private val settingsRepository: SettingsRepository,
    private val dispatchers: DispatcherProvider,
    private val syncOperationCoordinator: SyncOperationCoordinator,
) {
    suspend fun compact(): SyncHistoryCompactionOutcome = withContext(dispatchers.io) {
        val settings = settingsRepository.exportToMap(includeNonExportable = true)
        val owner = settings[SettingsRegistry.GithubOwner.key].orEmpty().trim()
        val repo = settings[SettingsRegistry.GithubRepository.key].orEmpty().trim()
        val branch = settings[SettingsRegistry.GithubBranch.key].orEmpty().trim().ifBlank { "main" }
        val token = settings[SettingsRegistry.GithubToken.key].orEmpty().trim()
        if (owner.isBlank() || repo.isBlank() || token.isBlank()) return@withContext SyncHistoryCompactionOutcome.MissingConfig
        val store = GitHubContentsAssetStore(
            repository = GitHubRepository(owner = owner, name = repo, branch = branch),
            token = token,
            committerName = "Vayana Sync",
            committerEmail = "$owner@users.noreply.github.com",
            dispatcher = dispatchers.io,
        )
        try {
            // Never while this device is syncing: its commit would race the forced update.
            syncOperationCoordinator.run { store.replaceHistoryWithCurrentFiles("Vayana sync history compacted") }
            SyncHistoryCompactionOutcome.Done
        } catch (conflict: GitHubAssetStoreException) {
            if (conflict.statusCode == 409) {
                SyncHistoryCompactionOutcome.BranchMoved
            } else {
                SyncHistoryCompactionOutcome.Failed(UiText.Raw("${conflict.statusCode}: ${conflict.responseBody.take(300)}"))
            }
        } catch (cancellation: CancellationException) {
            throw cancellation
        } catch (throwable: Throwable) {
            SyncHistoryCompactionOutcome.Failed(throwable.uiText(R.string.settings_sync_history_failed))
        }
    }
}
