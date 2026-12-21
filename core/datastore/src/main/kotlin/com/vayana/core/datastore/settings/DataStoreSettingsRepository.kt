package com.vayana.core.datastore.settings

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.MutablePreferences
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.floatPreferencesKey
import androidx.datastore.preferences.core.intPreferencesKey
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import com.vayana.core.designsystem.theme.DarkVariant
import com.vayana.core.designsystem.theme.DisplayProfile
import com.vayana.core.designsystem.theme.MotionSetting
import com.vayana.core.designsystem.theme.ThemeMode
import dagger.Binds
import dagger.Module
import dagger.hilt.InstallIn
import dagger.hilt.android.qualifiers.ApplicationContext
import dagger.hilt.components.SingletonComponent
import javax.inject.Inject
import javax.inject.Singleton
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import org.json.JSONArray
import org.json.JSONObject

private val Context.vayanaSettingsDataStore by preferencesDataStore(name = "vayana_settings")
private val ReaderImportedFontsKey = stringPreferencesKey("reader.imported_fonts")
private val ReaderCustomFontIdKey = stringPreferencesKey("reader.custom_font_id")
private val LaunchReadingProgressCheckMarkerKey = stringPreferencesKey("sync.launch_reading_progress_check_marker")
private val OnboardingCompletedKey = booleanPreferencesKey("onboarding.completed")
private val RecentSearchesKey = stringPreferencesKey("search.recent")
private val RecentGutenbergSearchesKey = stringPreferencesKey("gutenberg.recent_searches")
private val RecentGutenbergBooksKey = stringPreferencesKey("gutenberg.recent_books")
private val PreferredGutenbergEditionKey = stringPreferencesKey("gutenberg.preferred_edition")

