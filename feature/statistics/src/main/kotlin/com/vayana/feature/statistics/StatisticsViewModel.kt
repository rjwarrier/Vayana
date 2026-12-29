package com.vayana.feature.statistics

import com.vayana.core.database.model.hasStartedReading
import com.vayana.core.database.model.shownReadingPercent
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.vayana.core.database.model.Annotation
import com.vayana.core.database.model.AnnotationType
import com.vayana.core.database.model.isCommunityQuote
import com.vayana.core.database.model.Book
import com.vayana.core.database.model.ReadingSession
import com.vayana.core.database.model.countsTowardDailyTime
import com.vayana.core.database.model.VocabularyCard
import com.vayana.core.database.model.WordLookupStat
import com.vayana.core.database.repository.AnnotationRepository
import com.vayana.core.database.repository.BookRepository
import com.vayana.core.database.repository.HighlightReviewRepository
import com.vayana.core.database.repository.ReadingSessionRepository
import com.vayana.core.database.repository.VocabularyCardRepository
import com.vayana.core.database.repository.WordLookupStatRepository
import com.vayana.core.datastore.settings.SettingsRegistry
import com.vayana.core.datastore.settings.SettingsRepository
import kotlinx.coroutines.launch
import com.vayana.core.filesystem.StorageRoots
import android.content.Context
import dagger.hilt.android.qualifiers.ApplicationContext
import java.io.File
import dagger.hilt.android.lifecycle.HiltViewModel
import java.time.DayOfWeek
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.util.concurrent.TimeUnit
import javax.inject.Inject
import kotlin.math.ceil
import kotlin.math.roundToInt
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.flowOn
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.shareIn
import kotlinx.coroutines.flow.stateIn

data class DailyReadingMinutes(
    val date: LocalDate,
    /** Minutes read that day, or [FutureDayMinutes] for a date after today (a trailing cell in
     *  the current, still-incomplete week of the grid) - distinct from a past day that had zero. */
    val minutes: Int,
) {
    val isFuture: Boolean get() = minutes == FutureDayMinutes
}

const val FutureDayMinutes = -1

data class ReadingPaceEstimate(
    val bookTitle: String,
    val estimatedDaysRemaining: Int,
)

/** One tag treated as a genre: how many books carry it and how much time has gone into them. */
data class GenreStat(
    val name: String,
    val bookCount: Int,
    val totalSeconds: Long,
)

data class ReadingHabits(
    val busiestDayOfWeek: DayOfWeek?,
    val averageSessionMinutes: Int,
    /** Average days from starting a book to finishing it, across books with both timestamps. */
    val averageDaysToFinish: Int?,
    val booksFinishedLastYear: Int,
)

data class AuthorStat(
    val author: String,
    val bookCount: Int,
    val totalSeconds: Long,
)

/** How much of an author's imported catalog has actually been finished - "of what I own", not a
 *  claim about the author's or series' true total, which this app has no way to know. */
data class SeriesProgress(
    val seriesName: String,
    val finishedCount: Int,
    val totalCount: Int,
)

data class VocabularyGrowth(
    val masteredFraction: Float,
    /** Last [VocabularyGrowthWeeks] weeks of new-card counts, oldest first. */
    val weeklyNewCards: List<Int>,
)

/** Reading time recorded on one synced device (by its sync device name). */
data class DeviceStat(
    val name: String,
    val totalSeconds: Long,
    val sessionCount: Int,
    val lastReadAt: Long,
)

