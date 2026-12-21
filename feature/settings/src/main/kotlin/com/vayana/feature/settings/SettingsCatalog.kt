package com.vayana.feature.settings

import androidx.annotation.StringRes
import com.vayana.core.datastore.settings.Setting
import com.vayana.core.datastore.settings.SettingsRegistry
import com.vayana.core.datastore.settings.SettingsSnapshot
import com.vayana.core.designsystem.theme.DisplayProfile
import com.vayana.core.designsystem.theme.ThemeMode
import com.vayana.core.resources.R

/** Presentation only: persisted groups and keys remain unchanged for backup and sync compatibility. */
internal enum class SettingsPage(@param:StringRes val title: Int, @param:StringRes val summary: Int) {
    TEXT(R.string.settings_page_text, R.string.settings_group_reader_text_subtitle),
    PAGE(R.string.settings_page_page, R.string.settings_group_reader_page_subtitle),
    CONTROLS(R.string.settings_page_controls, R.string.settings_group_reader_controls_subtitle),
    TOOLS(R.string.settings_page_tools, R.string.settings_page_tools_summary),
    LIBRARY(R.string.settings_page_library, R.string.settings_group_library_subtitle),
    GOALS(R.string.settings_page_goals, R.string.settings_page_goals_summary),
    APPEARANCE(R.string.settings_group_appearance, R.string.settings_page_appearance_summary),
    LANGUAGE(R.string.settings_page_language, R.string.settings_page_language_summary),
    PROFILE(R.string.settings_page_profile, R.string.settings_group_profile_subtitle),
    SYNC(R.string.settings_group_sync, R.string.settings_group_sync_subtitle),
    BACKUP(R.string.settings_group_backup, R.string.settings_group_backup_subtitle),
    STORAGE(R.string.settings_page_storage, R.string.settings_page_storage_summary),
    PRIVACY(R.string.privacy_title, R.string.privacy_open_subtitle),
    HELP(R.string.settings_page_help, R.string.settings_open_help_subtitle),
    DIAGNOSTICS(R.string.settings_open_diagnostics_title, R.string.settings_open_diagnostics_subtitle),
    ABOUT(R.string.settings_page_about, R.string.settings_page_about_summary),
}

internal data class SettingsHomeSection(@param:StringRes val title: Int, val pages: List<SettingsPage>)

internal val settingsHomeSections = listOf(
    SettingsHomeSection(R.string.settings_section_reading, listOf(SettingsPage.TEXT, SettingsPage.PAGE, SettingsPage.CONTROLS, SettingsPage.TOOLS)),
    SettingsHomeSection(R.string.settings_section_library, listOf(SettingsPage.LIBRARY, SettingsPage.GOALS)),
    SettingsHomeSection(R.string.settings_section_personalization, listOf(SettingsPage.APPEARANCE, SettingsPage.LANGUAGE, SettingsPage.PROFILE)),
    SettingsHomeSection(R.string.settings_section_data, listOf(SettingsPage.SYNC, SettingsPage.BACKUP, SettingsPage.STORAGE, SettingsPage.PRIVACY)),
    SettingsHomeSection(R.string.settings_section_help, listOf(SettingsPage.HELP, SettingsPage.DIAGNOSTICS, SettingsPage.ABOUT)),
)

internal enum class SettingsCustomContent {
    FONTS, DICTIONARIES, LANGUAGE, PROFILE, IMPORT, HOME_LIBRARY,
    KELVI, SYNC_HEALTH, SYNC_TEST, SYNC_TRANSFER, SYNC_HISTORY, BACKUP,
}

internal data class SettingsSection(
    @param:StringRes val title: Int,
    val settings: List<Setting<out Any>> = emptyList(),
    val custom: SettingsCustomContent? = null,
)

