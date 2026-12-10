package com.vayana.feature.settings

import com.vayana.core.datastore.settings.SettingsRegistry
import com.vayana.core.datastore.settings.SettingsSnapshot
import com.vayana.core.designsystem.theme.DisplayProfile
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class SettingsCatalogTest {
    @Test
    fun amoledHasItsOwnThemeChoiceAndKeepsTheSavedDarkVariant() {
        assertEquals(listOf(com.vayana.core.designsystem.theme.DarkVariant.STANDARD,
            com.vayana.core.designsystem.theme.DarkVariant.SOFTER), SettingsRegistry.DarkVariant.options.map { it.value })
        val settings = SettingsSnapshot(themeMode = com.vayana.core.designsystem.theme.ThemeMode.AMOLED,
            darkVariant = com.vayana.core.designsystem.theme.DarkVariant.SOFTER)
        assertEquals(com.vayana.core.designsystem.theme.ThemeMode.entries, SettingsRegistry.ThemeMode.options.map { it.value })
        assertFalse(SettingsRegistry.DarkVariant.isVisibleFor(settings))
        assertTrue(SettingsRegistry.DarkVariant.isVisibleFor(settings.copy(themeMode = com.vayana.core.designsystem.theme.ThemeMode.DARK)))
        assertFalse(SettingsRegistry.DarkVariant.isVisibleFor(settings.copy(themeMode = com.vayana.core.designsystem.theme.ThemeMode.LIGHT)))
        assertFalse(SettingsRegistry.DarkVariant.isVisibleFor(settings.copy(themeMode = com.vayana.core.designsystem.theme.ThemeMode.DARK,
            displayProfile = DisplayProfile.E_INK)))
        assertEquals(com.vayana.core.designsystem.theme.DarkVariant.SOFTER, settings.darkVariant)
    }

    @Test
    fun outgoingPageCannotConsumeAnIncomingSearchAnchor() {
        val anchor = SettingsRegistry.RecentlyDeletedRetention.key
        assertEquals(null, settingsAnchorFor(SettingsPage.TEXT, SettingsPage.LIBRARY, anchor))
        assertEquals(anchor, settingsAnchorFor(SettingsPage.LIBRARY, SettingsPage.LIBRARY, anchor))
        assertEquals(null, settingsAnchorFor(SettingsPage.LIBRARY, null, anchor))
    }

    @Test
    fun searchAcceptsWordsAcrossTheTitleAndLocationRegardlessOfSpacingOrCase() {
        val tokens = "Reading Text & fonts Custom font import"
        assertTrue(settingsSearchMatches(tokens, "  FONT   reading  "))
        assertTrue(settingsSearchMatches(tokens, "custom\timport"))
        assertFalse(settingsSearchMatches(tokens, "font storage"))
        assertTrue(settingsSearchMatches(tokens, "  "))
    }

    @Test
    fun everyExistingSettingHasExactlyOneDestination() {
        val displayed = SettingsPage.entries.flatMap { it.registeredSettings() }
        assertEquals(SettingsRegistry.all.map { it.key }.toSet(), displayed.map { it.key }.toSet())
        assertEquals(displayed.size, displayed.map { it.key }.distinct().size)
        SettingsRegistry.all.forEach { assertTrue(it in it.settingsPage().registeredSettings()) }
    }

    @Test
    fun homeContainsEveryDestinationExactlyOnceAndReadingComesFirst() {
        val pages = settingsHomeSections.flatMap { it.pages }
        assertEquals(SettingsPage.entries.toSet(), pages.toSet())
        assertEquals(pages.size, pages.distinct().size)
        assertEquals(listOf(SettingsPage.TEXT, SettingsPage.PAGE, SettingsPage.CONTROLS, SettingsPage.TOOLS), settingsHomeSections.first().pages)
    }

    @Test
    fun customSearchResultsPointToRealScrollAnchors() {
        settingsCustomSearchEntries.forEach { entry ->
            assertTrue(entry.page.sections().any { it.custom == entry.content }, "Missing anchor for ${entry.content}")
        }
        SettingsPage.entries.forEach { page ->
            val keys = page.sections().flatMap { section ->
                listOf("section-${section.title}") + section.settings.map { it.key } + listOfNotNull(section.custom?.name)
            }
            assertEquals(keys.size, keys.distinct().size, "Duplicate scroll key on $page")
        }
    }

    @Test
    fun pageResetUsesPresentationDestinationsRatherThanPersistedGroups() {
        assertEquals(listOf(SettingsRegistry.DateFormat, SettingsRegistry.WeekStart), SettingsPage.LANGUAGE.registeredSettings())
        assertFalse(SettingsRegistry.DateFormat in SettingsPage.APPEARANCE.registeredSettings())
        assertFalse(SettingsRegistry.WeekStart in SettingsPage.GOALS.registeredSettings())
        assertTrue(SettingsRegistry.ReadAloudRate in SettingsPage.TOOLS.registeredSettings())
        assertFalse(SettingsRegistry.ReadAloudRate in SettingsPage.CONTROLS.registeredSettings())
    }

    @Test
    fun dependentControlsFollowTheirParentWithoutChangingSavedValues() {
        val settings = SettingsSnapshot()
        assertFalse(SettingsRegistry.EinkRefreshEveryPages.isVisibleFor(settings))
        assertTrue(SettingsRegistry.EinkRefreshEveryPages.isVisibleFor(settings.copy(displayProfile = DisplayProfile.E_INK)))
        assertFalse(SettingsRegistry.ReadingReminderHour.isVisibleFor(settings.copy(readingReminderEnabled = false)))
        assertTrue(SettingsRegistry.ReadingReminderHour.isVisibleFor(settings.copy(readingReminderEnabled = true)))
        assertFalse(SettingsRegistry.ReaderHeaderGap.isVisibleFor(settings.copy(readerShowHeaders = false)))
        assertFalse(SettingsRegistry.ReaderFooterGap.isVisibleFor(settings.copy(readerShowFooter = false)))
        assertFalse(SettingsRegistry.ReadNextRecommendationCount.isVisibleFor(settings.copy(readNextEnabled = false)))
        assertFalse(SettingsRegistry.ReadAloudRate.isVisibleFor(settings.copy(displayProfile = DisplayProfile.E_INK, einkAudioFeaturesEnabled = false)))
        assertTrue(SettingsRegistry.ReadAloudRate.isVisibleFor(settings.copy(einkAudioFeaturesEnabled = false)))
    }
}
