package com.vayana.core.kelvi

import androidx.room.Room
import com.vayana.core.database.VayanaDatabase
import com.vayana.core.database.entity.TombstoneEntity
import com.vayana.core.database.repository.LocalDeviceName
import com.vayana.core.database.repository.readingProgressResetTombstoneId
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertTrue
import kotlinx.coroutines.runBlocking
import org.json.JSONArray
import org.json.JSONObject
import org.junit.After
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [28], manifest = Config.NONE)
class KelviImporterTest {
    private val database = Room.inMemoryDatabaseBuilder(RuntimeEnvironment.getApplication(), VayanaDatabase::class.java)
        .allowMainThreadQueries().build()
    private val importer = KelviImporter(database, LocalDeviceName())

    @After fun close() { database.close() }

    @Test fun repeatedSnapshotsAndCheckpointsCountOnlyNewListeningTime() = runBlocking {
        val first = snapshot()
        importer.importSnapshot(first)
        importer.importSnapshot(first)
        importer.importSnapshot(snapshot(listened = 45_000, audio = 90_000, exportedAt = 110_000))
        val sessions = database.readingSessionDao().getAllForSync()
        assertEquals(1, sessions.size)
        assertEquals(45L, sessions.single().durationSeconds)
        assertEquals(45L, sessions.single().listenedSeconds)
        val book = database.bookDao().findAnyBySyncId(first.bookSyncId(BookId))!!
        assertEquals(45L, book.totalReadingSeconds)
        assertEquals("AUDIOBOOK", book.format)
        assertEquals(0.5f, book.readingPercent)
    }

    @Test fun anOlderSnapshotCannotRewindACompletedBook() = runBlocking {
        importer.importSnapshot(snapshot(reachedEnd = true, exportedAt = 110_000))
        importer.importSnapshot(snapshot(exportedAt = 100_000))
        val book = database.bookDao().findAnyBySyncId(snapshot().bookSyncId(BookId))!!
        assertEquals(1f, book.readingPercent)
        assertEquals(31_000L, book.finishedReadingAt)
    }

    @Test fun separateKelviInstallationsDoNotCollide() = runBlocking {
        importer.importSnapshot(snapshot(source = "phone-one"))
        importer.importSnapshot(snapshot(source = "phone-two"))
        assertEquals(2, database.readingSessionDao().getAllForSync().size)
    }

    @Test fun deletionAndReadingResetsAreRespected() = runBlocking {
        val snapshot = snapshot()
        database.tombstoneDao().upsert(TombstoneEntity(
            entityType = "book", syncId = snapshot.bookSyncId(BookId), deletedAt = 100_000,
        ))
        importer.importSnapshot(snapshot)
        assertTrue(database.readingSessionDao().getAllForSync().isEmpty())
        database.tombstoneDao().deleteBySyncId(snapshot.bookSyncId(BookId))
        database.tombstoneDao().upsert(TombstoneEntity(
            entityType = "reading_progress_reset", syncId = readingProgressResetTombstoneId(snapshot.bookSyncId(BookId)),
            deletedAt = 100_000,
        ))
        importer.importSnapshot(snapshot)
        assertTrue(database.readingSessionDao().getAllForSync().isEmpty())
    }

    @Test fun unsupportedAndTruncatedSnapshotsAreRejected() {
        assertFailsWith<IllegalArgumentException> { KelviSnapshot.parse(snapshot().json.replace("\"schemaVersion\":1", "\"schemaVersion\":2")) }
        assertFailsWith<org.json.JSONException> { KelviSnapshot.parse(snapshot().json.dropLast(10)) }
    }

    @Test fun descriptionsAndTransferredCoversAppearWithoutReplacingCustomCovers() = runBlocking {
        val first = snapshot()
        first.books.single().put("description", "A description")
        importer.importSnapshot(first, mapOf(BookId to "/covers/kelvi.img"))
        val key = first.bookSyncId(BookId)
        val imported = database.bookDao().findAnyBySyncId(key)!!
        assertEquals("A description", imported.description)
        assertEquals("/covers/kelvi.img", imported.coverPath)
        database.bookDao().update(imported.copy(coverPath = "/covers/custom.jpg", customCoverPath = "/covers/custom.jpg"))
        importer.importSnapshot(snapshot(exportedAt = 110_000), mapOf(BookId to "/covers/new.img"))
        assertEquals("/covers/custom.jpg", database.bookDao().findAnyBySyncId(key)!!.coverPath)
        assertEquals("A description", database.bookDao().findAnyBySyncId(key)!!.description)
    }
    @Test fun anIncrementalSnapshotKeepsEarlierSessions() = runBlocking {
        val full = snapshot()
        importer.importSnapshot(full)
        val partial = snapshot(exportedAt = 110_000, since = 105_000, withSession = false)
        importer.importSnapshot(partial)
        assertEquals(null, full.since)
        assertEquals(105_000L, partial.since)
        assertEquals(1, importer.sessionCount(partial))
        assertEquals(30L, database.bookDao().findAnyBySyncId(full.bookSyncId(BookId))!!.totalReadingSeconds)
    }

    private fun snapshot(
        listened: Long = 30_000, audio: Long = 60_000, exportedAt: Long = 100_000,
        reachedEnd: Boolean = false, source: String = "phone-one", since: Long? = null, withSession: Boolean = true,
    ): KelviSnapshot {
        val book = JSONObject().put("id", BookId).put("title", "Test book")
            .put("author", JSONObject.NULL).put("series", JSONObject.NULL).put("seriesNumber", JSONObject.NULL)
            .put("addedAt", 1).put("lastPlayedAt", 1_000 + listened).put("markedCompletedAt", JSONObject.NULL)
            .put("positionMillis", 60_000).put("durationMillis", 120_000)
        val session = JSONObject().put("id", 1).put("bookId", BookId)
            .put("startedAtMillis", 1_000).put("endedAtMillis", 1_000 + listened)
            .put("listenedMillis", listened).put("audioMillis", audio).put("reachedEnd", if (reachedEnd) 1 else 0)
        return KelviSnapshot.parse(JSONObject().put("schemaVersion", 1).put("sourceId", source).put("exportedAt", exportedAt)
            .put("since", since ?: JSONObject.NULL)
            .put("books", JSONArray().put(book)).put("sessions", if (withSession) JSONArray().put(session) else JSONArray())
            .put("events", JSONArray()).put("tallies", JSONArray()).toString())
    }

    companion object { private val BookId = "a".repeat(64) }
}