@Singleton
class DataStoreSettingsRepository internal constructor(
    private val dataStore: DataStore<Preferences>,
) : SettingsRepository {
    @Inject
    constructor(@ApplicationContext context: Context) : this(context.vayanaSettingsDataStore)

    /**
     * Deduplicated, so writes to keys outside the snapshot (launch marker, recent searches) don't wake its ~20
     * collectors. Deliberately not shared: a replayed cache could hand a stale snapshot to a `first()` that runs
     * straight after an [update].
     */
    override val snapshot: Flow<SettingsSnapshot> = dataStore.data
        .map { preferences -> preferences.toSnapshot() }
        .distinctUntilChanged()

    override val launchReadingProgressCheckMarker: Flow<LaunchReadingProgressCheckMarker?> =
        dataStore.data.map { preferences -> preferences.readLaunchReadingProgressCheckMarker() }

    override fun <T : Any> observe(setting: Setting<T>): Flow<T> =
        dataStore.data.map { preferences -> preferences.read(setting) }.distinctUntilChanged()

    override suspend fun <T : Any> update(setting: Setting<T>, value: T) {
        dataStore.edit { preferences -> preferences.write(setting, value) }
    }

    override suspend fun updateAtomic(setting: StringSetting, transform: (String) -> String) {
        dataStore.edit { preferences ->
            val value = transform(preferences.read(setting))
            require(value.length <= setting.maxLength) { "Saved reading tools are too large" }
            preferences.write(setting, value)
        }
    }

    override suspend fun updateReaderVerticalMargins(transform: (ReaderVerticalMargins) -> ReaderVerticalMargins) {
        // One edit: read and write together (no lost update), and one snapshot, so the page lays out once.
        dataStore.edit { preferences ->
            val margins = transform(
                ReaderVerticalMargins(
                    topDp = preferences.read(SettingsRegistry.ReaderTopMargin),
                    bottomDp = preferences.read(SettingsRegistry.ReaderBottomMargin),
                    linked = preferences.read(SettingsRegistry.ReaderLinkVerticalMargins),
                ),
            )
            preferences.write(SettingsRegistry.ReaderTopMargin, margins.topDp)
            preferences.write(SettingsRegistry.ReaderBottomMargin, margins.bottomDp)
            preferences.write(SettingsRegistry.ReaderLinkVerticalMargins, margins.linked)
        }
    }

    override suspend fun updateReaderImportedFonts(fonts: List<ImportedFont>) {
        dataStore.edit { preferences ->
            preferences[ReaderImportedFontsKey] = fonts.serializeImportedFonts()
            val selectedId = preferences[ReaderCustomFontIdKey]
            if (selectedId != null && fonts.none { it.id == selectedId }) {
                preferences.remove(ReaderCustomFontIdKey)
            }
        }
    }

    override suspend fun updateReaderCustomFontId(fontId: String?) {
        dataStore.edit { preferences ->
            if (fontId.isNullOrBlank()) {
                preferences.remove(ReaderCustomFontIdKey)
            } else {
                preferences[ReaderCustomFontIdKey] = fontId
            }
        }
    }

    override suspend fun updateLaunchReadingProgressCheckMarker(marker: LaunchReadingProgressCheckMarker) {
        dataStore.edit { preferences ->
            preferences[LaunchReadingProgressCheckMarkerKey] = marker.serialize()
        }
    }

    override suspend fun updateOnboardingCompleted(completed: Boolean) {
        dataStore.edit { preferences -> preferences[OnboardingCompletedKey] = completed }
    }

    override val recentSearches: Flow<List<String>> = dataStore.data.map { preferences -> preferences.readRecentSearches() }

    override suspend fun updateRecentSearches(transform: (List<String>) -> List<String>) {
        dataStore.edit { preferences ->
            val searches = transform(preferences.readRecentSearches())
            if (searches.isEmpty()) {
                preferences.remove(RecentSearchesKey)
            } else {
                preferences[RecentSearchesKey] = searches.joinToString("\n")
            }
        }
    }

    override val recentGutenbergSearches: Flow<List<String>> =
        dataStore.data.map { it.readRecentGutenbergSearches() }.distinctUntilChanged()

    override val recentGutenbergBooks: Flow<List<GutenbergRecentBook>> =
        dataStore.data.map { it.readRecentGutenbergBooks() }.distinctUntilChanged()

    override val preferredGutenbergEdition: Flow<String> =
        dataStore.data.map { it[PreferredGutenbergEditionKey] ?: DefaultGutenbergEdition }.distinctUntilChanged()

    override suspend fun recordGutenbergSearch(query: String) {
        val normalized = query.trim().take(MaxGutenbergHistoryTextChars)
        if (normalized.isEmpty()) return
        dataStore.edit { preferences ->
            preferences[RecentGutenbergSearchesKey] =
                (listOf(normalized) + preferences.readRecentGutenbergSearches().filterNot { it.equals(normalized, true) })
                    .take(MaxGutenbergHistoryEntries)
                    .joinToString("\n")
        }
    }

    override suspend fun recordGutenbergBook(book: GutenbergRecentBook) {
        if (book.id <= 0L || book.title.isBlank()) return
        dataStore.edit { preferences ->
            val books = (listOf(
                book.copy(
                    title = book.title.take(MaxGutenbergHistoryTextChars),
                    author = book.author?.take(MaxGutenbergHistoryTextChars),
                ),
            ) +
                preferences.readRecentGutenbergBooks().filterNot { it.id == book.id })
                .take(MaxGutenbergHistoryEntries)
            preferences[RecentGutenbergBooksKey] = books.serializeGutenbergBooks()
        }
    }

    override suspend fun updatePreferredGutenbergEdition(edition: String) {
        dataStore.edit { it[PreferredGutenbergEditionKey] = edition.take(MaxGutenbergEditionChars) }
    }

    override suspend fun clearGutenbergHistory() {
        dataStore.edit { preferences ->
            preferences.remove(RecentGutenbergSearchesKey)
            preferences.remove(RecentGutenbergBooksKey)
        }
    }

    override suspend fun reset(setting: Setting<out Any>) {
        dataStore.edit { preferences -> preferences.remove(setting.preferencesKey()) }
    }

    override suspend fun reset(settings: Collection<Setting<out Any>>) {
        dataStore.edit { preferences ->
            settings.forEach { preferences.remove(it.preferencesKey()) }
        }
    }

    override suspend fun resetAll() {
        dataStore.edit { preferences -> preferences.clear() }
    }

    override suspend fun exportToMap(includeNonExportable: Boolean): Map<String, String> {
        val preferences = dataStore.data.first()
        return SettingsRegistry.persisted
            .filter { setting -> setting != SettingsRegistry.BatteryWidgetSharing && (includeNonExportable || setting.isExportable) }
            .associate { setting -> setting.key to preferences.read(setting).serializeSettingValue() }
    }

    override suspend fun importFromMap(values: Map<String, String>) {
        dataStore.edit { preferences ->
            SettingsRegistry.persisted.filterNot { it == SettingsRegistry.BatteryWidgetSharing }.forEach { setting ->
                values[setting.key]?.let { encoded -> preferences.writeFromString(setting, encoded) }
            }
        }
    }
}

