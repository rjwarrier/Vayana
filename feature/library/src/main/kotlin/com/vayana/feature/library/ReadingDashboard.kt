package com.vayana.feature.library

import com.vayana.core.database.model.isActiveForReading
import com.vayana.core.database.model.hasStartedReading
import com.vayana.core.database.model.orderedReadNext
import com.vayana.core.database.model.isFinished
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.clickable
import com.vayana.core.designsystem.component.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.AutoStories
import androidx.compose.material.icons.outlined.Edit
import androidx.compose.material.icons.outlined.Flag
import androidx.compose.material.icons.outlined.FormatQuote
import androidx.compose.material.icons.outlined.MoreVert
import androidx.compose.material.icons.outlined.Sync
import androidx.compose.material.icons.outlined.Spellcheck
import androidx.compose.material.icons.outlined.Watch
import androidx.compose.material.icons.outlined.VisibilityOff
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.res.pluralStringResource
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import com.vayana.core.common.DispatcherProvider
import com.vayana.core.database.model.Book
import com.vayana.core.database.repository.*
import com.vayana.core.datastore.settings.*
import com.vayana.core.designsystem.tokens.*
import androidx.compose.foundation.BorderStroke
import com.vayana.core.designsystem.theme.isMonochromeEink
import com.vayana.core.designsystem.theme.LocalDisplayProfile
import com.vayana.core.designsystem.theme.DisplayProfile
import com.vayana.core.filesystem.ResolvedBooks
import com.vayana.core.resources.R
import com.vayana.core.wear.WearSyncRules
import com.vayana.core.wear.CompanionLink
import dagger.hilt.android.lifecycle.HiltViewModel
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import javax.inject.Inject
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*

internal data class TodayState(val minutes: Int = 0, val goal: Int = 0, val words: Int = 0,
    val highlights: Int = 0, val current: Book? = null, val week: List<DeskReadingDay> = emptyList(), val plans: List<Pair<Book, FinishByPlan>> = emptyList(),
    val vayanaMinutes: Int = 0, val kelviMinutes: Int = 0, val kelviIncludedInGoal: Boolean = false,
    val dashboard: DeskDashboardFigures = DeskDashboardFigures(),
    val thisDeviceWeek: List<DeskReadingDay> = emptyList(), val unassignedWeek: List<DeskReadingDay> = emptyList())