data class StatisticsSummary(
    val readingRecords: List<Book> = emptyList(),
    val totalBooks: Int = 0,
    val readingBooks: Int = 0,
    val finishedBooks: Int = 0,
    val averageProgressPercent: Int = 0,
    val totalAnnotations: Int = 0,
    val notesWithText: Int = 0,
    /** Today's rotating set of highlights to resurface; the card shows the first and opens the rest. */
    val highlightsToRevisit: List<Annotation> = emptyList(),
    val topLookedUpWords: List<WordLookupStat> = emptyList(),
    val sessionCount: Int = 0,
    val totalReadingSeconds: Long = 0L,
    val longestSessionSeconds: Long = 0L,
    val currentStreakDays: Int = 0,
    val todayReadingMinutes: Int = 0,
    val todayListeningMinutes: Int = 0,
    val recentWeekReadingMinutes: Int = 0,
    val dailyGoalMinutes: Int = 0,
    val booksFinishedThisYear: Int = 0,
    val yearlyGoalBooks: Int = 0,
    val yearInBooks: YearInBooks? = null,
    /** The shareable review of the year; null until there is a year's reading to show. */
    val yearReview: YearReview? = null,
    /** Weeks (starting on the user's first day of the week) ending this week, oldest first, sized to a whole number of 7-day
     *  columns so the UI can chunk it directly with no partial-week special-casing - a
     *  GitHub-style contribution grid. Between [MinActivityGridWeeks] and [ActivityGridWeeks]
     *  weeks wide depending on how long there's been any activity to show. */
    val dailyReadingMinutes: List<DailyReadingMinutes> = emptyList(),
    val readingPace: ReadingPaceEstimate? = null,
    /** Tags treated as genres, richest (most time invested) first. */
    val genreStats: List<GenreStat> = emptyList(),
    val readingHabits: ReadingHabits? = null,
    val uniqueAuthorCount: Int = 0,
    val topAuthor: AuthorStat? = null,
    val topSeries: SeriesProgress? = null,
    val vocabularyGrowth: VocabularyGrowth? = null,
)

