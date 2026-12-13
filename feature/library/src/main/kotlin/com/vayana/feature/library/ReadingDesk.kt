package com.vayana.feature.library

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.horizontalScroll
import androidx.compose.material.icons.automirrored.outlined.ArrowForward
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material.icons.outlined.Settings
import androidx.compose.material.icons.outlined.LocalLibrary
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import com.vayana.core.designsystem.theme.isMonochromeEink
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.LazyGridScope
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.grid.itemsIndexed
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.Alignment
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.outlined.*
import com.vayana.core.designsystem.theme.*
import com.vayana.core.designsystem.component.VayanaLoadingIndicator
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.compose.LifecycleResumeEffect
import com.vayana.core.database.model.*
import com.vayana.core.database.repository.*
import com.vayana.core.datastore.settings.*
import com.vayana.core.designsystem.theme.LocalFloatingNavigationInset
import com.vayana.core.designsystem.theme.vayanaAnimateContentSize
import com.vayana.core.designsystem.tokens.*
import com.vayana.core.filesystem.ResolvedBooks
import com.vayana.core.resources.R
import dagger.hilt.android.lifecycle.HiltViewModel
import javax.inject.Inject
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.*
import kotlinx.coroutines.launch
import java.util.UUID

internal data class DeskState(val loading: Boolean = true, val failed: Boolean = false,
    val all: List<Book> = emptyList(), val current: List<Book> = emptyList())

internal fun deskBooks(all: List<Book>, threshold: Float): List<Book> = all.filter { it.isCurrentlyReading(threshold) }
    .sortedWith(compareByDescending<Book> { it.lastReadAt ?: it.startedReadingAt ?: 0L }.thenBy { it.id })

/** Keep a touched card in its visit position even when reading checkpoints update its metadata. */
internal fun stableDeskBooks(books: List<Book>, order: List<Long>): List<Book> {
    val positions = order.withIndex().associate { it.value to it.index }
    return books.sortedBy { positions[it.id] ?: Int.MAX_VALUE }
}

/** A single format needs no filter row; absent formats never get an empty tab. */
internal fun deskVisibleFormats(counts: List<Int>): List<Int> {
    val formats = (1..3).filter { counts.getOrElse(it) { 0 } > 0 }
    return if (formats.size > 1) listOf(0) + formats else emptyList()
}

/** Local unread choices, led by the next book in a current series, without changing the queue. */
internal fun deskSuggestedBooks(all: List<Book>, current: List<Book>, limit: Int = 3): List<Book> {
    val currentIds = current.mapTo(hashSetOf()) { it.id }
    val unread = all.filter { it.id !in currentIds && it.isActiveForReading() && !it.hasStartedReading() && !it.isFinished() }
    val eligibleIds = unread.mapTo(hashSetOf()) { it.id }
    val related = current.flatMap { suggestedReadNext(all, it) }.filter { it.id in eligibleIds }
    val remaining = unread.sortedWith(compareByDescending<Book> { it.rating }.thenByDescending { it.createdAt }.thenBy { it.id })
    return (related + remaining).distinctBy { it.id }.take(limit.coerceAtLeast(0))
}

