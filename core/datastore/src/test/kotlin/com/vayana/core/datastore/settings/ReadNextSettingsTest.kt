package com.vayana.core.datastore.settings

import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.intPreferencesKey
import androidx.datastore.preferences.core.mutablePreferencesOf
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class ReadNextSettingsTest {
    @Test fun existingInstallsKeepReadNextVisibleWithThreeRecommendations() {
        val snapshot = mutablePreferencesOf().toSnapshot()
        assertTrue(snapshot.readNextEnabled)
        assertEquals(3, snapshot.readNextRecommendationCount)
    }

    @Test fun hidingReadNextRetainsTheChosenCount() {
        val preferences = mutablePreferencesOf(
            booleanPreferencesKey(SettingsRegistry.ReadNextEnabled.key) to false,
            intPreferencesKey(SettingsRegistry.ReadNextRecommendationCount.key) to 5,
        )
        assertFalse(preferences.toSnapshot().readNextEnabled)
        assertEquals(5, preferences.toSnapshot().readNextRecommendationCount)
        preferences[booleanPreferencesKey(SettingsRegistry.ReadNextEnabled.key)] = true
        assertTrue(preferences.toSnapshot().readNextEnabled)
        assertEquals(5, preferences.toSnapshot().readNextRecommendationCount)
    }

    @Test fun storedCountsAreRestrictedToOneThroughFive() {
        for ((stored, expected) in listOf(-10 to 1, 0 to 1, 1 to 1, 3 to 3, 5 to 5, 99 to 5)) {
            val preferences = mutablePreferencesOf(
                intPreferencesKey(SettingsRegistry.ReadNextRecommendationCount.key) to stored,
            )
            assertEquals(expected, preferences.toSnapshot().readNextRecommendationCount)
        }
    }
}