@HiltViewModel
class StatisticsViewModel @Inject constructor(
    bookRepository: BookRepository,
    annotationRepository: AnnotationRepository,
    wordLookupStatRepository: WordLookupStatRepository,
    readingSessionRepository: ReadingSessionRepository,
    private val settingsRepository: SettingsRepository,
    vocabularyCardRepository: VocabularyCardRepository,
    highlightReviewRepository: HighlightReviewRepository,
    storageRoots: StorageRoots,
    resolvedBooks: com.vayana.core.filesystem.ResolvedBooks,
    @ApplicationContext context: Context,
) : ViewModel() {
    /** One live query shared by the summary and the library size, instead of two. */
    private val books = bookRepository.observeAll()
        .shareIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), replay = 1)

    /** One live query shared by the summary and the due-highlights list, instead of two. */
    private val annotations = annotationRepository.observeAll()
        .shareIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), replay = 1)

    private val summarySettings = settingsRepository.snapshot
        .map { settings ->
            SummarySettings(
                dailyGoalMinutes = settings.dailyReadingGoalMinutes,
                yearlyGoalBooks = settings.yearlyBooksGoal,
                finishedThreshold = settings.finishedFraction,
                firstDayOfWeek = settings.weekStart.day,
                includeKelviInDailyTime = settings.includeKelviInDailyTime,
            )
        }
        .distinctUntilChanged()

    /** One live query shared by the summary and the period stats, instead of two. */
    private val sessions = readingSessionRepository.observeAll()
        .shareIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), replay = 1)

    private val coreInputs = combine(
        resolvedBooks.all,
        annotations,
        // Taps on "the" or "he" are slips, not words someone wanted to learn: they'd crowd out the real ones.
        wordLookupStatRepository.observeTop(TopLookedUpWordsLimit * 6)
            .map { words -> words.filterNot { it.word.lowercase().replace('’', '\'') in CommonWords }.take(TopLookedUpWordsLimit) },
        sessions,
        summarySettings,
    ) { books, annotations, topWords, sessions, settings -> CoreInputs(books, annotations, topWords, sessions, settings) }

    /** One live query shared by the summary and the card count, instead of two. */
    private val vocabularyCards = vocabularyCardRepository.observeAll()
        .shareIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), replay = 1)

    private val summaryCalculator = StatisticsSummaryCalculator()
    private val calendar = kotlinx.coroutines.flow.flow {
        while (true) {
            val zone = ZoneId.systemDefault()
            emit(LocalDate.now(zone) to zone)
            kotlinx.coroutines.delay(30_000)
        }
    }.distinctUntilChanged()
    val summary: StateFlow<StatisticsSummary> = combine(
        coreInputs,
        vocabularyCards,
        calendar,
    ) { inputs, vocabularyCards, calendar ->
        summaryCalculator.calculate(
            books = inputs.books,
            annotations = inputs.annotations,
            topWords = inputs.topWords,
            sessions = inputs.sessions,
            vocabularyCards = vocabularyCards,
            dailyGoalMinutes = inputs.settings.dailyGoalMinutes,
            yearlyGoalBooks = inputs.settings.yearlyGoalBooks,
            finishedThreshold = inputs.settings.finishedThreshold,
            firstDayOfWeek = inputs.settings.firstDayOfWeek,
            includeKelviInDailyTime = inputs.settings.includeKelviInDailyTime,
            today = calendar.first, zone = calendar.second,
        )
    }
        // Cached domains still do CPU work when their own inputs change; keep that work off the main thread.
        .flowOn(Dispatchers.Default)
        .distinctUntilChanged()
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), StatisticsSummary())

    /** Line or bars in the hero chart; kept in settings so it survives restarts. */
    val lineChart: StateFlow<Boolean> = settingsRepository.snapshot.map { it.statisticsLineChart }
        .distinctUntilChanged()
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), false)

    fun setLineChart(line: Boolean) {
        viewModelScope.launch { settingsRepository.update(SettingsRegistry.StatisticsLineChart, line) }
    }

    internal val yearCardPreferences = settingsRepository.observe(SettingsRegistry.YearBooksCard)
        .map(YearBooksCardPreferences::decode)
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), YearBooksCardPreferences())

    internal suspend fun saveYearCardPreferences(preferences: YearBooksCardPreferences, goal: Int) {
        settingsRepository.update(SettingsRegistry.YearlyBooksGoal, goal.coerceIn(0, 100))
        settingsRepository.update(SettingsRegistry.YearBooksCard, preferences.encode())
    }

    private val _period = MutableStateFlow(StatsPeriod.WEEK)
    val period: StateFlow<StatsPeriod> = _period

    fun selectPeriod(period: StatsPeriod) { _period.value = period }

    /** The hero and the cards about the selected week, month, year or all time. */
    val periodStats: StateFlow<PeriodStats> = combine(resolvedBooks.all, sessions, summarySettings, _period, calendar) { books, sessions, settings, period, calendar ->
        periodStats(period, sessions, books, settings.firstDayOfWeek, calendar.first, calendar.second)
    }
        .flowOn(Dispatchers.Default)
        .distinctUntilChanged()
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), PeriodStats(StatsPeriod.WEEK))

    /**
     * How much room the book files take. Measured again only when a book's file changes (added, replaced, removed),
     * not on every progress save that re-emits the books: each measurement stats every file.
     */
    val libraryStorage: StateFlow<LibraryStorage?> = books
        .map { it.fileRefs() }
        .distinctUntilChanged()
        .map { refs -> libraryStorage(refs) { path -> storageRoots.resolve(path).takeIf { it.isFile }?.length() } }
        .flowOn(Dispatchers.IO)
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), null)

    private val storageWalkRoots = listOfNotNull(context.dataDir, storageRoots.rootDir, context.externalCacheDir)
    private val storageRules = context.storageRules(storageRoots.rootDir)

    /**
     * Everything the app keeps on this device, measured again when books, notes or saved words change (the files and
     * the database that grow with them); a walk of every file, so not on each progress save.
     */
    val deviceStorage: StateFlow<DeviceStorage?> = combine(
        books.map { it.fileRefs() }.distinctUntilChanged(),
        annotations.map { it.size }.distinctUntilChanged(),
        vocabularyCards.map { it.size }.distinctUntilChanged(),
    ) { _, _, _ -> Unit }
        .map { measureDeviceStorage(storageWalkRoots, storageRules) }
        .flowOn(Dispatchers.IO)
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), null)

    /** Highlights whose review has come round, or that were never reviewed, ready for the review screen. */
    private val highlightDueNow = MutableStateFlow(System.currentTimeMillis())

    fun refreshHighlightDue() { highlightDueNow.value = System.currentTimeMillis() }

    val highlightsDue: StateFlow<List<Annotation>> = highlightDueNow
        .flatMapLatest { now -> highlightReviewRepository.observeDue(now, ReviewSessionSize) }
        .flowOn(Dispatchers.Default)
        .distinctUntilChanged()
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), emptyList())

    val vocabularyCardCount: StateFlow<Int> = vocabularyCards
        .map { it.size }
        .distinctUntilChanged()
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), 0)

    /** Saved words due for review, counted from when the screen starts watching. */
    val vocabularyDueCount: StateFlow<Int> = vocabularyCardRepository.observeDueCount()
        .distinctUntilChanged()
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), 0)
}