/** Explicit order is shared by rendering, search destinations and page resets. */
private fun SettingsPage.buildSections(): List<SettingsSection> = when (this) {
    SettingsPage.TEXT -> listOf(
        SettingsSection(R.string.settings_section_font, listOf(SettingsRegistry.ReaderFontFamily, SettingsRegistry.ReaderFontSize)),
        SettingsSection(R.string.settings_section_paragraph, listOf(SettingsRegistry.ReaderLineHeight, SettingsRegistry.ReaderTextAlign)),
        SettingsSection(R.string.settings_section_readability, listOf(SettingsRegistry.ReaderBolderText, SettingsRegistry.ReaderBionicReading, SettingsRegistry.ReaderHyphenation)),
        SettingsSection(R.string.settings_section_book_styles, listOf(SettingsRegistry.ReaderPublisherStyles)),
        SettingsSection(R.string.settings_reader_custom_fonts_title, custom = SettingsCustomContent.FONTS),
    )
    SettingsPage.PAGE -> listOf(
        SettingsSection(R.string.settings_section_reading_theme, listOf(SettingsRegistry.ReaderTheme)),
        SettingsSection(R.string.settings_section_light, listOf(SettingsRegistry.ReaderBrightness, SettingsRegistry.ReaderWarmLight)),
        SettingsSection(R.string.settings_section_layout, listOf(SettingsRegistry.ReaderSideMargin, SettingsRegistry.ReaderLinkVerticalMargins, SettingsRegistry.ReaderTopMargin, SettingsRegistry.ReaderBottomMargin, SettingsRegistry.ReaderFullScreen)),
        SettingsSection(R.string.settings_section_indicators, listOf(SettingsRegistry.ReaderShowHeaders, SettingsRegistry.ReaderHeaderGap, SettingsRegistry.ReaderShowFooter, SettingsRegistry.ReaderFooterGap, SettingsRegistry.ReaderAutoHideIndicators, SettingsRegistry.ReaderPersonalPace)),
    )
    SettingsPage.CONTROLS -> listOf(
        SettingsSection(R.string.settings_section_page_turns, listOf(SettingsRegistry.ReaderTapZoneMode, SettingsRegistry.ReaderControlsTapMode, SettingsRegistry.ReaderPageTurnAnimation)),
        SettingsSection(R.string.settings_section_gestures, listOf(SettingsRegistry.ReaderVolumeKeys, SettingsRegistry.ReaderEdgeSwipeLight)),
        SettingsSection(R.string.settings_section_selection, listOf(SettingsRegistry.ReaderAutoMarkSelection)),
        SettingsSection(R.string.settings_section_screen, listOf(SettingsRegistry.ReaderKeepAwake)),
    )
    SettingsPage.TOOLS -> listOf(
        SettingsSection(R.string.settings_section_dictionaries, custom = SettingsCustomContent.DICTIONARIES),
        SettingsSection(R.string.settings_read_aloud_section_title, listOf(SettingsRegistry.ReadAloudRate, SettingsRegistry.ReadAloudPitch)),
    )
    SettingsPage.LIBRARY -> listOf(
        SettingsSection(R.string.settings_section_start, listOf(SettingsRegistry.StartScreen)),
        SettingsSection(R.string.settings_section_home, listOf(SettingsRegistry.LandscapeTwoColumnLayout, SettingsRegistry.TodayCardEnabled, SettingsRegistry.ReadNextEnabled, SettingsRegistry.ReadNextRecommendationCount, SettingsRegistry.BatteryWidgetSharing)),
        SettingsSection(R.string.settings_section_covers, listOf(SettingsRegistry.DefaultCoverSource)),
        SettingsSection(R.string.settings_section_books, custom = SettingsCustomContent.IMPORT),
        SettingsSection(R.string.settings_section_home_library, listOf(SettingsRegistry.HomeLibrarySync), SettingsCustomContent.HOME_LIBRARY),
        SettingsSection(R.string.settings_section_completion, listOf(SettingsRegistry.FinishedPercent)),
        SettingsSection(R.string.settings_section_retention, listOf(SettingsRegistry.RecentlyDeletedRetention)),
    )
    SettingsPage.GOALS -> listOf(
        SettingsSection(R.string.settings_section_targets, listOf(SettingsRegistry.DailyReadingGoalMinutes, SettingsRegistry.YearlyBooksGoal)),
        SettingsSection(R.string.settings_section_reminders, listOf(SettingsRegistry.ReadingReminderEnabled, SettingsRegistry.ReadingReminderHour, SettingsRegistry.BorrowReminders)),
    )
    SettingsPage.APPEARANCE -> listOf(
        SettingsSection(R.string.settings_section_theme, listOf(SettingsRegistry.ThemeMode, SettingsRegistry.DarkVariant, SettingsRegistry.DynamicColor)),
        SettingsSection(R.string.settings_section_font, listOf(SettingsRegistry.InterfaceFont)),
        SettingsSection(R.string.settings_section_navigation, listOf(SettingsRegistry.NavigationMode, SettingsRegistry.NavigationLabels)),
        SettingsSection(R.string.settings_section_motion, listOf(SettingsRegistry.Motion)),
        SettingsSection(R.string.settings_section_display, listOf(SettingsRegistry.DisplayProfile)),
        SettingsSection(R.string.settings_section_eink, listOf(SettingsRegistry.EinkPalette, SettingsRegistry.EinkRefreshEveryPages, SettingsRegistry.EinkAudioFeatures)),
    )
    SettingsPage.LANGUAGE -> listOf(
        SettingsSection(R.string.settings_app_language_title, custom = SettingsCustomContent.LANGUAGE),
        SettingsSection(R.string.settings_section_region, listOf(SettingsRegistry.DateFormat, SettingsRegistry.WeekStart)),
    )
    SettingsPage.PROFILE -> listOf(SettingsSection(R.string.settings_page_profile, custom = SettingsCustomContent.PROFILE))
    SettingsPage.SYNC -> listOf(
        SettingsSection(R.string.kelvi_sync_title, custom = SettingsCustomContent.KELVI),
        SettingsSection(R.string.settings_section_connection, custom = SettingsCustomContent.SYNC_HEALTH),
        SettingsSection(R.string.settings_section_setup, listOf(SettingsRegistry.GithubSyncEnabled, SettingsRegistry.KindleDeviceName, SettingsRegistry.GithubOwner, SettingsRegistry.GithubRepository, SettingsRegistry.GithubBranch)),
        SettingsSection(R.string.settings_section_sync_behavior, listOf(SettingsRegistry.ReadingAutoSyncEveryPages, SettingsRegistry.BackgroundFullSync)),
        SettingsSection(R.string.settings_section_security, listOf(SettingsRegistry.GithubToken, SettingsRegistry.GithubSyncPassphrase)),
        SettingsSection(R.string.settings_section_connection_test, custom = SettingsCustomContent.SYNC_TEST),
        SettingsSection(R.string.settings_section_transfer, custom = SettingsCustomContent.SYNC_TRANSFER),
        SettingsSection(R.string.settings_section_history, custom = SettingsCustomContent.SYNC_HISTORY),
    )
    SettingsPage.BACKUP -> listOf(SettingsSection(R.string.settings_group_backup, custom = SettingsCustomContent.BACKUP))
    SettingsPage.ABOUT -> listOf(SettingsSection(R.string.settings_updates_section, listOf(SettingsRegistry.CheckUpdatesOnLaunch)))
    else -> emptyList()
}