@Module
@InstallIn(SingletonComponent::class)
abstract class SettingsModule {
    @Binds
    abstract fun bindSettingsRepository(repository: DataStoreSettingsRepository): SettingsRepository
}

internal fun Preferences.toSnapshot(): SettingsSnapshot {
    val importedFonts = readImportedFonts()
    return SettingsSnapshot(
        onboardingCompleted = this[OnboardingCompletedKey] ?: false,
        checkUpdatesOnLaunch = read(SettingsRegistry.CheckUpdatesOnLaunch),
        themeMode = read(SettingsRegistry.ThemeMode),
        interfaceFont = read(SettingsRegistry.InterfaceFont),
        displayProfile = read(SettingsRegistry.DisplayProfile),
        einkPalette = read(SettingsRegistry.EinkPalette),
        darkVariant = read(SettingsRegistry.DarkVariant),
        motionSetting = read(SettingsRegistry.Motion),
        navigationMode = read(SettingsRegistry.NavigationMode),
        navigationLabels = read(SettingsRegistry.NavigationLabels),
        readerFontSizePercent = read(SettingsRegistry.ReaderFontSize),
        readerLineHeight = read(SettingsRegistry.ReaderLineHeight),
        readerFontFamily = read(SettingsRegistry.ReaderFontFamily),
        readerImportedFonts = importedFonts,
        readerCustomFontId = this[ReaderCustomFontIdKey]?.takeIf { selectedId ->
            importedFonts.any { it.id == selectedId }
        },
        readerTheme = read(SettingsRegistry.ReaderTheme),
        readerSideMarginPercent = read(SettingsRegistry.ReaderSideMargin),
        readerTopMarginDp = read(SettingsRegistry.ReaderTopMargin),
        readerBottomMarginDp = read(SettingsRegistry.ReaderBottomMargin),
        readerLinkVerticalMargins = read(SettingsRegistry.ReaderLinkVerticalMargins),
        readerHeaderGapDp = read(SettingsRegistry.ReaderHeaderGap),
        readerFooterGapDp = read(SettingsRegistry.ReaderFooterGap),
        readerUsePublisherStyles = read(SettingsRegistry.ReaderPublisherStyles),
        readerTapZoneMode = read(SettingsRegistry.ReaderTapZoneMode),
        readerControlsTapMode = read(SettingsRegistry.ReaderControlsTapMode),
        readerVolumeKeys = read(SettingsRegistry.ReaderVolumeKeys),
        readerKeepAwake = read(SettingsRegistry.ReaderKeepAwake),
        readerPersonalPace = read(SettingsRegistry.ReaderPersonalPace),
        readerPaceActualSeconds = read(SettingsRegistry.ReaderPaceActualSeconds),
        readerPaceEstimatedSeconds = read(SettingsRegistry.ReaderPaceEstimatedSeconds),
        readerShowHeaders = read(SettingsRegistry.ReaderShowHeaders),
        readerShowFooter = read(SettingsRegistry.ReaderShowFooter),
        readerAutoHideIndicators = read(SettingsRegistry.ReaderAutoHideIndicators),
        todayCardEnabled = read(SettingsRegistry.TodayCardEnabled),
        readNextEnabled = read(SettingsRegistry.ReadNextEnabled),
        readNextRecommendationCount = read(SettingsRegistry.ReadNextRecommendationCount),
        todayCardShowWeek = read(SettingsRegistry.TodayCardShowWeek),
        todayCardSplitKelviTime = read(SettingsRegistry.TodayCardSplitKelviTime),
        todayCardVerticalGapDp = read(SettingsRegistry.TodayCardVerticalGap),
        includeKelviInDailyTime = read(SettingsRegistry.IncludeKelviInDailyTime),
        readerAutoMarkSelection = read(SettingsRegistry.ReaderAutoMarkSelection),
        readerBionicReading = read(SettingsRegistry.ReaderBionicReading),
        readerBolderText = read(SettingsRegistry.ReaderBolderText),
        readerPdfCropMargins = read(SettingsRegistry.ReaderPdfCropMargins),
        readerPdfFitWidth = read(SettingsRegistry.ReaderPdfFitWidth),
        readerTextAlign = read(SettingsRegistry.ReaderTextAlign),
        readerHyphenation = read(SettingsRegistry.ReaderHyphenation),
        readerFullScreen = read(SettingsRegistry.ReaderFullScreen),
        readerPageTurnAnimation = read(SettingsRegistry.ReaderPageTurnAnimation),
        einkRefreshEveryPages = read(SettingsRegistry.EinkRefreshEveryPages),
        einkAudioFeaturesEnabled = read(SettingsRegistry.EinkAudioFeatures),
        dailyReadingGoalMinutes = read(SettingsRegistry.DailyReadingGoalMinutes),
        readingReminderEnabled = read(SettingsRegistry.ReadingReminderEnabled),
        readingReminderHour = read(SettingsRegistry.ReadingReminderHour),
        borrowRemindersEnabled = read(SettingsRegistry.BorrowReminders),
        widgetCornerRadius = read(SettingsRegistry.WidgetCornerRadius),
        widgetProgressStyle = read(SettingsRegistry.WidgetProgressBar),
        widgetBorder = read(SettingsRegistry.WidgetBorder),
        statisticsLineChart = read(SettingsRegistry.StatisticsLineChart),
        widgetChartStyle = read(SettingsRegistry.WidgetChart),
        widgetChartAxisLabels = read(SettingsRegistry.WidgetChartAxisLabels),
        widgetChartGridOpacity = read(SettingsRegistry.WidgetChartGridOpacity),
        widgetChartDays = read(SettingsRegistry.WidgetChartDays),
        widgetChartHeader = read(SettingsRegistry.WidgetChartHeader),
        widgetChartFill = read(SettingsRegistry.WidgetChartFill),
        batteryWidgetSharingEnabled = read(SettingsRegistry.BatteryWidgetSharing),
        yearlyBooksGoal = read(SettingsRegistry.YearlyBooksGoal),
        defaultCoverSource = read(SettingsRegistry.DefaultCoverSource),
        homeLibrarySyncEnabled = read(SettingsRegistry.HomeLibrarySync),
        finishedPercent = read(SettingsRegistry.FinishedPercent),
        landscapeTwoColumnLayout = read(SettingsRegistry.LandscapeTwoColumnLayout),
        kindleDeviceName = read(SettingsRegistry.KindleDeviceName),
        githubSyncEnabled = read(SettingsRegistry.GithubSyncEnabled),
        backgroundFullSync = read(SettingsRegistry.BackgroundFullSync),
        githubOwner = read(SettingsRegistry.GithubOwner),
        githubRepository = read(SettingsRegistry.GithubRepository),
        githubBranch = read(SettingsRegistry.GithubBranch),
        githubToken = read(SettingsRegistry.GithubToken),
        githubSyncPassphrase = read(SettingsRegistry.GithubSyncPassphrase),
        readingAutoSyncEveryPages = read(SettingsRegistry.ReadingAutoSyncEveryPages),
        dynamicColor = read(SettingsRegistry.DynamicColor),
        dateFormatStyle = read(SettingsRegistry.DateFormat),
        startScreen = read(SettingsRegistry.StartScreen),
        recentlyDeletedRetention = read(SettingsRegistry.RecentlyDeletedRetention),
        weekStart = read(SettingsRegistry.WeekStart),
        readAloudRate = read(SettingsRegistry.ReadAloudRate),
        readAloudPitch = read(SettingsRegistry.ReadAloudPitch),
        readAloudVoiceName = read(SettingsRegistry.ReadAloudVoiceName),
        readAloudEngine = read(SettingsRegistry.ReadAloudEngine),
        readerBrightnessPercent = read(SettingsRegistry.ReaderBrightness),
        readerWarmLightPercent = read(SettingsRegistry.ReaderWarmLight),
        readerEdgeSwipeLight = read(SettingsRegistry.ReaderEdgeSwipeLight),
    )
}

