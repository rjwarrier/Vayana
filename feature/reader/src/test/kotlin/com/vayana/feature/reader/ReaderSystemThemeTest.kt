package com.vayana.feature.reader

import com.vayana.core.datastore.settings.ReaderTheme
import com.vayana.core.datastore.settings.SettingsSnapshot
import com.vayana.core.designsystem.theme.DisplayProfile
import com.vayana.core.designsystem.theme.ThemeMode
import kotlin.test.Test
import kotlin.test.assertEquals

class ReaderSystemThemeTest {
    @Test
    fun amoledAppThemeUsesOledReadingColorsUnlessTheBookThemeOverridesIt() {
        val settings = SettingsSnapshot(themeMode = ThemeMode.AMOLED)
        assertEquals(settings.copy(readerTheme = ReaderTheme.OLED).readTheme, settings.readTheme)
        assertEquals(settings.copy(themeMode = ThemeMode.LIGHT, readerTheme = ReaderTheme.PAPER).readTheme,
            settings.copy(readerTheme = ReaderTheme.PAPER).readTheme)
        val eink = settings.copy(displayProfile = DisplayProfile.E_INK)
        assertEquals(eink.copy(themeMode = ThemeMode.LIGHT).readTheme, eink.readTheme)
    }

    @Test
    fun systemLinkedReaderTracksDarkModeWithoutChangingTheStoredPreference() {
        val settings = SettingsSnapshot(themeMode = ThemeMode.SYSTEM, readerTheme = ReaderTheme.SYSTEM)
        assertEquals(settings.copy(themeMode = ThemeMode.DARK).readTheme, settings.withResolvedAppTheme(true).readTheme)
        assertEquals(settings.copy(themeMode = ThemeMode.LIGHT).readTheme, settings.withResolvedAppTheme(false).readTheme)
        assertEquals(ThemeMode.SYSTEM, settings.themeMode)
    }

    @Test
    fun explicitAppOrBookColorsAndMonochromeEinkKeepTheirOverrides() {
        listOf(ThemeMode.DARK, ThemeMode.LIGHT).forEach { mode ->
            val settings = SettingsSnapshot(themeMode = mode)
            assertEquals(settings.readTheme, settings.withResolvedAppTheme(mode != ThemeMode.DARK).readTheme)
        }
        ReaderTheme.entries.filter { it != ReaderTheme.SYSTEM }.forEach { theme ->
            val settings = SettingsSnapshot(readerTheme = theme)
            assertEquals(settings.readTheme, settings.withResolvedAppTheme(true).readTheme)
        }
        val eink = SettingsSnapshot(displayProfile = DisplayProfile.E_INK)
        assertEquals(eink.readTheme, eink.withResolvedAppTheme(true).readTheme)
    }
}
