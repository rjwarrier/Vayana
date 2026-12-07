package com.vayana.core.datastore.settings

import androidx.datastore.preferences.core.mutablePreferencesOf
import androidx.datastore.preferences.core.stringPreferencesKey
import com.vayana.core.designsystem.theme.InterfaceFont
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class InterfaceFontSettingsTest {
    @Test
    fun existingInstallsAndUnknownValuesKeepTheirCurrentInterfaceFont() {
        val preferences = mutablePreferencesOf()
        assertEquals(InterfaceFont.JETBRAINS_MONO, preferences.toSnapshot().interfaceFont)
        preferences[stringPreferencesKey(SettingsRegistry.InterfaceFont.key)] = "UNKNOWN_FONT"
        assertEquals(InterfaceFont.JETBRAINS_MONO, preferences.toSnapshot().interfaceFont)
    }

    @Test
    fun interfaceChoiceIsPersistedWithoutChangingReadingPreferences() {
        val preferences = mutablePreferencesOf(
            stringPreferencesKey(SettingsRegistry.InterfaceFont.key) to "ANDROID_DEFAULT",
            stringPreferencesKey(SettingsRegistry.ReaderFontFamily.key) to "SERIF",
        )
        val settings = preferences.toSnapshot()
        assertEquals(InterfaceFont.ANDROID_DEFAULT, settings.interfaceFont)
        assertEquals(ReaderFontFamily.SERIF, settings.readerFontFamily)
        assertTrue(SettingsRegistry.InterfaceFont in SettingsRegistry.persisted)
    }
}