@OptIn(ExperimentalCoroutinesApi::class)
@HiltViewModel
class ReadingDashboardViewModel @Inject constructor(
    resolved: ResolvedBooks,
    private val settings: SettingsRepository,
    tools: ReadingToolsRepository,
    private val sessions: ReadingSessionRepository,
    highlights: HighlightReviewRepository,
    words: VocabularyCardRepository,
    private val books: BookRepository,
    private val syncScheduler: com.vayana.core.sync.progress.ReadingStateSyncScheduler,
    dispatchers: DispatcherProvider,
    kelviAvailability: com.vayana.core.kelvi.KelviAvailability,
    companionLink: CompanionLink,
) : ViewModel() {
    internal val kelviInstalled = kelviAvailability.installed
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), false)
    /** Cold: the composable collects it only while started, so the watch is polled in the foreground only. */
    val watchConnection = companionLink.connection(WearSyncRules.WATCH)
    val enabled = settings.observe(SettingsRegistry.TodayCardEnabled)
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), true)
    internal val heroPreferences = combine(
        settings.snapshot.map { HeroCardPreferences(it.todayCardShowWeek, it.todayCardVerticalGapDp,
            splitKelviTime = it.todayCardSplitKelviTime) }.distinctUntilChanged(),
        settings.observe(SettingsRegistry.TodayCardMarginTop),
        settings.observe(SettingsRegistry.TodayCardExtraHeight),
    ) { base, margin, extraHeight ->
        base.copy(marginDp = margin, extraHeightDp = extraHeight)
    }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), HeroCardPreferences())
    internal suspend fun saveHeroPreferences(value: HeroCardPreferences) {
        settings.importFromMap(mapOf(
            SettingsRegistry.TodayCardShowWeek.key to value.showWeek.toString(),
            SettingsRegistry.TodayCardSplitKelviTime.key to value.splitKelviTime.toString(),
            SettingsRegistry.TodayCardMarginTop.key to value.marginDp.coerceIn(0, 32).toString(),
            SettingsRegistry.TodayCardMarginBottom.key to value.marginDp.coerceIn(0, 32).toString(),
            SettingsRegistry.TodayCardMarginLeft.key to value.marginDp.coerceIn(0, 32).toString(),
            SettingsRegistry.TodayCardMarginRight.key to value.marginDp.coerceIn(0, 32).toString(),
            SettingsRegistry.TodayCardVerticalGap.key to value.verticalGapDp.coerceIn(0, 24).toString(),
            SettingsRegistry.TodayCardExtraHeight.key to value.extraHeightDp.coerceIn(0, 240).toString(),
        ))
    }
    val capacity = settings.observe(SettingsRegistry.ReadNextCapacity)
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), 10)
    val queue = resolved.all.map { orderedReadNext(it) }
        .flowOn(dispatchers.default)
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), emptyList())
    private val clock = flow { while (true) { emit(System.currentTimeMillis()); delay(60_000) } }
        .shareIn(viewModelScope, SharingStarted.WhileSubscribed(), replay = 1)
    // Cold: load session rows only while the dialog is open, and roll over at local midnight.
    internal val todaySessions = clock.readingDays().flatMapLatest { day ->
        sessions.observeSince(day.start).map { rows ->
            TodaySessionsState(rows = todaySessionRows(rows, day.date, day.zone), zone = day.zone)
        }.onStart { emit(TodaySessionsState(loading = true, zone = day.zone)) }
            .catch { emit(TodaySessionsState(failed = true, zone = day.zone)) }
    }.flowOn(dispatchers.default)
    internal val sessionDeleteConfirmationDay = settings.observe(SettingsRegistry.SessionDeleteConfirmationDay)
    internal val includeKelviInDailyTime = settings.observe(SettingsRegistry.IncludeKelviInDailyTime)
    internal var savingKelviTime by mutableStateOf(false); private set
    internal var kelviTimeSaveFailed by mutableStateOf(false); private set
    internal fun includeKelviTime(include: Boolean) {
        if (savingKelviTime) return
        savingKelviTime = true
        kelviTimeSaveFailed = false
        viewModelScope.launch {
            try { settings.update(SettingsRegistry.IncludeKelviInDailyTime, include) }
            catch (cancelled: CancellationException) { throw cancelled }
            catch (_: Exception) { kelviTimeSaveFailed = true }
            finally { savingKelviTime = false }
        }
    }
    internal val sessionDeletions = TodaySessionDeletions(viewModelScope,
        remove = { sessions.deleteSession(it.bookId, it.syncId) },
        publish = { syncScheduler.requestPublish() },
        skipConfirmation = { settings.update(SettingsRegistry.SessionDeleteConfirmationDay, LocalDate.now().toString()) })
    private val reviewCounts = clock.flatMapLatest { now ->
        combine(highlights.observeDueCount(now), words.observeDueCount(now)) { h, w -> h to w }
    }
    internal val today = clock.readingDays().flatMapLatest { day ->
        val library = combine(resolved.all, tools.plans,
            settings.snapshot.map { it.dailyReadingGoalMinutes }.distinctUntilChanged()) { all, plans, goal ->
            todayLibraryState(all, plans, goal, day.date)
        }.flowOn(dispatchers.default)
        val weekStart = day.date.minusDays(6).atStartOfDay(day.zone).toInstant().toEpochMilli()
        val readingWeek = combine(sessions.observeOverlappingSince(weekStart), includeKelviInDailyTime,
            settings.observe(SettingsRegistry.KindleDeviceName)) { rows, include, deviceName ->
            deskReadingWeeks(rows, day.date, day.zone, include, deviceName) to include
        }.flowOn(dispatchers.default)
        val sessionFigures = includeKelviInDailyTime.flatMapLatest { include ->
            val before = day.date.plusDays(1).atStartOfDay(day.zone).toInstant().toEpochMilli()
            sessions.observeTimings(before, include).map { deskSessionFigures(it, day.date, day.zone) as DeskSessionFigures? }
        }.onStart { emit(null) }.catch { emit(null) }.flowOn(dispatchers.default)
        val dashboardSettings = combine(sessionFigures, settings.observe(SettingsRegistry.WeekStart)) { figures, start -> figures to start.day }
        combine(library, readingWeek, reviewCounts, dashboardSettings) { state, reading, counts, dashboard ->
            val (h, w) = counts
            val (weeks, include) = reading
            val week = weeks.allDevices
            state.copy(minutes = week.last().minutes, week = week, words = w, highlights = h,
                thisDeviceWeek = weeks.thisDevice, unassignedWeek = weeks.unassigned,
                vayanaMinutes = week.last().vayanaMinutes, kelviMinutes = week.last().kelviMinutes, kelviIncludedInGoal = include,
                dashboard = deskDashboardFigures(week, dashboard.first, day.date, dashboard.second))
        }
    }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), TodayState())
    private val _error = MutableStateFlow(false)
    val error = _error.asStateFlow()
    fun clearError() { _error.value = false }
    private fun mutate(action: suspend () -> Unit) { viewModelScope.launch {
        try { action() } catch (cancelled: CancellationException) { throw cancelled }
        catch (_: Exception) { _error.value = true }
    } }
    fun showToday(show: Boolean) = mutate { settings.update(SettingsRegistry.TodayCardEnabled, show) }
    fun capacity(value: Int) = mutate { settings.update(SettingsRegistry.ReadNextCapacity, value.coerceIn(2, 50)) }
    fun move(id: Long, delta: Int) = mutate {
        val current = orderedReadNext(books.observeAll().first()).map { it.id }.toMutableList()
        val from = current.indexOf(id)
        val to = from + delta
        if (from >= 0 && to in current.indices) {
            current.add(to, current.removeAt(from))
            books.reorderReadNext(current)
            syncScheduler.requestPublish()
        }
    }
    fun pin(book: Book) = mutate {
        books.pinReadNext(book.id, !book.readNextPinned)
        syncScheduler.requestPublish()
    }
    fun remove(id: Long) = mutate {
        books.setReadNext(id, false)
        syncScheduler.requestPublish()
    }
    suspend fun disposition(id: Long, status: String, reason: String?) {
        books.updateDisposition(id, status, reason)
        syncScheduler.requestPublish()
    }
}

