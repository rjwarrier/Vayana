package com.vayana.dictionary.stardict

import com.vayana.dictionary.api.PartOfSpeech
import java.io.ByteArrayInputStream
import java.io.File
import java.util.zip.GZIPInputStream
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertTrue

class KurupPackTest {
    @Test
    fun sensesBecomeDefinitionsInTheFilesOrder() {
        val yaml = """
            |- head: run
            |  senses:
            |    - pos: verb
            |      en: [[race, sprint, dash], [flee]]
            |      ml: [[ഓടുക, പായുക, 'ഓടി, പോകുക', ഓടുക, '{hurry-1}', x], [ഓടിക്കളയുക]]
            |    - pos: noun
            |      en: [['{jog-1}', run, "child's play", 'thin (out)', jog]]
            |      ml: [[ഓട്ടം]]
            |- head: bank-1
            |  senses:
            |    - pos: noun
            |      en: [[edge]]
            |      ml: [[തീരം, ${(1..12).joinToString { "കര$it" }}]]
            |- head: bank-2
            |  senses:
            |    - pos: noun
            |      en: [[]]
            |      ml: [[ബാങ്ക്], ['{lender-1}']]
            |- head: poseur
            |  senses:
            |    - pos: noun
            |      en: [['{poser-2}']]
            |      ml: [['{poser-2}']]
        """.trimMargin()
        assertEquals(
            listOf(
                PackEntry("run", "run", PartOfSpeech.VERB, listOf("(race, sprint) ഓടുക, പായുക, ഓടി, പോകുക", "(flee) ഓടിക്കളയുക")),
                PackEntry("run", "run", PartOfSpeech.NOUN, listOf("(child's play, jog) ഓട്ടം")),
                PackEntry("bank", "bank", PartOfSpeech.NOUN, listOf("(edge) തീരം, ${(1..9).joinToString { "കര$it" }}", "ബാങ്ക്")),
            ),
            KurupPack.read(yaml.reader()),
        )
    }

    @Test
    fun readsQuotedYamlLists() {
        assertEquals(listOf(listOf("a b", "it's", "c, [d]", "e\"\u0D05"), emptyList(), listOf("f")),
            KurupPack.lists("""[[a b, 'it''s', "c, [d]", "e\"\u0D05"], [], [f]]"""))
    }

    @Test
    fun findsTheFirstFileOfATarAndStopsAtItsEnd() {
        fun member(name: String, body: String, type: Char) = ByteArray(512).also { header ->
            name.toByteArray().copyInto(header)
            "%011o".format(body.length).toByteArray().copyInto(header, 124)
            header[156] = type.code.toByte()
        } + body.toByteArray().copyOf((body.length + 511) / 512 * 512)
        val input = ByteArrayInputStream(member("folder/", "", '5') + member("a.yml", "content", '0') + member("LICENSE", "other", '0'))
        val size = openFirstTarFile(input, "none")
        assertEquals("content", BoundedInputStream(input, size).readBytes().decodeToString())
        assertFailsWith<IllegalArgumentException> { openFirstTarFile(ByteArrayInputStream(ByteArray(1024)), "none") }
    }

    /** With the published file at hand: KURUP_ARCHIVE=…/ekkurup.tar.gz. */
    @Test
    fun readsThePublishedFile() {
        val archive = System.getenv("KURUP_ARCHIVE")?.let(::File)?.takeIf { it.isFile } ?: return
        val started = System.nanoTime()
        val entries = GZIPInputStream(archive.inputStream().buffered()).use { input ->
            KurupPack.read(BoundedInputStream(input, openFirstTarFile(input, "none")).reader())
        }
        println("KURUP ${entries.map { it.key }.distinct().size} words, ${entries.sumOf { it.definitions.size }} definitions, ${(System.nanoTime() - started) / 1_000_000} ms")
        System.getenv("KURUP_DUMP")?.let { path -> File(path).writeText(entries.joinToString("\n") { "${it.headword}\t${it.partOfSpeech}\t${it.definitions.joinToString("\t")}" }) }
        val house = entries.first { it.key == "house" }
        assertTrue(house.partOfSpeech == PartOfSpeech.NOUN && house.definitions.first().startsWith("(home, residence) വീട്"))
        assertEquals(PartOfSpeech.VERB, entries.first { it.key == "run" }.partOfSpeech)
    }
}
