package com.vayana.core.datastore.settings

import androidx.datastore.core.okio.OkioStorage
import androidx.datastore.preferences.core.PreferenceDataStoreFactory
import androidx.datastore.preferences.core.PreferencesSerializer
import java.nio.file.Files
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.take
import kotlinx.coroutines.flow.toList
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import okio.FileSystem
import okio.Path.Companion.toOkioPath
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

class ReaderVerticalMarginsTest {
    private val default = SettingsSnapshot().readerVerticalMargins

    @Test
    fun defaultsAreTheFormerFixedMarginAndLinked() {
        assertEquals(ReaderVerticalMargins(48, 48, linked = true), default)
    }

    @Test
    fun linkedMarginsMoveTogetherAndUnlinkedOnesApart() {
        assertEquals(ReaderVerticalMargins(64, 64, true), default.withTop(64))
        assertEquals(ReaderVerticalMargins(32, 32, true), default.withBottom(32))
        val apart = default.withLinked(false)
        assertEquals(ReaderVerticalMargins(64, 48, false), apart.withTop(64))
        assertEquals(ReaderVerticalMargins(48, 80, false), apart.withBottom(80))
    }

    @Test
    fun linkingMatchesTheBottomToTheTopAndValuesStayInRange() {
        assertEquals(ReaderVerticalMargins(64, 64, true), ReaderVerticalMargins(64, 100, false).withLinked(true))
        assertEquals(ReaderVerticalMargins(64, 100, false), ReaderVerticalMargins(64, 100, true).withLinked(false))
        assertEquals(ReaderVerticalMargins(160, 160, true), default.withTop(999))
        assertEquals(16, default.withLinked(false).withBottom(-4).bottomDp)
    }

    @Test
    fun settingsScreenWritesGoThroughTheLinkOnlyForMarginSettings() {
        assertEquals(ReaderVerticalMargins(72, 72, true), default.after(SettingsRegistry.ReaderTopMargin, 72))
        assertEquals(ReaderVerticalMargins(72, 72, true), default.after(SettingsRegistry.ReaderBottomMargin, 72))
        assertEquals(ReaderVerticalMargins(48, 48, false), default.after(SettingsRegistry.ReaderLinkVerticalMargins, false))
        assertNull(default.after(SettingsRegistry.ReaderSideMargin, 12))
    }

    @Test
    fun theRepositoryWritesAllThreeInOneSnapshot() = runBlocking {
        val directory = Files.createTempDirectory("vayana-margins").toFile()
        val job = SupervisorJob()
        try {
            val store = PreferenceDataStoreFactory.create(
                storage = OkioStorage(FileSystem.SYSTEM, PreferencesSerializer) { directory.resolve("m.preferences_pb").toOkioPath() },
                scope = CoroutineScope(Dispatchers.IO + job),
            )
            val repository = DataStoreSettingsRepository(store)
            assertEquals(default, repository.snapshot.first().readerVerticalMargins)
            // The snapshot after the start one must already hold every value: no half-written step.
            val seen = launch { repository.snapshot.take(2).toList().let { snapshots ->
                assertEquals(ReaderVerticalMargins(72, 40, false), snapshots[1].readerVerticalMargins)
            } }
            repository.updateReaderVerticalMargins { ReaderVerticalMargins(72, 40, false) }
            seen.join()
            assertEquals(72, repository.observe(SettingsRegistry.ReaderTopMargin).first())
            assertEquals(40, repository.observe(SettingsRegistry.ReaderBottomMargin).first())

            // Quick successive changes (a Settings slider writes every step) each build on the last: none is lost.
            repository.updateReaderVerticalMargins { ReaderVerticalMargins(16, 16, linked = true) }
            (1..10).map { launch(Dispatchers.Default) { repository.updateReaderVerticalMargins { it.withTop(it.topDp + 4) } } }
                .forEach { it.join() }
            assertEquals(ReaderVerticalMargins(56, 56, true), repository.snapshot.first().readerVerticalMargins)
        } finally {
            job.cancelAndJoin()
            directory.deleteRecursively()
        }
    }
}