internal data class ReadingDay(val date: LocalDate, val start: Long, val zone: ZoneId = ZoneId.systemDefault())

/** Minute ticks refresh due reviews; session/library subscriptions only change at local midnight or a zone change. */
internal fun Flow<Long>.readingDays(zone: () -> ZoneId = { ZoneId.systemDefault() }): Flow<ReadingDay> = map { now ->
    val currentZone = zone()
    val date = Instant.ofEpochMilli(now).atZone(currentZone).toLocalDate()
    ReadingDay(date, date.atStartOfDay(currentZone).toInstant().toEpochMilli(), currentZone)
}.distinctUntilChanged()

internal fun todayLibraryState(all: List<Book>, plans: Map<String, LocalDate>, goal: Int, date: LocalDate): TodayState {
    var current: Book? = null
    val dailyPlans = ArrayList<Pair<Book, FinishByPlan>>(3)
    for (book in all) {
        // A book read again after its finish date (marked finished early, or by an import) is being read now.
        val finished = book.finishedReadingAt?.let { finishedAt -> (book.lastReadAt ?: 0L) <= finishedAt } == true
        if (!book.isActiveForReading() || finished || !(book.readingPercent < 1f)) continue
        if (book.hasLocalReadableSource() && book.hasStartedReading() &&
            (current == null || (book.lastReadAt ?: 0L) > (current.lastReadAt ?: 0L))) current = book
        if (dailyPlans.size < 3) plans[book.syncId]?.let { dailyPlans += book to finishByPlan(book, it, date) }
    }
    return TodayState(goal = goal, current = current, plans = dailyPlans)
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun TodayCard(showContinue: Boolean = true, onGoal: (() -> Unit)? = null, onDetails: (() -> Unit)? = null, onContinue: (Book) -> Unit, onWords: () -> Unit, onHighlights: () -> Unit,
    viewModel: ReadingDashboardViewModel = hiltViewModel()) {
    val enabled by viewModel.enabled.collectAsStateWithLifecycle()
    if (!enabled) return
    val heroPreferences by viewModel.heroPreferences.collectAsStateWithLifecycle()
    val kelviInstalled by viewModel.kelviInstalled.collectAsStateWithLifecycle()
    val splitKelviTime = heroPreferences.splitKelviTime && kelviInstalled
    val chartStateHolder = rememberSaveableStateHolder()
    var editingHero by rememberSaveable { mutableStateOf(false) }
    var showingSessions by rememberSaveable { mutableStateOf(false) }
    val loadedState by viewModel.today.collectAsStateWithLifecycle()
    val state = if (showContinue) loadedState else loadedState.copy(current = null)
    val watchConnected by viewModel.watchConnection.collectAsStateWithLifecycle(initialValue = false)
    var optionsExpanded by remember { mutableStateOf(false) }
    val controlSize = if (LocalDisplayProfile.current == DisplayProfile.E_INK) Sizes.touchTargetEink else Sizes.touchTarget
    // Keep the large dashboard surface calm even after the goal is reached. Achievement
    // color belongs on the ring and status rather than flooding the whole card.
    val containerColor = MaterialTheme.colorScheme.surfaceContainerHigh
    val contentColor = MaterialTheme.colorScheme.onSurface
    Surface(
        shape = RoundedCornerShape(Radii.extraLargeIncreased),
        color = containerColor,
        contentColor = contentColor,
        border = if (isMonochromeEink()) BorderStroke(Strokes.hairlineEink, MaterialTheme.colorScheme.outline) else null,
        modifier = Modifier.fillMaxWidth().deskContentSize(),
    ) {
        Column(
            Modifier.padding(heroPreferences.marginDp.dp),
            verticalArrangement = Arrangement.spacedBy(heroPreferences.verticalGapDp.dp),
        ) {
            // The title row's touch target already separates it from the ring.
            Column {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    Text(stringResource(R.string.desk_chart_today), Modifier.weight(1f),
                        style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                    if (watchConnected) {
                        val connected = stringResource(R.string.today_watch_connected)
                        Row(Modifier.clearAndSetSemantics { contentDescription = connected },
                            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Spacing.xs)) {
                            Icon(Icons.Outlined.Watch, null, Modifier.size(16.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
                            Text(stringResource(R.string.desk_watch_short), style = MaterialTheme.typography.labelMedium,
                                color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                    // The dots line up with the card's content edge; the touch target reaches into the margin.
                    Box(Modifier.offset(x = minOf(Spacing.md, heroPreferences.marginDp.dp))) {
                        IconButton(onClick = { optionsExpanded = true }, modifier = Modifier.size(controlSize)) {
                            Icon(Icons.Outlined.MoreVert, stringResource(R.string.today_options),
                                tint = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                        VayanaDropdownMenu(expanded = optionsExpanded, onDismissRequest = { optionsExpanded = false }, groups = listOf(
                            VayanaMenuGroup(buildList {
                                add(VayanaMenuItem(stringResource(R.string.desk_edit_hero), { editingHero = true }, Icons.Outlined.Edit))
                                add(VayanaMenuItem(stringResource(R.string.desk_today_sync_sessions), { showingSessions = true }, Icons.Outlined.Sync))
                                onGoal?.let { add(VayanaMenuItem(stringResource(R.string.desk_goal), it, Icons.Outlined.Flag)) }
                                onDetails?.let { add(VayanaMenuItem(stringResource(R.string.desk_details), it, Icons.Outlined.AutoStories)) }
                            }),
                            VayanaMenuGroup(buildList {
                                if (state.highlights > 0) add(VayanaMenuItem(pluralStringResource(R.plurals.today_highlights_due, state.highlights, state.highlights), onHighlights, Icons.Outlined.FormatQuote))
                            }),
                            VayanaMenuGroup(listOf(VayanaMenuItem(stringResource(R.string.today_hide), { viewModel.showToday(false) }, Icons.Outlined.VisibilityOff))),
                        ))
                    }
                }
                DeskHeroSummary(state.minutes, state.goal, onGoal, state.dashboard, onDetails,
                    splitKelviTime = splitKelviTime, vayanaMinutes = state.vayanaMinutes,
                    kelviMinutes = state.kelviMinutes, kelviIncludedInGoal = state.kelviIncludedInGoal)
            }
            if (heroPreferences.showWeek) chartStateHolder.SaveableStateProvider("hero-week-chart") {
                DeskWeekChart(state.week, state.goal, verticalGap = heroPreferences.verticalGapDp.dp,
                    extraHeight = heroPreferences.extraHeightDp.dp, splitKelviTime = splitKelviTime,
                    thisDeviceDays = state.thisDeviceWeek, unassignedDays = state.unassignedWeek)
            }
            if (!heroPreferences.showWeek && heroPreferences.extraHeightDp > 0) {
                Spacer(Modifier.height(heroPreferences.extraHeightDp.dp))
            }
            state.current?.let { book ->
                Button(
                    onClick = { onContinue(book) },
                    modifier = Modifier.fillMaxWidth(),
                    shape = Radii.buttonShape,
                ) {
                    Icon(Icons.Outlined.AutoStories, contentDescription = null)
                    Spacer(Modifier.width(Spacing.sm))
                    Text(
                        stringResource(R.string.today_continue_book, book.homeLibraryDisplayTitle),
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
            if (state.words > 0) {
                AssistChip(
                    onClick = onWords,
                    label = { Text(pluralStringResource(R.plurals.today_words_due, state.words, state.words)) },
                    leadingIcon = { Icon(Icons.Outlined.Spellcheck, contentDescription = null) },
                )
            } else if (state.current == null && state.highlights == 0) {
                Text(stringResource(R.string.today_caught_up), style = MaterialTheme.typography.bodyMedium)
            }
            state.plans.forEach { (book, plan) ->
                val label = when (plan.unit) {
                    PlanUnit.MINUTES -> stringResource(R.string.today_plan_minutes_compact, plan.amount, book.homeLibraryDisplayTitle)
                    PlanUnit.PAGES -> stringResource(R.string.today_plan_pages_compact, plan.amount, book.homeLibraryDisplayTitle)
                    PlanUnit.PERCENT -> stringResource(R.string.today_plan_percent_compact, plan.amount, book.homeLibraryDisplayTitle)
                    else -> stringResource(R.string.today_plan_overdue_compact, book.homeLibraryDisplayTitle)
                }
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(Spacing.sm),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Icon(Icons.Outlined.Flag, contentDescription = null, tint = contentColor.copy(alpha = 0.72f))
                    Text(
                        label,
                        style = MaterialTheme.typography.bodySmall,
                        color = contentColor.copy(alpha = 0.82f),
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
        }
    }
    if (editingHero) HeroCardEditorDialog(
        initial = heroPreferences,
        kelviInstalled = kelviInstalled,
        onDismiss = { editingHero = false },
        onSave = viewModel::saveHeroPreferences,
    )
    if (showingSessions) {
        val sessions by viewModel.todaySessions.collectAsStateWithLifecycle(initialValue = TodaySessionsState(loading = true))
        val confirmationDay by viewModel.sessionDeleteConfirmationDay.collectAsStateWithLifecycle(initialValue = "")
        val deletions by viewModel.sessionDeletions.state.collectAsStateWithLifecycle()
        val includeKelvi by viewModel.includeKelviInDailyTime.collectAsStateWithLifecycle(initialValue = false)
        TodaySyncSessionsDialog(sessions, confirmationDay, deletions,
            kelviInstalled = kelviInstalled,
            includeKelvi = includeKelvi, savingKelviTime = viewModel.savingKelviTime,
            kelviTimeSaveFailed = viewModel.kelviTimeSaveFailed, onIncludeKelviChange = viewModel::includeKelviTime,
            onDelete = viewModel.sessionDeletions::delete, onDismiss = { showingSessions = false })
    }

}

@Composable
internal fun ReadNextManagerDialog(onDismiss: () -> Unit, onBook: (Book) -> Unit,
    viewModel: ReadingDashboardViewModel = hiltViewModel()) {
    val queue by viewModel.queue.collectAsStateWithLifecycle()
    val capacity by viewModel.capacity.collectAsStateWithLifecycle()
    val error by viewModel.error.collectAsStateWithLifecycle()
    AlertDialog(onDismissRequest = onDismiss, title = { Text(stringResource(R.string.queue_manage)) }, text = {
        Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(Spacing.sm)) {
            Text(stringResource(R.string.queue_capacity_hint, queue.size, capacity))
            Row {
                TextButton(onClick = { viewModel.capacity(capacity - 1) }, enabled = capacity > 2) { Text("−") }
                Text(capacity.toString())
                TextButton(onClick = { viewModel.capacity(capacity + 1) }, enabled = capacity < 50) { Text("+") }
            }
            if (queue.isEmpty()) Text(stringResource(R.string.queue_empty))
            queue.forEachIndexed { index, book ->
                TextButton(onClick = { onDismiss(); onBook(book) }) { Text(book.title) }
                Row(Modifier.fillMaxWidth()) {
                    TextButton(onClick = { viewModel.move(book.id, -1) }, enabled = index > 0 && queue[index - 1].readNextPinned == book.readNextPinned) { Text(stringResource(R.string.queue_move_up)) }
                    TextButton(onClick = { viewModel.move(book.id, 1) }, enabled = index < queue.lastIndex && queue[index + 1].readNextPinned == book.readNextPinned) { Text(stringResource(R.string.queue_move_down)) }
                }
                Row {
                    TextButton(onClick = { viewModel.pin(book) }) { Text(stringResource(if (book.readNextPinned) R.string.queue_unpin else R.string.queue_pin)) }
                    TextButton(onClick = { viewModel.remove(book.id) }) { Text(stringResource(R.string.queue_remove)) }
                }
                HorizontalDivider()
            }
            if (error) Text(stringResource(R.string.feature_action_failed), color = MaterialTheme.colorScheme.error)
        }
    }, confirmButton = { TextButton(onClick = onDismiss) { Text(stringResource(R.string.tools_close)) } })
}

@Composable
internal fun BookDispositionControl(
    book: Book,
    modifier: Modifier = Modifier,
    asChip: Boolean = false,
    viewModel: ReadingDashboardViewModel = hiltViewModel(),
) {
    val displayedDisposition = if (book.readingDisposition == "READING" && book.isFinished()) "ACTIVE" else book.readingDisposition
    var editing by rememberSaveable(book.id) { mutableStateOf(false) }
    if (asChip) {
        AssistChip(
            onClick = { editing = true },
            label = {
                Text(stringResource(R.string.reading_disposition) + " · " + stringResource(dispositionLabel(displayedDisposition)))
            },
            leadingIcon = {
                Icon(
                    imageVector = Icons.Outlined.Edit,
                    contentDescription = null,
                    modifier = Modifier.size(AssistChipDefaults.IconSize),
                )
            },
            modifier = modifier,
        )
    } else {
        TextButton(onClick = { editing = true }, modifier = modifier) {
            Text(stringResource(R.string.reading_disposition) + ": " + stringResource(dispositionLabel(displayedDisposition)))
        }
    }
    if (!editing) return
    var status by remember(book.id) { mutableStateOf(displayedDisposition) }
    var reason by remember(book.id) { mutableStateOf(book.dispositionReason.orEmpty()) }
    var busy by remember { mutableStateOf(false) }
    var failed by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    AlertDialog(onDismissRequest = { if (!busy) editing = false }, title = { Text(stringResource(R.string.reading_disposition)) }, text = {
        Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(Spacing.sm)) {
            Text(stringResource(if (status == "READING" && book.readingPercent >= 1f)
                R.string.disposition_reading_restart_hint else R.string.disposition_hint))
            listOf("ACTIVE", "READING", "NOT_READING", "PAUSED", "DNF").forEach { value -> FilterChip(selected = value == status,
                onClick = { status = value }, label = { Text(stringResource(dispositionLabel(value))) }, enabled = !busy) }
            OutlinedTextField(value = reason, onValueChange = { reason = it.take(2000) }, label = { Text(stringResource(R.string.disposition_reason)) }, enabled = !busy)
            if (failed) Text(stringResource(R.string.feature_action_failed), color = MaterialTheme.colorScheme.error)
        }
    }, confirmButton = { TextButton(enabled = !busy, onClick = { busy = true; scope.launch {
        try { viewModel.disposition(book.id, status, reason); editing = false }
        catch (cancelled: CancellationException) { throw cancelled } catch (_: Exception) { failed = true }
        finally { busy = false }
    } }) { Text(stringResource(R.string.disposition_save)) } }, dismissButton = {
        TextButton(enabled = !busy, onClick = { editing = false }) { Text(stringResource(R.string.tools_close)) }
    })
}

private fun dispositionLabel(value: String): Int = when (value) {
    "READING" -> R.string.offline_book_status_reading
    "NOT_READING" -> R.string.desk_not_reading
    "PAUSED" -> R.string.disposition_paused
    "DNF" -> R.string.disposition_dnf
    else -> R.string.disposition_active
}