@HiltViewModel
@OptIn(kotlinx.coroutines.ExperimentalCoroutinesApi::class)
class ReadingDeskViewModel @Inject constructor(resolved: ResolvedBooks,
    private val books: BookRepository, private val sessions: ReadingSessionRepository,
    private val settings: SettingsRepository, val timer: PhysicalReadingTimerController,
    private val syncScheduler: com.vayana.core.sync.progress.ReadingStateSyncScheduler) : ViewModel() {
    val readingSyncStatus = syncScheduler.status
    private val retries = MutableStateFlow(0)
    fun retry() { retries.value += 1 }
    val showToday = settings.observe(SettingsRegistry.TodayCardEnabled).stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), true)
    val showReadNext = settings.observe(SettingsRegistry.ReadNextEnabled)
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), true)
    val readNextCount = settings.observe(SettingsRegistry.ReadNextRecommendationCount)
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), 3)
    val goal = settings.observe(SettingsRegistry.DailyReadingGoalMinutes).stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), 20)
    internal val state = retries.flatMapLatest { combine(resolved.all,
        settings.snapshot.map { it.finishedFraction }.distinctUntilChanged()) { all, threshold ->
        DeskState(loading = false, all = all, current = deskBooks(all, threshold))
    }.catch { emit(DeskState(loading = false, failed = true)) } }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), DeskState())
    var busy by mutableStateOf(false); private set
    var error by mutableStateOf(false); private set
    fun clearError() { error = false }
    fun mutate(action: suspend () -> Unit, done: () -> Unit = {}) {
        if (busy) return
        busy = true; error = false
        viewModelScope.launch {
            try { action(); done() } catch (e: CancellationException) { throw e }
            catch (_: Exception) { error = true } finally { busy = false }
        }
    }
    suspend fun start(book: Book) {
        val fresh = requireNotNull(books.getById(book.id))
        require(!fresh.isFinished())
        books.updateDisposition(book.id, "READING", null)
        publishDeskStatus()
    }
    suspend fun notReading(book: Book) {
        require(timer.session.value?.bookId != book.id)
        books.updateDisposition(book.id, "NOT_READING", null)
        publishDeskStatus()
    }
    suspend fun disposition(book: Book, finish: Boolean) {
        require(timer.session.value?.bookId != book.id)
        if (finish) books.markFinished(book.id) else books.updateDisposition(book.id, "PAUSED", null)
        publishDeskStatus()
    }
    private suspend fun publishDeskStatus() {
        syncScheduler.requestPublish()
    }
    fun refresh() = syncScheduler.requestRefresh()
    fun retrySync() { viewModelScope.launch { syncScheduler.requestPublish() } }
    internal suspend fun physicalLog(book: Book, id: String, log: ManualPhysicalReadingSession, update: Boolean) {
        require(timer.session.value == null)
        books.recordPhysicalReadingSession(book.id, id, log.startedAt, log.endedAt, log.durationSeconds,
            log.startPage, log.endPage, log.pageCount, update)
        publishDeskStatus()
    }
    suspend fun log(book: Book, id: String, minutes: Int, endedAt: Long, percent: Float?) {
        val fresh = requireNotNull(books.getById(book.id))
        require(fresh.format.isOffline && minutes in 1..1440)
        require(timer.session.value == null)
        val seconds = minutes * 60L
        books.recordExternalReadingSession(book.id, id, endedAt - seconds * 1000, endedAt, seconds, percent)
        publishDeskStatus()
    }
    fun history(id: Long) = sessions.observeForBook(id)
    suspend fun deleteSession(book: Book, id: String) {
        sessions.deletePhysicalSession(book.id, id)
        publishDeskStatus()
    }
    suspend fun goal(minutes: Int) { settings.update(SettingsRegistry.DailyReadingGoalMinutes, minutes) }
}

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
fun ReadingDeskRoute(onLibrary: () -> Unit, onBook: (Long) -> Unit, onRead: (Long) -> Unit,
    onSettings: () -> Unit, onSearch: () -> Unit, onStatistics: () -> Unit,
    onWords: () -> Unit, onHighlights: () -> Unit,
    vm: ReadingDeskViewModel = hiltViewModel(),
    libraryViewModel: LibraryViewModel = hiltViewModel()) {
    val refreshScope = rememberCoroutineScope()
    LifecycleResumeEffect(vm) {
        val refreshJob = refreshScope.launch {
            while (true) { vm.refresh(); kotlinx.coroutines.delay(60_000) }
        }
        onPauseOrDispose { refreshJob.cancel() }
    }
    val readingSyncStatus by vm.readingSyncStatus.collectAsStateWithLifecycle()
    val fullSyncRecommended by libraryViewModel.fullSyncRecommended.collectAsStateWithLifecycle()
    val syncProgress by libraryViewModel.syncProgress.collectAsStateWithLifecycle()
    val snackbarHostState = remember { SnackbarHostState() }
    val state by vm.state.collectAsStateWithLifecycle()
    val timer by vm.timer.session.collectAsStateWithLifecycle()
    val gridState = androidx.compose.foundation.lazy.grid.rememberLazyGridState()
    val scope = rememberCoroutineScope()
    val deskMotion = currentDeskMotion()
    val revealedItems = remember { mutableSetOf<String>() }
    val goal by vm.goal.collectAsStateWithLifecycle()
    val showToday by vm.showToday.collectAsStateWithLifecycle()
    val showReadNext by vm.showReadNext.collectAsStateWithLifecycle()
    val readNextCount by vm.readNextCount.collectAsStateWithLifecycle()
    var filter by rememberSaveable { mutableIntStateOf(0) }
    var adding by rememberSaveable { mutableStateOf(false) }
    var logId by rememberSaveable { mutableStateOf<Long?>(null) }
    var historyId by rememberSaveable { mutableStateOf<Long?>(null) }
    var finishingId by rememberSaveable { mutableStateOf<Long?>(null) }
    var goalDialog by rememberSaveable { mutableStateOf(false) }
    var queueDialog by rememberSaveable { mutableStateOf(false) }
    var timerConflict by remember { mutableStateOf(false) }
    // Freeze placement within this visit: checkpoints may update content, never move a touched card.
    val order = remember { mutableStateListOf<Long>() }
    val currentIds = remember(state.current) { state.current.map { it.id } }
    LaunchedEffect(currentIds) {
        val ids = currentIds.toHashSet()
        order.removeAll { it !in ids }
        val retained = order.toHashSet()
        order.addAll(currentIds.filter { retained.add(it) })
    }
    val current = remember(state.current, order.toList()) { stableDeskBooks(state.current, order) }
    val formatCounts = remember(current) {
        val counts = MutableList(4) { 0 }
        counts[0] = current.size
        current.forEach { book ->
            counts[when (book.format) {
                BookFormat.AUDIOBOOK -> 2
                BookFormat.PHYSICAL -> 3
                else -> 1
            }]++
        }
        counts
    }
    val visibleFormats = remember(formatCounts) { deskVisibleFormats(formatCounts) }
    val activeFilter = if (state.loading) filter else filter.takeIf { it in visibleFormats } ?: 0
    LaunchedEffect(activeFilter, state.loading) { if (!state.loading && filter != activeFilter) filter = activeFilter }
    val filtered = remember(current, activeFilter) {
        current.filter { when (activeFilter) {
            1 -> it.format != BookFormat.PHYSICAL && it.format != BookFormat.AUDIOBOOK
            2 -> it.format == BookFormat.AUDIOBOOK
            3 -> it.format == BookFormat.PHYSICAL
            else -> true
        } }
    }
    val readNext = remember(state.all, currentIds) {
        val ids = currentIds.toHashSet()
        orderedReadNext(state.all).filterNot { it.id in ids }
    }
    val suggestions = remember(state.all, current, readNext, showReadNext, readNextCount) {
        if (showReadNext && readNext.isEmpty()) deskSuggestedBooks(state.all, current, readNextCount) else emptyList()
    }
    val nextBooks = readNext.ifEmpty { suggestions }
    Scaffold(
        topBar = {
            ReadingDeskTopBar(onSearch = onSearch, onSettings = onSettings) { modifier ->
                LibrarySyncAction(
                    fullSyncRecommended = fullSyncRecommended,
                    syncProgress = syncProgress,
                    onSyncProgressDismissed = libraryViewModel::onSyncProgressDismissed,
                    onSyncNow = libraryViewModel::syncNow,
                    snackbarHostState = snackbarHostState,
                    modifier = modifier,
                    embedded = true,
                )
            }
        },
        snackbarHost = { VayanaSnackbarHost(snackbarHostState) },
    ) { padding ->
        // Landscape on a tablet: the books being read on the left; today, the timer and Read next in
        // a side column. Elsewhere one grid in the original order.
        val syncItems: LazyGridScope.() -> Unit = {
            if (readingSyncStatus !in setOf(com.vayana.core.sync.progress.ReadingStateSyncStatus.IDLE,
                    com.vayana.core.sync.progress.ReadingStateSyncStatus.DISABLED)) {
                item(key = "reading-sync-status", span = { GridItemSpan(maxLineSpan) }) {
                    DeskSyncStatus(readingSyncStatus, vm::retrySync)
                }
            }
        }
        val sideTopItems: LazyGridScope.() -> Unit = {
            if (showToday) deskSection("today", revealedItems, 0) { TodayCard(showContinue = false, onGoal = { goalDialog = true }, onDetails = onStatistics, onContinue = { onRead(it.id) }, onWords = onWords, onHighlights = onHighlights) }
            if (!showToday) deskSection("goal", revealedItems, 1) {
                TextButton(onClick = { goalDialog = true }) { Text(stringResource(R.string.desk_goal)) }
            }
            if (timer != null) deskSection("timer", revealedItems, 2) {
                Column(verticalArrangement = Arrangement.spacedBy(Spacing.sm)) {
                    Text(stringResource(R.string.desk_active_timer), style = MaterialTheme.typography.titleMedium)
                    PhysicalReadingHomeShelf(state.all.filter { it.id == timer?.bookId }, timer, vm.timer,
                        onSessionRecorded = {}, onBookClick = { onBook(it.id) }, onViewAll = onLibrary)
                }
            }
        }
        val queueItems: LazyGridScope.() -> Unit = {
            if (showReadNext) {
                deskSection("queue-heading", revealedItems, 4) {
                    FlowRow(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween,
                        verticalArrangement = Arrangement.spacedBy(Spacing.xs)) {
                        Text(stringResource(R.string.desk_read_next), style = MaterialTheme.typography.titleLarge,
                            fontWeight = FontWeight.Bold, modifier = Modifier.align(Alignment.CenterVertically))
                        if (readNext.isNotEmpty()) TextButton(onClick = { queueDialog = true }) { Text(stringResource(R.string.desk_view_all)) }
                        else TextButton(onClick = onLibrary) { Text(stringResource(R.string.desk_add_from_library)) }
                    }
                }
                if (!state.loading && !state.failed && nextBooks.isEmpty()) deskSection("queue-empty", revealedItems, 4) {
                    Surface(onClick = onLibrary, shape = Radii.cardShape, color = MaterialTheme.colorScheme.surfaceContainerLow) {
                        Row(Modifier.fillMaxWidth().padding(Paddings.card), verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(Spacing.md)) {
                            Icon(Icons.Outlined.PlaylistAdd, null, tint = MaterialTheme.colorScheme.primary)
                            Text(stringResource(R.string.desk_read_next_empty), style = MaterialTheme.typography.bodyMedium,
                                color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.weight(1f))
                            Icon(Icons.AutoMirrored.Outlined.ArrowForward, null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                }
                if (suggestions.isNotEmpty()) deskSection("queue-suggestions", revealedItems, 4) {
                    Text(stringResource(R.string.desk_from_library), style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                items(nextBooks.take(readNextCount), key = { "queue-${it.syncId}" }) { b ->
                    Surface(modifier = deskItemMotion().deskReveal("queue-${b.syncId}", revealedItems, 4),
                        shape = RoundedCornerShape(Radii.largeIncreased), color = MaterialTheme.colorScheme.surfaceContainerLow) {
                        ListItem(colors = ListItemDefaults.colors(containerColor = MaterialTheme.colorScheme.surfaceContainerLow), modifier = Modifier.clickable { onBook(b.id) },
                            headlineContent = { Text(b.title, maxLines = 2, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis) },
                            supportingContent = { Text(b.author.orEmpty(), maxLines = 1, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis) },
                            leadingContent = { BookCover(b, Modifier.width(Sizes.coverWidthMin * .6f)) })
                    }
                }
            }
        }
        val errorItems: LazyGridScope.() -> Unit = {
            if (vm.error) deskSection("save-error", revealedItems, 4) { Text(stringResource(R.string.desk_failed), color = MaterialTheme.colorScheme.error) }
        }
        val sideState = androidx.compose.foundation.lazy.grid.rememberLazyGridState()
        BoxWithConstraints(Modifier.fillMaxSize().padding(padding)) {
            val wide = maxWidth >= DESK_WIDE_MIN_WIDTH && maxWidth > maxHeight
            // The timer card sits at the top of whichever grid holds it.
            val timerState = if (wide) sideState else gridState
            val mainItems: LazyGridScope.() -> Unit = {
                    deskSection("current-heading", revealedItems, 3) { Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        Text(if (visibleFormats.isNotEmpty()) stringResource(R.string.desk_current_heading) else stringResource(R.string.desk_current, current.size), style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
                        OutlinedButton(onClick = { adding = true }, shape = Radii.buttonShape,
                            contentPadding = PaddingValues(horizontal = Spacing.sm),
                            modifier = Modifier.heightIn(min = if (LocalDisplayProfile.current == DisplayProfile.E_INK) Sizes.touchTargetEink else Sizes.touchTarget)) {
                            Icon(Icons.Outlined.Add, null, Modifier.size(Sizes.iconSmall))
                            Spacer(Modifier.width(Spacing.xs))
                            Text(stringResource(R.string.desk_add))
                        }
                    } }
                    if (visibleFormats.isNotEmpty()) deskSection("formats", revealedItems, 4) {
                        DeskFormatSelector(activeFilter, formatCounts, visibleFormats) { filter = it }
                    }
                    if (state.loading) deskSection("loading", revealedItems, 4) { Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Spacing.md)) { VayanaLoadingIndicator(Modifier.size(28.dp)); Text(stringResource(R.string.desk_loading)) } }
                    else if (state.failed) deskSection("load-error", revealedItems, 4) { Text(stringResource(R.string.desk_load_failed)); TextButton(onClick = vm::retry) { Text(stringResource(R.string.desk_retry)) } }
                    else if (filtered.isEmpty()) deskSection("empty-$filter", revealedItems, 4) {
                        DeskEmptyCard(stringResource(if (current.isEmpty()) R.string.desk_empty else R.string.desk_no_filter), onLibrary)
                    }
                    itemsIndexed(filtered, key = { _, book -> book.syncId }) { index, book ->
                        val local = book.hasLocalReadableSource()
                        val physical = book.format == BookFormat.PHYSICAL
                        val ownsTimer = timer?.bookId == book.id
                        ReadingDeskBookCard(book = book, busy = vm.busy,
                            modifier = deskItemMotion().deskReveal("book-${book.syncId}", revealedItems, index + 2),
                            primaryLabel = stringResource(when {
                                physical && ownsTimer -> R.string.desk_view_timer
                                physical && timer == null -> R.string.desk_start_timer
                                local -> R.string.desk_continue_short
                                book.format == BookFormat.AUDIOBOOK -> R.string.desk_log_listening
                                book.format.isOffline -> R.string.desk_log
                                else -> R.string.desk_details
                            }),
                            onPrimary = {
                                when {
                                    physical && ownsTimer -> scope.launch { if (deskMotion == DeskMotion.FULL) timerState.animateScrollToItem(0) else timerState.scrollToItem(0) }
                                    physical && timer == null -> vm.mutate({ vm.timer.start(book.id, book.title,
                                        ((book.pageCount ?: 0) * book.readingPercent).toInt(), book.pageCount) })
                                    local -> onRead(book.id)
                                    book.format.isOffline -> { logId = book.id; vm.clearError() }
                                    else -> onBook(book.id)
                                }
                            },
                            onDetails = { onBook(book.id) },
                            onNotReading = { if (ownsTimer) timerConflict = true else vm.mutate({ vm.notReading(book) }) },
                            onPause = { if (ownsTimer) timerConflict = true else vm.mutate({ vm.disposition(book, false) }) },
                            onFinish = { if (ownsTimer) timerConflict = true else finishingId = book.id },
                            onHistory = if (book.format.isOffline) ({ historyId = book.id; vm.clearError() }) else null,
                            onLog = if (physical && timer == null) ({ logId = book.id; vm.clearError() }) else null)
                    }
            }
            val bottom = Spacing.xl + LocalFloatingNavigationInset.current
            if (wide) {
                Row(Modifier.fillMaxSize()) {
                    LazyVerticalGrid(columns = GridCells.Adaptive(320.dp), state = gridState,
                        modifier = Modifier.weight(2f).fillMaxHeight(), contentPadding = PaddingValues(
                            start = Paddings.screenHorizontal, end = Spacing.md, top = Spacing.sm, bottom = bottom),
                        horizontalArrangement = Arrangement.spacedBy(Spacing.md), verticalArrangement = Arrangement.spacedBy(Spacing.md)) {
                        syncItems(); mainItems(); errorItems()
                    }
                    LazyVerticalGrid(columns = GridCells.Fixed(1), state = sideState,
                        modifier = Modifier.weight(1f).fillMaxHeight(), contentPadding = PaddingValues(
                            start = Spacing.md, end = Paddings.screenHorizontal, top = Spacing.sm, bottom = bottom),
                        verticalArrangement = Arrangement.spacedBy(Spacing.md)) {
                        sideTopItems(); queueItems()
                    }
                }
            } else {
                LazyVerticalGrid(columns = GridCells.Adaptive(320.dp), state = gridState, modifier = Modifier.fillMaxSize(), contentPadding = PaddingValues(
                    start = Paddings.screenHorizontal, end = Paddings.screenHorizontal, top = Spacing.sm,
                    bottom = bottom), horizontalArrangement = Arrangement.spacedBy(Spacing.md), verticalArrangement = Arrangement.spacedBy(Spacing.md)) {
                    syncItems(); sideTopItems(); mainItems(); queueItems(); errorItems()
                }
            }
        }
    }
    if (queueDialog) ReadNextManagerDialog({ queueDialog = false }, { queueDialog = false; onBook(it.id) })
    if (timerConflict) AlertDialog(icon = { DeskDialogIcon(Icons.Outlined.Timer) }, onDismissRequest = { timerConflict = false }, text = { Text(stringResource(R.string.desk_timer_conflict)) }, confirmButton = {
        TextButton(onClick = { timerConflict = false }) { Text(stringResource(R.string.desk_cancel)) }
    })
    if (adding) {
        var query by rememberSaveable { mutableStateOf("") }
        AlertDialog(icon = { DeskDialogIcon(Icons.Outlined.AutoStories) }, onDismissRequest = { adding = false }, title = { Text(stringResource(R.string.desk_choose)) }, text = {
            Column {
                OutlinedTextField(query, { query = it }, label = { Text(stringResource(R.string.desk_search_books)) })
                LazyColumn(Modifier.heightIn(max = 400.dp)) {
                    items(state.all.filter { !it.isFinished() && current.none { c -> c.id == it.id } && (it.title.contains(query, true) || it.author.orEmpty().contains(query, true)) }, key = { it.syncId }) { b ->
                        TextButton(enabled = !vm.busy, onClick = { vm.mutate({ vm.start(b) }, { adding = false }) }) { Text(b.title) }
                    }
                }
                if (vm.error) Text(stringResource(R.string.desk_failed))
            }
        }, confirmButton = { TextButton(onClick = { adding = false; onLibrary() }) { Text(stringResource(R.string.desk_library)) } }, dismissButton = {
            TextButton(onClick = { adding = false }) { Text(stringResource(R.string.desk_cancel)) }
        })
    }
    state.all.find { it.id == finishingId }?.let { b ->
        AlertDialog(icon = { DeskDialogIcon(Icons.Outlined.CheckCircle) }, onDismissRequest = { finishingId = null }, text = { Text(stringResource(R.string.desk_finish_confirm)) }, confirmButton = {
            TextButton(enabled = !vm.busy, onClick = { vm.mutate({ vm.disposition(b, true) }, { finishingId = null }) }) { Text(stringResource(R.string.desk_finish)) }
        }, dismissButton = { TextButton(onClick = { finishingId = null }) { Text(stringResource(R.string.desk_cancel)) } })
    }
    state.all.find { it.id == logId && it.format == BookFormat.PHYSICAL }?.let { b ->
        ManualPhysicalSessionDialog(b, ((b.pageCount ?: 0) * b.readingPercent).toInt(), vm.busy, vm.error,
            onDismiss = { if (!vm.busy) logId = null }, onSave = { id, log, update ->
                vm.mutate({ vm.physicalLog(b, id, log, update) }, { logId = null })
            })
    }
    state.all.find { it.id == logId && it.format != BookFormat.PHYSICAL }?.let { b ->
        var minutes by rememberSaveable(b.id) { mutableStateOf("30") }
        var percent by rememberSaveable(b.id) { mutableStateOf("") }
        val id = rememberSaveable(b.id) { "session-${UUID.randomUUID()}" }
        var endDay by rememberSaveable(b.id) { mutableLongStateOf(java.time.LocalDate.now().atStartOfDay(java.time.ZoneOffset.UTC).toInstant().toEpochMilli()) }
        val now = remember(b.id) { java.time.LocalTime.now() }
        val time = rememberTimePickerState(initialHour = now.hour, initialMinute = now.minute)
        var pickingDate by rememberSaveable(b.id) { mutableStateOf(false) }
        val end = java.time.Instant.ofEpochMilli(endDay).atZone(java.time.ZoneOffset.UTC).toLocalDate()
            .atTime(time.hour, time.minute).atZone(java.time.ZoneId.systemDefault()).toInstant().toEpochMilli()
        val prior by remember(b.id) { vm.history(b.id) }.collectAsStateWithLifecycle(emptyList())
        val overlap = end?.let { ending -> minutes.toIntOrNull()?.let { m -> prior.any { it.startedAt < ending && it.endedAt > ending - m * 60_000L } } } == true
        var allowOverlap by rememberSaveable(end, minutes) { mutableStateOf(false) }
        AlertDialog(icon = { DeskDialogIcon(if (b.format == BookFormat.AUDIOBOOK) Icons.Outlined.Headphones else Icons.Outlined.Edit) }, onDismissRequest = { if (!vm.busy) logId = null }, title = { Text(b.title) }, text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(Spacing.sm)) {
                Text(stringResource(R.string.desk_recent_log_hint))
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(stringResource(R.string.desk_session_end), style = MaterialTheme.typography.labelLarge, modifier = Modifier.weight(1f))
                    TextButton(onClick = { pickingDate = true }) { Text(end.formatDate()) }
                }
                TimeInput(state = time)
                if (overlap) Row { Checkbox(checked = allowOverlap, onCheckedChange = { allowOverlap = it }); Text(stringResource(R.string.desk_overlap)) }
                OutlinedTextField(minutes, { minutes = it }, label = { Text(stringResource(R.string.desk_minutes)) }, keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(keyboardType = androidx.compose.ui.text.input.KeyboardType.Number), isError = minutes.toIntOrNull() !in 1..1440)
                if (vm.error) Text(stringResource(R.string.desk_failed), color = MaterialTheme.colorScheme.error)
                OutlinedTextField(percent, { percent = it }, label = { Text(stringResource(R.string.desk_percent_optional)) }, keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(keyboardType = androidx.compose.ui.text.input.KeyboardType.Decimal),
                    isError = percent.isNotBlank() && (percent.toFloatOrNull()?.let { it.isFinite() && it in 0f..100f } != true))
                if (timer != null) Text(stringResource(R.string.desk_timer_conflict))
            }
        }, confirmButton = { TextButton(enabled = !vm.busy && timer == null && end != null && end <= System.currentTimeMillis() && (!overlap || allowOverlap) && minutes.toIntOrNull() in 1..1440 && (percent.isBlank() || percent.toFloatOrNull()?.let { it.isFinite() && it in 0f..100f } == true),
            onClick = { vm.mutate({ vm.log(b, id, minutes.toInt(), requireNotNull(end), percent.toFloatOrNull()?.div(100)) }, { logId = null }) }) { Text(stringResource(R.string.desk_save)) } },
            dismissButton = { TextButton(enabled = !vm.busy, onClick = { logId = null }) { Text(stringResource(R.string.desk_cancel)) } })
        if (pickingDate) {
            val dateState = rememberDatePickerState(initialSelectedDateMillis = endDay, selectableDates = object : SelectableDates {
                override fun isSelectableDate(utcTimeMillis: Long): Boolean = utcTimeMillis <= java.time.LocalDate.now().atStartOfDay(java.time.ZoneOffset.UTC).toInstant().toEpochMilli()
            })
            DatePickerDialog(onDismissRequest = { pickingDate = false }, confirmButton = {
                TextButton(onClick = { dateState.selectedDateMillis?.let { endDay = it }; pickingDate = false }) { Text(stringResource(R.string.desk_save)) }
            }, dismissButton = { TextButton(onClick = { pickingDate = false }) { Text(stringResource(R.string.desk_cancel)) } }) { DatePicker(state = dateState) }
        }
    }
    state.all.find { it.id == historyId }?.let { b ->
        val rows by remember(b.id) { vm.history(b.id) }.collectAsStateWithLifecycle(emptyList())
        var deleting by rememberSaveable(b.id) { mutableStateOf<String?>(null) }
        AlertDialog(icon = { DeskDialogIcon(Icons.Outlined.History) }, onDismissRequest = { historyId = null }, title = { Text(stringResource(R.string.desk_history)) }, text = {
            LazyColumn(Modifier.heightIn(max = 400.dp)) {
                items(rows.sortedByDescending { it.startedAt }, key = { it.syncId }) { s ->
                    Row { Text(s.startedAt.asAppDate() + " · " + stringResource(R.string.desk_session_minutes, s.durationSeconds / 60), Modifier.weight(1f))
                        TextButton(enabled = !vm.busy, onClick = { deleting = s.syncId }) { Text(stringResource(R.string.desk_delete_session)) } }
                }
                if (vm.error) item { Text(stringResource(R.string.desk_failed)) }
            }
        }, confirmButton = { TextButton(onClick = { historyId = null }) { Text(stringResource(R.string.desk_cancel)) } })
        deleting?.let { sessionId ->
            AlertDialog(icon = { DeskDialogIcon(Icons.Outlined.DeleteOutline, destructive = true) }, onDismissRequest = { deleting = null }, title = { Text(stringResource(R.string.desk_delete_session)) },
                text = { Text(b.title) }, confirmButton = {
                    TextButton(enabled = !vm.busy, onClick = { vm.mutate({ vm.deleteSession(b, sessionId) }, { deleting = null }) }) { Text(stringResource(R.string.desk_delete_session)) }
                }, dismissButton = { TextButton(onClick = { deleting = null }) { Text(stringResource(R.string.desk_cancel)) } })
        }
    }
    if (goalDialog) {
        var minutes by rememberSaveable { mutableIntStateOf(goal) }
        AlertDialog(icon = { DeskDialogIcon(Icons.Outlined.Flag) }, onDismissRequest = { goalDialog = false }, title = { Text(stringResource(R.string.desk_goal)) }, text = {
            Column {
                Text(stringResource(R.string.desk_session_minutes, minutes))
                Slider(value = minutes.toFloat(), onValueChange = { minutes = (it / 5).toInt() * 5 }, valueRange = 0f..180f, steps = 35)
                if (vm.error) Text(stringResource(R.string.desk_failed))
            }
        }, confirmButton = { TextButton(enabled = !vm.busy && minutes in 0..180,
            onClick = { vm.mutate({ vm.goal(minutes) }, { goalDialog = false }) }) { Text(stringResource(R.string.desk_save)) } },
            dismissButton = { TextButton(onClick = { goalDialog = false }) { Text(stringResource(R.string.desk_cancel)) } })
    }
}

/** Narrower than this (or in portrait), the Desk stays one grid. */
private val DESK_WIDE_MIN_WIDTH = 840.dp