private data class CoreInputs(
    val books: List<Book>,
    val annotations: List<Annotation>,
    val topWords: List<WordLookupStat>,
    val sessions: List<ReadingSession>,
    val settings: SummarySettings,
)

private data class SummarySettings(
    val dailyGoalMinutes: Int,
    val yearlyGoalBooks: Int,
    val finishedThreshold: Float,
    val firstDayOfWeek: DayOfWeek,
    val includeKelviInDailyTime: Boolean = true,
)

/** Single-entry caches keep independent domains from rebuilding each other's charts and aggregates. */
internal class StatisticsSummaryCalculator {
    private var readingInputs: ReadingInputs? = null
    private var reading = StatisticsSummary()
    private var annotationInputs: Pair<List<Annotation>, Pair<LocalDate, ZoneId>>? = null
    private var notes = 0
    private var ownMarks = 0
    private var highlights = emptyList<Annotation>()
    private var yearHighlights = 0
    private var yearNotes = 0
    private var vocabularyInputs: VocabularyInputs? = null
    private var growth: VocabularyGrowth? = null
    private var yearWords = 0

    fun calculate(
        books: List<Book>, annotations: List<Annotation>, topWords: List<WordLookupStat>,
        sessions: List<ReadingSession>, vocabularyCards: List<VocabularyCard>,
        dailyGoalMinutes: Int, yearlyGoalBooks: Int, finishedThreshold: Float, firstDayOfWeek: DayOfWeek,
        zone: ZoneId = ZoneId.systemDefault(), today: LocalDate = LocalDate.now(zone),
        includeKelviInDailyTime: Boolean = true,
    ): StatisticsSummary {
        val nextReading = ReadingInputs(books, sessions,
            SummarySettings(dailyGoalMinutes, yearlyGoalBooks, finishedThreshold, firstDayOfWeek, includeKelviInDailyTime), today, zone)
        if (readingInputs != nextReading) {
            reading = books.readingSummary(sessions, dailyGoalMinutes, yearlyGoalBooks, finishedThreshold, firstDayOfWeek, today, zone, includeKelviInDailyTime)
            readingInputs = nextReading
        }
        val nextAnnotations = annotations to (today to zone)
        if (annotationInputs != nextAnnotations) {
            // Your own marks: Goodreads community quotes are thousands of other readers' highlights, not yours.
            val own = annotations.filter { !it.isDeleted && !it.isCommunityQuote() }
            ownMarks = own.size
            notes = own.count { !it.readerNote.isNullOrBlank() }
            highlights = dailyHighlights(annotations, today)
            val marks = annotations.filter {
                !it.isDeleted && !it.isCommunityQuote() && Instant.ofEpochMilli(it.createdAt).atZone(zone).year == today.year
            }
            yearHighlights = marks.count { it.type == AnnotationType.HIGHLIGHT }
            yearNotes = marks.count { !it.readerNote.isNullOrBlank() }
            annotationInputs = nextAnnotations
        }
        val nextVocabulary = VocabularyInputs(vocabularyCards, today, zone, firstDayOfWeek)
        if (vocabularyInputs != nextVocabulary) {
            growth = vocabularyGrowth(vocabularyCards, zone, today, firstDayOfWeek)
            yearWords = vocabularyCards.count { Instant.ofEpochMilli(it.createdAt).atZone(zone).year == today.year }
            vocabularyInputs = nextVocabulary
        }
        return reading.copy(
            totalAnnotations = ownMarks,
            notesWithText = notes,
            highlightsToRevisit = highlights,
            topLookedUpWords = topWords,
            vocabularyGrowth = growth,
            yearReview = reading.yearReview?.copy(highlights = yearHighlights, notes = yearNotes, savedWords = yearWords),
        )
    }