@Suppress("UNCHECKED_CAST")
private fun <T : Any> Preferences.read(setting: Setting<T>): T = when (setting) {
    is BooleanSetting -> this[booleanPreferencesKey(setting.key)] ?: setting.defaultValue
    is IntSetting -> setting.sanitizeStoredValue(this[intPreferencesKey(setting.key)] ?: setting.defaultValue)
    is FloatSetting -> setting.sanitizeStoredValue(this[floatPreferencesKey(setting.key)] ?: setting.defaultValue)
    is StringSetting -> this[stringPreferencesKey(setting.key)] ?: setting.defaultValue
    is ChoiceSetting<*> -> {
        val encoded = this[stringPreferencesKey(setting.key)]
        setting.options.firstOrNull { (it.value as Enum<*>).name == encoded }?.value ?: setting.defaultValue
    }
} as T

@Suppress("UNCHECKED_CAST")
private fun <T : Any> MutablePreferencesWriter.write(setting: Setting<T>, value: T) {
    when (setting) {
        is BooleanSetting -> preferences[booleanPreferencesKey(setting.key)] = value as Boolean
        is IntSetting -> preferences[intPreferencesKey(setting.key)] = setting.sanitizeStoredValue(value as Int)
        is FloatSetting -> preferences[floatPreferencesKey(setting.key)] = setting.sanitizeStoredValue(value as Float)
        is StringSetting -> preferences[stringPreferencesKey(setting.key)] = (value as String).take(setting.maxLength)
        is ChoiceSetting<*> -> preferences[stringPreferencesKey(setting.key)] = (value as Enum<*>).name
    }
}

