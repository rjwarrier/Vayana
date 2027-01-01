package com.vayana.core.common

import java.io.File
import kotlin.test.*
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [28])
class RestoreJournalTest {
    @Test fun recoveryCanResumeAfterOneOriginalWasAlreadyRestored() {
        val root = kotlin.io.path.createTempDirectory().toFile()
        try {
            val first = File(root, "first").apply { writeText("first original") }
            val second = File(root, "second").apply { writeText("second original") }
            val journal = RestoreJournal(File(root, "journal"))
            journal.begin(listOf(first, second))
            for (path in listOf(first, second)) {
                assertTrue(path.renameTo(File(root, path.name + ".restore-bak")))
                path.writeText("partial replacement")
            }
            assertTrue(first.delete())
            assertTrue(File(root, "first.restore-bak").renameTo(first))
            journal.recover()
            assertEquals("first original", first.readText())
            assertEquals("second original", second.readText())
        } finally { root.deleteRecursively() }
    }

    @Test fun existingRecoveryCopyCannotBeOverwrittenByAnotherRestore() {
        val root = kotlin.io.path.createTempDirectory().toFile()
        try {
            val original = File(root, "book").apply { writeText("current") }
            val saved = File(root, "book.restore-bak").apply { writeText("recovery") }
            assertFailsWith<IllegalStateException> { RestoreJournal(File(root, "journal")).begin(listOf(original)) }
            assertEquals("current", original.readText())
            assertEquals("recovery", saved.readText())
            assertFalse(File(root, "journal").exists())
        } finally { root.deleteRecursively() }
    }

    @Test fun atomicFileBackupIsRecoveredWhenJournalBaseIsMissing() {
        val root = kotlin.io.path.createTempDirectory().toFile()
        try {
            val original = File(root, "book").apply { writeText("old") }
            val state = File(root, "journal")
            val journal = RestoreJournal(state)
            journal.begin(listOf(original))
            assertTrue(state.renameTo(File(root, "journal.bak")))
            assertTrue(original.renameTo(File(root, "book.restore-bak")))
            original.writeText("partial")
            journal.recover()
            assertEquals("old", original.readText())
        } finally { root.deleteRecursively() }
    }
    @Test fun interruptedSwapRestoresOriginalAndCanRecoverAgain() {
        val root = kotlin.io.path.createTempDirectory().toFile()
        try {
            val original = File(root, "book").apply { writeText("original") }
            val journal = RestoreJournal(File(root, "journal"))
            journal.begin(listOf(original))
            assertTrue(original.renameTo(File(root, "book.restore-bak")))
            original.writeText("replacement")
            journal.recover(); journal.recover()
            assertEquals("original", original.readText())
        } finally { root.deleteRecursively() }
    }
    @Test fun committedSwapKeepsReplacementAndRemovesBackup() {
        val root = kotlin.io.path.createTempDirectory().toFile()
        try {
            val original = File(root, "book").apply { writeText("old") }
            val journal = RestoreJournal(File(root, "journal"))
            journal.begin(listOf(original)); original.renameTo(File(root, "book.restore-bak")); original.writeText("new")
            journal.commit(); journal.recover()
            assertEquals("new", original.readText()); assertFalse(File(root, "book.restore-bak").exists())
        } finally { root.deleteRecursively() }
    }
    @Test fun rollbackRestoresSettingsSnapshotAndRemovesNewFiles() {
        val root = kotlin.io.path.createTempDirectory().toFile()
        try {
            val settings = File(root, "settings").apply { writeText("before") }
            val added = File(root, "added")
            val journal = RestoreJournal(File(root, "journal"))
            journal.begin(listOf(added), listOf(settings)); settings.writeText("after"); added.writeText("new")
            journal.recover()
            assertEquals("before", settings.readText()); assertFalse(added.exists())
        } finally { root.deleteRecursively() }
    }
}