    private data class ReadingInputs(val books: List<Book>, val sessions: List<ReadingSession>,
        val settings: SummarySettings, val today: LocalDate, val zone: ZoneId)
    private data class VocabularyInputs(val cards: List<VocabularyCard>, val today: LocalDate,
        val zone: ZoneId, val firstDayOfWeek: DayOfWeek)
}

private fun List<Book>.readingSummary(
    sessions: List<ReadingSession>,
    dailyGoalMinutes: Int,
    yearlyGoalBooks: Int,
    finishedThreshold: Float,
    firstDayOfWeek: DayOfWeek,
    today: LocalDate,
    zone: ZoneId,
    includeKelviInDailyTime: Boolean,
): StatisticsSummary {
    val average = averageActiveProgressPercent(finishedThreshold)
    val countedSessions = sessions.filter { it.durationSeconds >= MinCountedSessionSeconds }
    val dailySessions = countedSessions.filter { it.countsTowardDailyTime(includeKelviInDailyTime) }
    // One pass over sessions, keyed by day, backs the streak check, the activity chart, and the
    // pace estimate below - the alternative (re-filtering the session list per day) is quadratic
    // in the chart window for no benefit.
    val secondsByDate: Map<LocalDate, Long> = dailySessions
        .groupingBy { Instant.ofEpochMilli(it.startedAt).atZone(zone).toLocalDate() }
        .fold(0L) { total, session -> total + session.durationSeconds }
    var streak = 0
    var probe = today
    // A streak "survives" a still-open today with zero sessions - it only breaks once yesterday
    // is also missing, so reading last night still shows a live streak this morning.
    if (today !in secondsByDate) probe = today.minusDays(1)
    while (probe in secondsByDate) {
        streak++
        probe = probe.minusDays(1)
    }
    // Week columns starting on [firstDayOfWeek], GitHub-style: the grid always ends on this week's last day
    // regardless of what day "today" is, so the column count and shape never change day to day -
    // only how many trailing cells in the last column are still in the future.
    val currentWeekStart = today.startOfWeek(firstDayOfWeek)
    val maxLookbackStart = currentWeekStart.minusWeeks((ActivityGridWeeks - 1).toLong())
    val minLookbackStart = currentWeekStart.minusWeeks((MinActivityGridWeeks - 1).toLong())
    // A brand-new library has no reason to drag in 53 weeks of empty squares before the first
    // book was even added - start the grid at the first real activity instead, still bounded to
    // at least MinActivityGridWeeks (so day one doesn't look like a single bare column) and at
    // most ActivityGridWeeks (so a long-lived library still gets the familiar year view).
    val earliestActivityDate = (sessions.minOfOrNull { it.startedAt } ?: minOfOrNull { it.createdAt })
        ?.let { Instant.ofEpochMilli(it).atZone(zone).toLocalDate() }
    val earliestWeekStart = earliestActivityDate?.startOfWeek(firstDayOfWeek)
    val gridStart = (earliestWeekStart ?: minLookbackStart).coerceIn(maxLookbackStart, minLookbackStart)
    val totalWeeks = ((currentWeekStart.toEpochDay() - gridStart.toEpochDay()) / 7 + 1).toInt()
    val dailyReadingMinutes = (0 until totalWeeks * 7).map { offset ->
        val date = gridStart.plusDays(offset.toLong())
        val minutes = if (date.isAfter(today)) FutureDayMinutes else ((secondsByDate[date] ?: 0L) / 60L).toInt()
        DailyReadingMinutes(date = date, minutes = minutes)
    }
    val recentWeekMinutes = (0 until 7).sumOf { daysAgo -> ((secondsByDate[today.minusDays(daysAgo.toLong())] ?: 0L) / 60L).toInt() }
    val yearInBooks = yearInBooks(today, zone, yearlyGoalBooks)
    return StatisticsSummary(
        readingRecords = filter { it.hasStartedReading() }
            .sortedByDescending { it.finishedReadingAt ?: it.lastReadAt ?: it.startedReadingAt ?: it.updatedAt },
        totalBooks = size,
        readingBooks = count { it.shownReadingPercent > 0f && it.readingPercent < finishedThreshold },
        finishedBooks = count { it.shownReadingPercent >= finishedThreshold },
        averageProgressPercent = average.coerceIn(0, 100),
        sessionCount = countedSessions.size,
        totalReadingSeconds = countedSessions.sumOf { it.durationSeconds },
        longestSessionSeconds = countedSessions.maxOfOrNull { it.durationSeconds } ?: 0L,
        currentStreakDays = streak,
        todayReadingMinutes = ((secondsByDate[today] ?: 0L) / 60L).toInt(),
        todayListeningMinutes = (dailySessions.filter {
            Instant.ofEpochMilli(it.startedAt).atZone(zone).toLocalDate() == today
        }.sumOf { it.listenedSeconds.coerceIn(0L, it.durationSeconds) } / 60L).toInt(),
        recentWeekReadingMinutes = recentWeekMinutes,
        dailyGoalMinutes = dailyGoalMinutes,
        booksFinishedThisYear = yearInBooks.finishedCount,
        yearlyGoalBooks = yearlyGoalBooks,
        yearInBooks = yearInBooks,
        yearReview = yearReview(this, sessions, emptyList(), emptyList(), today, zone),
        dailyReadingMinutes = dailyReadingMinutes,
        readingPace = readingPaceEstimate(secondsByDate, today, finishedThreshold),
        genreStats = genreStats(),
        readingHabits = readingHabits(countedSessions, zone, today),
        uniqueAuthorCount = mapNotNull { it.author?.trim()?.lowercase()?.ifBlank { null } }.distinct().size,
        topAuthor = topAuthor(),
        topSeries = topSeries(finishedThreshold),
    )
}

