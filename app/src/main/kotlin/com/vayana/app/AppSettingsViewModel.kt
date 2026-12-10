package com.vayana.app

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.vayana.core.common.runCatchingCancellable
import com.vayana.core.database.repository.BookRepository
import com.vayana.core.datastore.settings.SettingsRepository
import com.vayana.core.datastore.settings.NavigationMode
import com.vayana.core.datastore.settings.SettingsRegistry
import com.vayana.core.datastore.settings.SettingsSnapshot
import com.vayana.app.widget.OpenBookRequest
import com.vayana.app.widget.OpenBookRequests
import com.vayana.app.widget.ReadingWidgetBookTarget
import com.vayana.app.widget.ShortcutDestination
import com.vayana.app.widget.ShortcutRequests
import com.vayana.app.widget.opensInReaderFromWidget
import com.vayana.app.widget.readingWidgetCurrentBook
import com.vayana.core.common.IncomingBookFiles
import com.vayana.core.database.model.orderedReadNext
import com.vayana.feature.library.RecentlyDeletedAutoPurge
import dagger.hilt.android.lifecycle.HiltViewModel
import javax.inject.Inject
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.Job
import com.vayana.core.common.updates.AppRelease
import com.vayana.core.common.updates.ReleaseUpdateChecker
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.emitAll
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch

@HiltViewModel
class AppSettingsViewModel @Inject constructor(
    private val settingsRepository: SettingsRepository,
    private val bookRepository: BookRepository,
    private val annotationRepository: com.vayana.core.database.repository.AnnotationRepository,
    private val recentlyDeletedAutoPurge: RecentlyDeletedAutoPurge,
    incomingBookFiles: IncomingBookFiles,
    private val openBookRequests: OpenBookRequests,
    private val shortcutRequests: ShortcutRequests,
    private val releaseUpdateChecker: ReleaseUpdateChecker,
) : ViewModel() {
    private val _availableRelease = MutableStateFlow<AppRelease?>(null)
    val availableRelease = _availableRelease.asStateFlow()
    private var releaseChecksEnabled = false
    private var releaseCheckJob: Job? = null

    fun dismissReleaseUpdate() { _availableRelease.value = null }

    fun checkForReleaseUpdate() {
        if (!releaseChecksEnabled || releaseCheckJob?.isActive == true) return
        releaseCheckJob = viewModelScope.launch {
            val release = releaseUpdateChecker.newerRelease() ?: return@launch
            if (releaseChecksEnabled) _availableRelease.value = release
        }
    }
    /** A screen a launcher shortcut asked for, until navigation has shown it. */
    val shortcutRequest: StateFlow<ShortcutDestination?> = shortcutRequests.pending

    fun consumeShortcutRequest(destination: ShortcutDestination) = shortcutRequests.consume(destination)

    /** A book the home-screen widget asked to open, until navigation has opened it. */
    val openBookRequest: StateFlow<OpenBookRequest?> = openBookRequests.pending

    suspend fun resolveOpenBookRequest(request: OpenBookRequest): OpenBookRequest? {
        request.readingWidgetTarget?.let { target ->
            return runCatchingCancellable {
                val digital = if (target == ReadingWidgetBookTarget.CURRENT) bookRepository.observeContinueReading().first() else null
                val catalog = bookRepository.observeAll().first()
                val book = when (target) {
                    ReadingWidgetBookTarget.CURRENT -> readingWidgetCurrentBook(catalog, digital)
                    ReadingWidgetBookTarget.NEXT -> orderedReadNext(catalog).firstOrNull()
                }
                book?.let { request.copy(bookId = it.id, offline = !it.opensInReaderFromWidget()) }
            }.getOrNull()
        }
        if (request.bookSyncId == null) return request
        val book = bookRepository.observeAll().first().firstOrNull { it.syncId == request.bookSyncId } ?: return null
        val annotation = request.annotationSyncId?.let { annotationRepository.getBySyncId(it) } ?: return null
        if (annotation.bookId != book.id) return null
        return request.copy(bookId = book.id, locator = annotation.locator, offline = book.format.isOffline)
    }

    fun consumeOpenBookRequest(request: OpenBookRequest) = openBookRequests.consume(request)

    /** True while book files from another app wait to be imported, so the app can bring the library forward. */
    val hasIncomingBooks: StateFlow<Boolean> = incomingBookFiles.pending
        .map { it.isNotEmpty() }
        .stateIn(viewModelScope, SharingStarted.Eagerly, false)

    /** Null until the first DataStore read and the one-off existing-library check are done. */
    val settings: StateFlow<SettingsSnapshot?> = flow {
        // Installs from before onboarding existed already have a library; don't walk them through setup.
        if (!settingsRepository.snapshot.first().onboardingCompleted && bookRepository.hasAnyBooks()) {
            settingsRepository.updateOnboardingCompleted(true)
        }
        emitAll(settingsRepository.snapshot)
    }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), null)

    init {
        viewModelScope.launch {
            settingsRepository.observe(SettingsRegistry.CheckUpdatesOnLaunch).collect { enabled ->
                releaseChecksEnabled = enabled
                if (enabled) checkForReleaseUpdate()
                else {
                    releaseCheckJob?.cancel()
                    _availableRelease.value = null
                }
            }
        }
        // At launch, and again whenever the user shortens how long Recently deleted keeps books.
        viewModelScope.launch {
            settingsRepository.snapshot
                .map { it.recentlyDeletedRetention.days }
                .distinctUntilChanged()
                .collect { days -> runCatchingCancellable { recentlyDeletedAutoPurge.purgeExpired(days) } }
        }
    }

    /** The most recently read book that can open in the reader right now, for "Open on: Continue last book". */
    suspend fun lastReadBookId(): Long? = bookRepository.lastReadOpenableBookId()

    fun toggleNavigationMode() {
        val currentMode = settings.value?.navigationMode ?: return
        val nextMode = when (currentMode) {
            NavigationMode.BOTTOM_BAR -> NavigationMode.FLOATING_BAR
            NavigationMode.FLOATING_BAR -> NavigationMode.BOTTOM_BAR
        }
        viewModelScope.launch {
            settingsRepository.update(SettingsRegistry.NavigationMode, nextMode)
        }
    }
}
