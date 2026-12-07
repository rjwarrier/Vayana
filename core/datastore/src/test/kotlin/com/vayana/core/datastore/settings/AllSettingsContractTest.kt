package com.vayana.core.datastore.settings

import androidx.datastore.core.okio.OkioStorage
import androidx.datastore.preferences.core.PreferenceDataStoreFactory
import androidx.datastore.preferences.core.PreferencesSerializer
import java.io.File
import java.nio.file.Files
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import okio.FileSystem
import okio.Path.Companion.toOkioPath
import kotlin.test.Test
import kotlin.test.assertEquals

/** Exercises the real repository and the exact values used by the settings UI, not a fake preferences map. */
class AllSettingsContractTest {
    @Test
    fun everyControlSavesEveryChoiceOrRangeEndpointDisplaysItAndResetsIndependently() = runBlocking {
        withTimeout(60_000) {
            withDirectory { directory ->
                withRepository(directory.resolve("controls.preferences_pb")) { repository ->
                    SettingsRegistry.all.forEach { setting ->
                        assertEquals(setting.defaultValue, repository.snapshot.first().valueFor(setting), setting.key)
                        values(setting).forEach { candidate ->
                            repository.update(setting.anySetting(), candidate)
                            assertEquals(candidate, repository.observe(setting.anySetting()).first(), setting.key)
                            val snapshot = repository.snapshot.first()
                            assertEquals(candidate, snapshot.valueFor(setting), "Displayed value: ${setting.key}")
                            SettingsRegistry.all.filterNot { it == setting }.forEach { other ->
                                assertEquals(other.defaultValue, snapshot.valueFor(other), "${setting.key} changed ${other.key}")
                            }
                        }
                        repository.reset(setting)
                        assertEquals(setting.defaultValue, repository.snapshot.first().valueFor(setting), "Reset: ${setting.key}")
                    }
                }
            }
        }
    }

    @Test
    fun everyControlSurvivesRepositoryRestartAndPortableValuesRoundTripThroughExportImport() = runBlocking {
        withTimeout(60_000) {
            withDirectory { directory ->
                val source = directory.resolve("source.preferences_pb")
                val expected = SettingsRegistry.all.associateWith { setting -> values(setting).first { it != setting.defaultValue } }
                withRepository(source) { repository ->
                    expected.forEach { (setting, value) -> repository.update(setting.anySetting(), value) }
                }
                withRepository(source) { reopened ->
                    expected.forEach { (setting, value) -> assertEquals(value, reopened.snapshot.first().valueFor(setting), "Restart: ${setting.key}") }
                    val exported = reopened.exportToMap(includeNonExportable = true)
                    withRepository(directory.resolve("restored.preferences_pb")) { restored ->
                        restored.importFromMap(exported)
                        expected.forEach { (setting, value) ->
                            // Companion widget sharing is intentionally local to the device and never exported.
                            val target = if (setting == SettingsRegistry.BatteryWidgetSharing) setting.defaultValue else value
                            assertEquals(target, restored.snapshot.first().valueFor(setting), "Import: ${setting.key}")
                        }
                        restored.reset(SettingsRegistry.all)
                        SettingsRegistry.all.forEach { setting ->
                            assertEquals(setting.defaultValue, restored.snapshot.first().valueFor(setting), "Page reset: ${setting.key}")
                        }
                    }
                }
            }
        }
    }

    private fun values(setting: Setting<out Any>): List<Any> = when (setting) {
        is BooleanSetting -> listOf(false, true)
        is ChoiceSetting<*> -> setting.options.map { it.value }
        is IntSetting -> listOf(setting.range.first, setting.range.last, setting.defaultValue).distinct()
        is FloatSetting -> listOf(setting.range.start, setting.range.endInclusive, setting.defaultValue).distinct()
        is StringSetting -> listOf("", "test_${setting.key}".take(setting.maxLength), setting.defaultValue).distinct()
    }

    @Suppress("UNCHECKED_CAST")
    private fun Setting<out Any>.anySetting() = this as Setting<Any>

    private suspend fun withRepository(file: File, block: suspend (DataStoreSettingsRepository) -> Unit) {
        val job = SupervisorJob()
        val store = PreferenceDataStoreFactory.create(
            storage = OkioStorage(FileSystem.SYSTEM, PreferencesSerializer) { file.toOkioPath() },
            scope = CoroutineScope(Dispatchers.IO + job),
        )
        try { block(DataStoreSettingsRepository(store)) } finally { job.cancelAndJoin() }
    }

    private suspend fun withDirectory(block: suspend (File) -> Unit) {
        val directory = Files.createTempDirectory("vayana-all-settings").toFile()
        try { block(directory) } finally {
            directory.listFiles()?.forEach { it.delete() }
            directory.delete()
        }
    }
}
