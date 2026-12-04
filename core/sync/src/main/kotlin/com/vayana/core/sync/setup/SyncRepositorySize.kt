package com.vayana.core.sync.setup

import android.content.Context
import com.vayana.core.common.DispatcherProvider
import com.vayana.core.datastore.settings.SettingsRegistry
import com.vayana.core.datastore.settings.SettingsRepository
import com.vayana.core.sync.asset.GitHubContentsAssetStore
import com.vayana.core.sync.asset.GitHubRepository
import dagger.hilt.android.qualifiers.ApplicationContext
import javax.inject.Inject
import javax.inject.Singleton
import kotlinx.coroutines.withContext

/** The sync repository's size, history included. */
data class SyncRepositorySizeInfo(val kiB: Long) {
    val bytes: Long get() = kiB * 1024L
    /** Past GitHub's recommended size: time to clear the history. */
    val tooBig: Boolean get() = kiB >= WarningKiB
    /** Getting close: shown in warning colour before the warning itself. */
    val nearlyTooBig: Boolean get() = kiB >= WarningKiB * 8 / 10

    companion object {
        /** GitHub asks that repositories stay under 1 GB (and strongly under 5 GB); Android shows this as "1.0 GB". */
        const val WarningKiB = 1_000_000L
    }
}

/**
 * Looks up the sync repository's size: on request (Settings, Sync) and after a full sync, where at most once a day
 * it says whether the reader should be warned that the repository has grown too big.
 */
@Singleton
class SyncRepositorySize @Inject constructor(
    @param:ApplicationContext context: Context,
    private val settingsRepository: SettingsRepository,
    private val dispatchers: DispatcherProvider,
) {
    private val preferences = context.getSharedPreferences("sync_repository_size", Context.MODE_PRIVATE)

    /** The size now, or null without sync settings or a reachable GitHub. */
    suspend fun current(): SyncRepositorySizeInfo? = withContext(dispatchers.io) {
        settingsRepository.syncAssetStoreOrNull(dispatchers)?.repositorySizeKiB()?.let(::SyncRepositorySizeInfo)
            ?.also { preferences.edit().putLong(LastSizeKey, it.kiB).apply() }
    }

    /** The size last seen, without asking GitHub. */
    fun lastKnown(): SyncRepositorySizeInfo? = preferences.getLong(LastSizeKey, -1L).takeIf { it >= 0 }?.let(::SyncRepositorySizeInfo)

    /**
     * After a full sync: checks the size at most every [CheckIntervalMillis] and returns it when it is too big and
     * the reader hasn't been warned in the last [WarnIntervalMillis]; null otherwise.
     */
    suspend fun warningAfterSync(now: Long = System.currentTimeMillis()): SyncRepositorySizeInfo? {
        if (now - preferences.getLong(LastCheckKey, 0L) < CheckIntervalMillis) return null
        preferences.edit().putLong(LastCheckKey, now).apply()
        val size = current()?.takeIf { it.tooBig } ?: return null
        if (now - preferences.getLong(LastWarnedKey, 0L) < WarnIntervalMillis) return null
        preferences.edit().putLong(LastWarnedKey, now).apply()
        return size
    }

    private companion object {
        const val LastSizeKey = "last_size_kib"
        const val LastCheckKey = "last_checked_at"
        const val LastWarnedKey = "last_warned_at"
        const val CheckIntervalMillis = 6L * 60 * 60 * 1000
        const val WarnIntervalMillis = 3L * 24 * 60 * 60 * 1000
    }
}

/** A store for the configured sync repository, or null while sync isn't set up. */
internal suspend fun SettingsRepository.syncAssetStoreOrNull(dispatchers: DispatcherProvider): GitHubContentsAssetStore? {
    val settings = exportToMap(includeNonExportable = true)
    val owner = settings[SettingsRegistry.GithubOwner.key].orEmpty().trim()
    val repo = settings[SettingsRegistry.GithubRepository.key].orEmpty().trim()
    val branch = settings[SettingsRegistry.GithubBranch.key].orEmpty().trim().ifBlank { "main" }
    val token = settings[SettingsRegistry.GithubToken.key].orEmpty().trim()
    if (owner.isBlank() || repo.isBlank() || token.isBlank()) return null
    return GitHubContentsAssetStore(
        repository = GitHubRepository(owner = owner, name = repo, branch = branch),
        token = token,
        committerName = "Vayana Sync",
        committerEmail = "$owner@users.noreply.github.com",
        dispatcher = dispatchers.io,
    )
}
