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
    @Test fun editedDetailsInKelviReplaceTheOldOnes() = runBlocking {
        importer.importSnapshot(snapshot())
        val edited = snapshot(exportedAt = 110_000)
        edited.books.single().put("title", "Howling Dark").put("author", "Christopher Ruocchio")
            .put("series", "The Sun Eater").put("seriesNumber", "2")
        importer.importSnapshot(edited)
        val book = database.bookDao().findAnyBySyncId(edited.bookSyncId(BookId))!!
        assertEquals("Howling Dark", book.title)
        assertEquals("Christopher Ruocchio", book.author)
        assertEquals("The Sun Eater", book.series)
        assertEquals("2", book.seriesNumber)
    }

    @Test fun aReinstalledKelviUpdatesTheBookAlreadyInTheLibrary() = runBlocking {
        importer.importSnapshot(snapshot(source = "phone-one"))
        val reinstalled = snapshot(source = "phone-two", exportedAt = 110_000)
        reinstalled.books.single().put("title", "Renamed")
        importer.importSnapshot(reinstalled, mapOf(BookId to "covers/kelvi-new.img"))
        val books = database.bookDao().findKelviCopies(BookId)
        assertEquals(1, books.size)
        assertEquals("Renamed", books.single().title)
        assertEquals("covers/kelvi-new.img", books.single().coverPath)
        assertEquals(snapshot(source = "phone-one").bookSyncId(BookId), books.single().syncId)
    }

    @Test fun copiesFromAnEarlierInstallationFollowTheCurrentDetails() = runBlocking {
        val old = snapshot(source = "phone-one")
        importer.importSnapshot(snapshot(source = "phone-two"))
        val dao = database.bookDao()
        // Two copies, as earlier versions made when Kelvi was reinstalled.
        val current = dao.findAnyBySyncId(snapshot(source = "phone-two").bookSyncId(BookId))!!
        dao.insert(current.copy(id = 0, syncId = old.bookSyncId(BookId), title = "Old title", sourceUpdatedAt = 1))
        val edited = snapshot(source = "phone-two", exportedAt = 110_000)
        edited.books.single().put("title", "New title")
        importer.importSnapshot(edited, mapOf(BookId to "covers/kelvi-cover.img"))
        val copies = dao.findKelviCopies(BookId)
        assertEquals(2, copies.size)
        assertTrue(copies.all { it.title == "New title" && it.coverPath == "covers/kelvi-cover.img" })
    }

    @Test fun failedCoverMigrationPreservesTheOriginalPathAndFile() = runBlocking {
        importer.importSnapshot(snapshot())
        val dao = database.bookDao()
        val key = snapshot().bookSyncId(BookId)
        val legacy = java.io.File(RuntimeEnvironment.getApplication().filesDir, "kelvi-covers").apply { mkdirs() }
        val original = java.io.File(legacy, "keep.img").apply { writeText("cover") }
        dao.update(dao.findAnyBySyncId(key)!!.copy(coverPath = original.absolutePath))
        assertFailsWith<IllegalStateException> { importer.relocateCovers(legacy) { null } }
        assertEquals(original.absolutePath, dao.findAnyBySyncId(key)!!.coverPath)
        assertTrue(original.isFile)
    }

    @Test fun coversSavedAsDevicePathsMoveIntoTheLibrary() = runBlocking {
        importer.importSnapshot(snapshot())
        val dao = database.bookDao()
        val key = snapshot().bookSyncId(BookId)
        val legacy = java.io.File(RuntimeEnvironment.getApplication().filesDir, "kelvi-covers").apply { mkdirs() }
        dao.update(dao.findAnyBySyncId(key)!!.copy(coverPath = java.io.File(legacy, "a.img").absolutePath))
        importer.relocateCovers(legacy) { "covers/kelvi-${it.name}" }
        assertEquals("covers/kelvi-a.img", dao.findAnyBySyncId(key)!!.coverPath)
        // An absolute path left over is dropped rather than kept, so the next sync can fill the cover in.
        dao.update(dao.findAnyBySyncId(key)!!.copy(coverPath = "/somewhere/else.img"))
        importer.importSnapshot(snapshot(exportedAt = 110_000))
        assertEquals(null, dao.findAnyBySyncId(key)!!.coverPath)
    }

    @Test fun anUnfinishedBookRemovedFromKelviLeavesTheLibraryAndStatistics() = runBlocking {
        val first = snapshot()
        importer.importSnapshot(first)
        val changes = importer.importSnapshot(otherBookOnly(exportedAt = 110_000))
        assertEquals(listOf(first.bookSyncId(BookId)), changes.removed)
        assertEquals(null, database.bookDao().findAnyBySyncId(first.bookSyncId(BookId)))
        assertTrue(database.readingSessionDao().getAllForSync().none { it.syncId == first.sessionSyncId(1) })
        assertTrue(database.tombstoneDao().findBySyncId(first.sessionSyncId(1)) != null)
    }

    @Test fun aFinishedBookStaysAfterKelviRemovesIt() = runBlocking {
        val first = snapshot(reachedEnd = true)
        importer.importSnapshot(first)
        val changes = importer.importSnapshot(otherBookOnly(exportedAt = 110_000))
        assertTrue(changes.removed.isEmpty())
        assertEquals(30L, database.bookDao().findAnyBySyncId(first.bookSyncId(BookId))!!.totalReadingSeconds)
    }

    @Test fun booksFromAnotherDevicesKelviAreLeftAlone() = runBlocking {
        importer.importSnapshot(snapshot(source = "other-phone"))
        val changes = importer.importSnapshot(otherBookOnly(exportedAt = 110_000), localSources = setOf("phone-one"))
        assertTrue(changes.removed.isEmpty())
        assertTrue(database.bookDao().findAnyBySyncId(snapshot(source = "other-phone").bookSyncId(BookId)) != null)
    }

    @Test fun anEmptyKelviLibraryRemovesNothing() = runBlocking {
        importer.importSnapshot(snapshot())
        val empty = KelviSnapshot.parse(JSONObject(snapshot(exportedAt = 110_000).json).put("books", JSONArray()).toString())
        assertTrue(importer.importSnapshot(empty).removed.isEmpty())
    }

    @Test fun aRemovedBookReturnsWhenAddedBackToKelvi() = runBlocking {
        val first = snapshot()
        importer.importSnapshot(first)
        val removed = importer.importSnapshot(otherBookOnly(exportedAt = 110_000)).removed.toSet()
        val changes = importer.importSnapshot(snapshot(exportedAt = 120_000), removedEarlier = removed)
        assertEquals(removed, changes.revived)
        val book = database.bookDao().findAnyBySyncId(first.bookSyncId(BookId))!!
        assertEquals(false, book.isDeleted)
        assertEquals(30L, book.totalReadingSeconds)
    }

    private fun otherBookOnly(exportedAt: Long) =
        KelviSnapshot.parse(snapshot(exportedAt = exportedAt, withSession = false).json.replace(BookId, OtherBookId))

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

    companion object {
        private val BookId = "a".repeat(64)
        private val OtherBookId = "b".repeat(64)
    }
}
