package com.vayana.core.datastore.settings

import androidx.datastore.core.okio.OkioStorage
import androidx.datastore.preferences.core.PreferencesSerializer
import okio.FileSystem
import androidx.datastore.preferences.core.PreferenceDataStoreFactory
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import com.vayana.core.designsystem.theme.ThemeMode
import java.nio.file.Files
import okio.Path.Companion.toOkioPath
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.withTimeout
import kotlinx.coroutines.flow.onEach
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.take
import kotlinx.coroutines.flow.toList
import kotlinx.coroutines.runBlocking
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class SettingsPageResetTest {
    @Test
    fun pageResetEmitsOneCompleteChangeAndPreservesOtherData() = runBlocking {
        val directory = Files.createTempDirectory("vayana-page-reset").toFile()
        val file = directory.resolve("settings.preferences_pb")
        val job = SupervisorJob()
        // Use Okio's atomic replacement on Windows; Android FileStorage expects POSIX rename semantics.
        val store = PreferenceDataStoreFactory.create(
            storage = OkioStorage(FileSystem.SYSTEM, PreferencesSerializer) { file.toOkioPath() },
            scope = CoroutineScope(Dispatchers.IO + job),
        )
        try {
            val repository = DataStoreSettingsRepository(store)
            repository.update(SettingsRegistry.ThemeMode, ThemeMode.DARK)
            repository.update(SettingsRegistry.ReaderFontSize, 150)
            repository.update(SettingsRegistry.DailyReadingGoalMinutes, 45)
            repository.updateOnboardingCompleted(true)
            val customKey = stringPreferencesKey("reader.custom_font_id")
            store.edit { it[customKey] = "imported-font" }
            val ready = CompletableDeferred<Unit>()
            val emissions = async(start = CoroutineStart.UNDISPATCHED) { repository.snapshot.onEach { ready.complete(Unit) }.take(2).toList() }
            withTimeout(10_000) { ready.await() }
            repository.reset(listOf(SettingsRegistry.ThemeMode, SettingsRegistry.ReaderFontSize))
            val states = withTimeout(10_000) { emissions.await() }
            assertEquals(ThemeMode.DARK, states.first().themeMode)
            assertEquals(150, states.first().readerFontSizePercent)
            assertEquals(SettingsRegistry.ThemeMode.defaultValue, states.last().themeMode)
            assertEquals(SettingsRegistry.ReaderFontSize.defaultValue, states.last().readerFontSizePercent)
            assertEquals(45, states.last().dailyReadingGoalMinutes)
            assertTrue(states.last().onboardingCompleted)
            assertEquals("imported-font", store.data.first()[customKey])
            repository.update(SettingsRegistry.ThemeMode, ThemeMode.AMOLED)
            assertEquals("AMOLED", store.data.first()[stringPreferencesKey(SettingsRegistry.ThemeMode.key)])
            assertEquals(ThemeMode.AMOLED, DataStoreSettingsRepository(store).snapshot.first().themeMode)
        } finally {
            job.cancelAndJoin()
            file.delete()
            directory.delete()
        }
    }
}