// These descriptors do not depend on live preferences. Build them once rather than once per row/search.
private val sectionsByPage by lazy { SettingsPage.entries.associateWith { it.buildSections() } }
private val settingsByPage by lazy { sectionsByPage.mapValues { (_, sections) -> sections.flatMap { it.settings } } }
private val pageBySettingKey by lazy { settingsByPage.flatMap { (page, settings) -> settings.map { it.key to page } }.toMap() }
private val homeSectionByPage by lazy { settingsHomeSections.flatMap { section -> section.pages.map { it to section } }.toMap() }

internal fun SettingsPage.sections(): List<SettingsSection> = sectionsByPage.getValue(this)
internal fun SettingsPage.registeredSettings(): List<Setting<out Any>> = settingsByPage.getValue(this)
internal fun SettingsPage.homeSection(): SettingsHomeSection = homeSectionByPage.getValue(this)
internal fun Setting<out Any>.settingsPage(): SettingsPage = pageBySettingKey.getValue(key)

private val queryWhitespace = Regex("\\s+")
internal fun settingsSearchMatches(text: String, query: String): Boolean =
    query.trim().split(queryWhitespace).all { text.contains(it, ignoreCase = true) }

/** Outgoing animated content must not consume the incoming page's pending search anchor. */
internal fun settingsAnchorFor(renderedPage: SettingsPage, selectedPage: SettingsPage?, anchor: String?): String? =
    anchor.takeIf { renderedPage == selectedPage }

internal fun Setting<out Any>.isVisibleFor(settings: SettingsSnapshot): Boolean = when (this) {
    SettingsRegistry.DarkVariant -> settings.displayProfile == DisplayProfile.STANDARD &&
        (settings.themeMode == ThemeMode.SYSTEM || settings.themeMode == ThemeMode.DARK)
    SettingsRegistry.EinkAudioFeatures, SettingsRegistry.EinkPalette, SettingsRegistry.EinkRefreshEveryPages -> settings.displayProfile == DisplayProfile.E_INK
    SettingsRegistry.ReadNextRecommendationCount -> settings.readNextEnabled
    SettingsRegistry.ReadingReminderHour -> settings.readingReminderEnabled
    SettingsRegistry.ReaderHeaderGap -> settings.readerShowHeaders
    SettingsRegistry.ReaderFooterGap -> settings.readerShowFooter
    SettingsRegistry.ReadAloudRate, SettingsRegistry.ReadAloudPitch -> settings.readerAudioFeaturesEnabled
    else -> true
}