private fun MutablePreferences.writeFromString(setting: Setting<out Any>, encoded: String) {
    when (setting) {
        is BooleanSetting -> this[booleanPreferencesKey(setting.key)] = encoded.toBooleanStrictOrNull() ?: setting.defaultValue
        is IntSetting -> this[intPreferencesKey(setting.key)] = setting.sanitizeStoredValue(encoded.toIntOrNull() ?: setting.defaultValue)
        is FloatSetting -> this[floatPreferencesKey(setting.key)] = setting.sanitizeStoredValue(encoded.toFloatOrNull() ?: setting.defaultValue)
        is StringSetting -> this[stringPreferencesKey(setting.key)] = encoded.take(setting.maxLength)
        is ChoiceSetting<*> -> {
            val value = setting.options.firstOrNull { (it.value as Enum<*>).name == encoded }?.value ?: setting.defaultValue
            this[stringPreferencesKey(setting.key)] = (value as Enum<*>).name
        }
    }
}

private fun Setting<out Any>.preferencesKey(): Preferences.Key<*> = when (this) {
    is BooleanSetting -> booleanPreferencesKey(key)
    is IntSetting -> intPreferencesKey(key)
    is FloatSetting -> floatPreferencesKey(key)
    is StringSetting -> stringPreferencesKey(key)
    is ChoiceSetting<*> -> stringPreferencesKey(key)
}

private fun Any.serializeSettingValue(): String = if (this is Enum<*>) name else toString()

internal fun IntSetting.sanitizeStoredValue(value: Int): Int = value.coerceIn(range)

internal fun FloatSetting.sanitizeStoredValue(value: Float): Float =
    value.takeIf { it.isFinite() }
        ?.coerceIn(range.start, range.endInclusive)
        ?: defaultValue.coerceIn(range.start, range.endInclusive)

private val Setting<out Any>.isExportable: Boolean
    get() = this !is StringSetting || exportable

private class MutablePreferencesWriter(val preferences: MutablePreferences)

private fun <T : Any> MutablePreferences.write(setting: Setting<T>, value: T) =
    MutablePreferencesWriter(this).write(setting, value)

