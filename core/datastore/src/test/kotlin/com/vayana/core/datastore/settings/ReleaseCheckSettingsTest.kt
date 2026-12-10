package com.vayana.core.datastore.settings

import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.mutablePreferencesOf
import kotlin.test.*

class ReleaseCheckSettingsTest {
    @Test fun checksAreOptInAndTheSavedChoiceIsExposedToTheUi() {
        assertFalse(mutablePreferencesOf().toSnapshot().checkUpdatesOnLaunch)
        val preferences = mutablePreferencesOf(booleanPreferencesKey(SettingsRegistry.CheckUpdatesOnLaunch.key) to true)
        val snapshot = preferences.toSnapshot()
        assertTrue(snapshot.checkUpdatesOnLaunch)
        assertEquals(true, snapshot.valueFor(SettingsRegistry.CheckUpdatesOnLaunch))
        assertTrue(SettingsRegistry.CheckUpdatesOnLaunch in SettingsRegistry.persisted)
    }
}