/** Most reading time first; empty unless sessions name at least two devices (GitHub sync across devices). */
internal fun deviceStats(sessions: List<ReadingSession>): List<DeviceStat> = sessions
    .filter { it.deviceName != null }
    .groupBy { it.deviceName!! }
    .map { (name, own) -> DeviceStat(name, own.sumOf { it.durationSeconds }, own.size, own.maxOf { it.endedAt }) }
    .takeIf { it.size >= 2 }
    ?.sortedByDescending { it.totalSeconds }
    .orEmpty()

/**
 * "At this pace, you'll finish X in about N days": extrapolates the book's own historical
 * seconds-read-per-percent-progress rate to the remaining percentage, then divides by how many
 * seconds/day the last week actually averaged. Deliberately book-specific (not a generic reading
 * speed) since it's already exactly what the book's own totalReadingSeconds/readingPercent encode -
 * no word count or reading-speed assumption needed.
 */
private fun List<Book>.readingPaceEstimate(
    secondsByDate: Map<LocalDate, Long>,
    today: LocalDate,
    finishedThreshold: Float,
): ReadingPaceEstimate? {
    val currentBook = filter { it.shownReadingPercent > 0.01f && it.readingPercent < finishedThreshold && it.totalReadingSeconds > 0L }
        .maxByOrNull { it.lastReadAt ?: 0L }
        ?: return null
    val recentSecondsPerDay = (0 until PaceWindowDays)
        .sumOf { daysAgo -> secondsByDate[today.minusDays(daysAgo.toLong())] ?: 0L }
        .toDouble() / PaceWindowDays
    if (recentSecondsPerDay <= 0.0) return null
    val secondsPerPercent = currentBook.totalReadingSeconds / currentBook.readingPercent
    val remainingSeconds = secondsPerPercent * (1f - currentBook.readingPercent)
    val estimatedDays = ceil(remainingSeconds / recentSecondsPerDay).toInt().coerceAtLeast(1)
    if (estimatedDays > MaxEstimatedDays) return null
    return ReadingPaceEstimate(bookTitle = currentBook.title, estimatedDaysRemaining = estimatedDays)
}

/** Tags are the only per-book categorical field this app has (no parsed EPUB genre metadata) -
 *  treat them as genres. A book can carry several, so it contributes to each of its tags' totals. */
