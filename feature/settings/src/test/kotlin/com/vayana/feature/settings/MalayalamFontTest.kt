package com.vayana.feature.settings

import java.io.File
import java.io.IOException
import kotlin.io.path.createTempDirectory
import kotlin.test.AfterTest
import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertTrue

class MalayalamFontTest {
    private val fonts: File = createTempDirectory("fonts").toFile()
    private val bytes = "hello\n".toByteArray()
    // What `git hash-object` prints for those bytes.
    private val blobId = "ce013625030ba8dba906f756967f9e9ca394464a"

    @AfterTest fun cleanUp() { fonts.deleteRecursively() }

    @Test fun acceptsOnlyTheExactFile() {
        assertContentEquals(bytes, MalayalamFont.readVerified(bytes.inputStream(), bytes.size, blobId))
        for (bad in listOf("hell", "hello\n!", "jello\n")) {
            assertFailsWith<IOException> { MalayalamFont.readVerified(bad.byteInputStream(), bytes.size, blobId) }
        }
    }

    @Test fun storesEachFontUnderItsOwnName() {
        val stored = MalayalamFont.entries.map { it.store(it.name.toByteArray(), fonts) }
        assertEquals(listOf("Rachana", "Meera", "Manjari", "Noto Serif Malayalam", "Gayathri"), stored.map { it.displayName })
        MalayalamFont.entries.zip(stored).forEach { (font, imported) ->
            assertEquals(font.id, imported.id)
            assertEquals(font.name, File(fonts, imported.fileName).readText())
        }
    }

    @Test fun everyFontComesFromOneFixedRevision() {
        MalayalamFont.entries.forEach { font ->
            assertTrue(Regex("https://(raw\\.githubusercontent\\.com|gitlab\\.com)/.*/[0-9a-f]{40}/.*\\.ttf").matches(font.url), font.name)
            assertTrue(Regex("[0-9a-f]{40}").matches(font.gitBlobId), font.name)
        }
    }
}
