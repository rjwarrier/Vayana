package com.vayana.core.datastore.settings

import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.intPreferencesKey
import androidx.datastore.preferences.core.mutablePreferencesOf
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class HeroCardSettingsTest {
    @Test fun separateKelviDisplayCanBeSavedIndependentlyOfDailyGoalInclusion() {
        val preferences = mutablePreferencesOf()
        assertFalse(preferences.toSnapshot().todayCardSplitKelviTime)
        preferences[booleanPreferencesKey(SettingsRegistry.TodayCardSplitKelviTime.key)] = true
        assertTrue(preferences.toSnapshot().todayCardSplitKelviTime)
        assertFalse(preferences.toSnapshot().includeKelviInDailyTime)
        preferences[booleanPreferencesKey(SettingsRegistry.IncludeKelviInDailyTime.key)] = true
        assertTrue(preferences.toSnapshot().todayCardSplitKelviTime)
        preferences[booleanPreferencesKey(SettingsRegistry.TodayCardSplitKelviTime.key)] = false
        assertFalse(preferences.toSnapshot().todayCardSplitKelviTime)
        assertTrue(preferences.toSnapshot().includeKelviInDailyTime)
    }
    @Test fun kelviDailyTimeIsExcludedByDefaultAndExplicitChoicesArePersistedInTheSnapshot() {
        val preferences = mutablePreferencesOf()
        assertFalse(preferences.toSnapshot().includeKelviInDailyTime)
        preferences[booleanPreferencesKey(SettingsRegistry.IncludeKelviInDailyTime.key)] = false
        assertFalse(preferences.toSnapshot().includeKelviInDailyTime)
        preferences[booleanPreferencesKey(SettingsRegistry.IncludeKelviInDailyTime.key)] = true
        assertTrue(preferences.toSnapshot().includeKelviInDailyTime)
    }
    @Test fun existingPreferencesKeepTheCompactHeroUntilEdited() {
        val preferences = mutablePreferencesOf(
            intPreferencesKey(SettingsRegistry.DailyReadingGoalMinutes.key) to 35,
        )
        val original = preferences.toSnapshot()
        assertTrue(original.todayCardShowWeek)
        assertEquals(4, original.todayCardVerticalGapDp)

        preferences[booleanPreferencesKey(SettingsRegistry.TodayCardShowWeek.key)] = false
        preferences[intPreferencesKey(SettingsRegistry.TodayCardVerticalGap.key)] = 14
        val edited = preferences.toSnapshot()
        assertFalse(edited.todayCardShowWeek)
        assertEquals(14, edited.todayCardVerticalGapDp)
        assertEquals(35, edited.dailyReadingGoalMinutes)
        assertTrue(edited.todayCardEnabled)
    }

    @Test fun invalidStoredSpacingIsClampedBeforeReachingTheLayoutAndSlider() {
        for ((stored, expected) in listOf(-100 to 0, 1000 to 24)) {
            val preferences = mutablePreferencesOf(intPreferencesKey(SettingsRegistry.TodayCardVerticalGap.key) to stored)
            assertEquals(expected, preferences.toSnapshot().todayCardVerticalGapDp)
        }
    }
}