private fun List<Book>.genreStats(): List<GenreStat> {
    val totals = LinkedHashMap<String, GenreStat>()
    for (book in this) {
        for (tag in book.tagsCsv.splitTags()) {
            val key = tag.lowercase()
            val existing = totals[key]
            totals[key] = GenreStat(
                name = existing?.name ?: tag,
                bookCount = (existing?.bookCount ?: 0) + 1,
                totalSeconds = (existing?.totalSeconds ?: 0L) + book.totalReadingSeconds,
            )
        }
    }
    return totals.values.sortedByDescending { it.totalSeconds }.take(MaxGenreStats)
}

private fun String?.splitTags(): List<String> =
    this?.split(",")?.map { it.trim() }?.filter { it.isNotEmpty() } ?: emptyList()

private fun List<Book>.readingHabits(countedSessions: List<ReadingSession>, zone: ZoneId, today: LocalDate): ReadingHabits? {
    val finishDurationsDays = mapNotNull { book ->
        val started = book.startedReadingAt
        val finished = book.finishedReadingAt
        if (started == null || finished == null || finished <= started) return@mapNotNull null
        TimeUnit.MILLISECONDS.toDays(finished - started).toInt()
    }
    val averageDaysToFinish = if (finishDurationsDays.isEmpty()) null else finishDurationsDays.average().roundToInt().coerceAtLeast(1)
    val lastYear = today.year - 1
    val finishedLastYear = count { book ->
        book.finishedReadingAt?.let { Instant.ofEpochMilli(it).atZone(zone).year == lastYear } == true
    }
    if (countedSessions.isEmpty() && averageDaysToFinish == null && finishedLastYear == 0) return null
    val secondsByDayOfWeek = countedSessions
        .groupingBy { Instant.ofEpochMilli(it.startedAt).atZone(zone).dayOfWeek }
        .fold(0L) { total, session -> total + session.durationSeconds }
    val busiestDay = secondsByDayOfWeek.maxByOrNull { it.value }?.key
    val averageSessionMinutes = if (countedSessions.isEmpty()) {
        0
    } else {
        (countedSessions.sumOf { it.durationSeconds } / countedSessions.size / 60L).toInt()
    }
    return ReadingHabits(
        busiestDayOfWeek = busiestDay,
        averageSessionMinutes = averageSessionMinutes,
        averageDaysToFinish = averageDaysToFinish,
        booksFinishedLastYear = finishedLastYear,
    )
}

private fun List<Book>.topAuthor(): AuthorStat? {
    val totals = LinkedHashMap<String, AuthorStat>()
    for (book in this) {
        val author = book.author?.trim()?.ifBlank { null } ?: continue
        val key = author.lowercase()
        val existing = totals[key]
        totals[key] = AuthorStat(
            author = existing?.author ?: author,
            bookCount = (existing?.bookCount ?: 0) + 1,
            totalSeconds = (existing?.totalSeconds ?: 0L) + book.totalReadingSeconds,
        )
    }
    return totals.values.maxByOrNull { it.totalSeconds }?.takeIf { it.totalSeconds > 0L }
}

private fun List<Book>.topSeries(finishedThreshold: Float): SeriesProgress? {
    val bySeriesName = filter { !it.series.isNullOrBlank() }.groupBy { it.series!!.trim() }
    return bySeriesName.entries
        .map { (name, books) -> SeriesProgress(name, books.count { it.readingPercent >= finishedThreshold }, books.size) }
        .filter { it.totalCount > 1 }
        .maxByOrNull { it.totalCount }
}

private fun vocabularyGrowth(
    cards: List<VocabularyCard>,
    zone: ZoneId,
    today: LocalDate,
    firstDayOfWeek: DayOfWeek,
): VocabularyGrowth? {
    if (cards.isEmpty()) return null
    val masteredFraction = cards.count { it.known }.toFloat() / cards.size
    val currentWeekStart = today.startOfWeek(firstDayOfWeek)
    val weeklyNewCards = (VocabularyGrowthWeeks - 1 downTo 0).map { weeksAgo ->
        val weekStart = currentWeekStart.minusWeeks(weeksAgo.toLong())
        val weekEndExclusive = weekStart.plusWeeks(1)
        cards.count { card ->
            val date = Instant.ofEpochMilli(card.createdAt).atZone(zone).toLocalDate()
            !date.isBefore(weekStart) && date.isBefore(weekEndExclusive)
        }
    }
    return VocabularyGrowth(masteredFraction = masteredFraction, weeklyNewCards = weeklyNewCards)
}