private fun Preferences.readImportedFonts(): List<ImportedFont> {
    val encoded = this[ReaderImportedFontsKey].orEmpty()
    if (encoded.isBlank()) return emptyList()
    return runCatching {
        val array = JSONArray(encoded)
        buildList {
            for (index in 0 until array.length()) {
                val item = array.optJSONObject(index) ?: continue
                val id = item.optString("id").takeIf { it.isNotBlank() } ?: continue
                val displayName = item.optString("displayName").takeIf { it.isNotBlank() } ?: continue
                val fileName = item.optString("fileName").takeIf { it.isNotBlank() } ?: continue
                add(ImportedFont(id = id, displayName = displayName, fileName = fileName))
            }
        }
    }.getOrDefault(emptyList())
}

private fun List<ImportedFont>.serializeImportedFonts(): String {
    val array = JSONArray()
    forEach { font ->
        array.put(
            JSONObject()
                .put("id", font.id)
                .put("displayName", font.displayName)
                .put("fileName", font.fileName),
        )
    }
    return array.toString()
}

private fun Preferences.readLaunchReadingProgressCheckMarker(): LaunchReadingProgressCheckMarker? {
    val encoded = this[LaunchReadingProgressCheckMarkerKey].orEmpty()
    if (encoded.isBlank()) return null
    return runCatching {
        val json = JSONObject(encoded)
        val bookId = json.optLong("bookId", 0L).takeIf { it > 0L } ?: return@runCatching null
        val syncTarget = json.optString("syncTarget").takeIf { it.isNotBlank() } ?: return@runCatching null
        val remoteSnapshotSha = json.optString("remoteSnapshotSha").takeIf { it.isNotBlank() } ?: return@runCatching null
        val checkedAt = json.optLong("checkedAt", 0L).takeIf { it > 0L } ?: return@runCatching null
        LaunchReadingProgressCheckMarker(
            bookId = bookId,
            syncTarget = syncTarget,
            remoteSnapshotSha = remoteSnapshotSha,
            checkedAt = checkedAt,
            outcome = json.optString("outcome"),
        )
    }.getOrNull()
}

private fun LaunchReadingProgressCheckMarker.serialize(): String =
    JSONObject()
        .put("bookId", bookId)
        .put("syncTarget", syncTarget)
        .put("remoteSnapshotSha", remoteSnapshotSha)
        .put("checkedAt", checkedAt)
        .put("outcome", outcome)
        .toString()

private fun Preferences.readRecentSearches(): List<String> =
    this[RecentSearchesKey]?.split('\n')?.filter { it.isNotBlank() }.orEmpty()

private fun Preferences.readRecentGutenbergSearches(): List<String> =
    this[RecentGutenbergSearchesKey]?.split('\n')?.filter { it.isNotBlank() }?.take(MaxGutenbergHistoryEntries).orEmpty()

private fun Preferences.readRecentGutenbergBooks(): List<GutenbergRecentBook> {
    val encoded = this[RecentGutenbergBooksKey].orEmpty()
    if (encoded.isBlank()) return emptyList()
    return runCatching {
        val array = JSONArray(encoded)
        buildList {
            for (index in 0 until minOf(array.length(), MaxGutenbergHistoryEntries)) {
                val item = array.optJSONObject(index) ?: continue
                val id = item.optLong("id").takeIf { it > 0L } ?: continue
                val title = item.optString("title").takeIf { it.isNotBlank() } ?: continue
                add(GutenbergRecentBook(id, title, item.optString("author").takeIf { it.isNotBlank() }))
            }
        }
    }.getOrDefault(emptyList())
}

private fun List<GutenbergRecentBook>.serializeGutenbergBooks(): String {
    val array = JSONArray()
    forEach { book ->
        array.put(JSONObject().put("id", book.id).put("title", book.title).put("author", book.author))
    }
    return array.toString()
}

private const val MaxGutenbergHistoryEntries = 8
private const val MaxGutenbergHistoryTextChars = 240
private const val MaxGutenbergEditionChars = 40
private const val DefaultGutenbergEdition = "WITHOUT_IMAGES"