/** The first day of the week containing this date, for weeks that begin on [firstDayOfWeek]. */
fun LocalDate.startOfWeek(firstDayOfWeek: DayOfWeek): LocalDate =
    minusDays(((dayOfWeek.value - firstDayOfWeek.value + 7) % 7).toLong())

private const val TopLookedUpWordsLimit = 8

// ponytail: English function words only; a per-language list if lookups in other languages show the same noise.
private val CommonWords = setOf(
    "a", "an", "the", "and", "or", "but", "if", "of", "to", "in", "on", "at", "by", "for", "with", "from", "as", "into",
    "is", "are", "was", "were", "be", "been", "am", "do", "does", "did", "have", "has", "had", "will", "would", "can",
    "could", "shall", "should", "may", "might", "must", "not", "no", "yes", "so", "than", "then", "too", "very",
    "i", "me", "my", "you", "your", "he", "him", "his", "she", "her", "it", "its", "we", "us", "our", "they", "them",
    "their", "this", "that", "these", "those", "there", "there's", "here", "what", "which", "who", "whom", "whose",
    "when", "where", "why", "how", "all", "any", "each", "every", "some", "one", "two", "it's", "i'm", "don't",
    "just", "only", "also", "now", "up", "out", "about", "like", "more", "most", "such", "own", "same", "other",
)

/** Sessions shorter than this are noise (an accidental open) and are dropped from the count/highest stat. */
internal const val MinCountedSessionSeconds = 60L

/** Widest the reading-activity contribution grid ever grows, in weeks (~1 year). */
const val ActivityGridWeeks = 53

/** Narrowest the grid ever shrinks to, even for a library with only a day or two of history. */
private const val MinActivityGridWeeks = 4

/** Trailing window used to estimate current reading pace. */
private const val PaceWindowDays = 7

/** Caps an absurd extrapolation (e.g. one lucky session skewing a near-zero recent pace) from
 *  showing something like "in 4000 days" instead of just not showing a pace at all. */
private const val MaxEstimatedDays = 365

private const val MaxGenreStats = 6

const val VocabularyGrowthWeeks = 8

/** Where the app keeps what, most specific first; [libraryRoot] holds the book files, covers and fonts. */
private fun Context.storageRules(libraryRoot: File): List<StorageRule> {
    val databases = getDatabasePath(StorageRuleProbeName).parentFile
    return listOfNotNull(
        StorageRule(File(libraryRoot, "books"), StorageCategory.BOOKS),
        StorageRule(File(libraryRoot, "covers"), StorageCategory.COVERS),
        StorageRule(File(libraryRoot, "fonts"), StorageCategory.FONTS),
        StorageRule(File(filesDir, "dictionaries"), StorageCategory.DICTIONARY),
        StorageRule(File(filesDir, "ocr-models"), StorageCategory.OCR_MODELS),
        StorageRule(File(filesDir, "ocr"), StorageCategory.RECOGNIZED_TEXT),
        // Notes, quotes, reading history and sync state are rows in the database; settings sit beside it.
        databases?.let { StorageRule(it, StorageCategory.LIBRARY_DATA) },
        StorageRule(File(filesDir, "datastore"), StorageCategory.LIBRARY_DATA),
        StorageRule(File(dataDir, "shared_prefs"), StorageCategory.LIBRARY_DATA),
        // The reader engine's web cache and data, and temporary share files: all safe to lose.
        StorageRule(cacheDir, StorageCategory.CACHE),
        externalCacheDir?.let { StorageRule(it, StorageCategory.CACHE) },
        StorageRule(File(dataDir, "app_webview"), StorageCategory.CACHE),
        StorageRule(File(noBackupFilesDir, ".webview"), StorageCategory.CACHE),
    )
}

private const val StorageRuleProbeName = "vayana.db"
