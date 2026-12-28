package com.vayana.dictionary.stardict

import com.vayana.dictionary.api.FreeDictOffer
import com.vayana.dictionary.api.PartOfSpeech
import java.io.File
import java.io.InputStream
import java.util.zip.GZIPInputStream
import org.json.JSONArray

/**
 * Olam's English–Malayalam dataset (ODbL): a tab-separated file in olam.in's enml.tar.gz, one row per English
 * word and Malayalam meaning (`from_content`, `types` such as `{n}`, `to_content`). Rows for one word become one
 * entry per part of speech.
 */
internal object OlamPack {
    fun build(archive: File, destination: File, onProgress: (Float) -> Unit) {
        val rows = GZIPInputStream(archive.inputStream().buffered()).use(::tsvFromTar)
        val grouped = LinkedHashMap<Pair<String, PartOfSpeech>, Pair<String, MutableList<String>>>()
        rows.lineSequence().drop(1).forEach { line ->
            val columns = line.split('\t')
            if (columns.size < 3) return@forEach
            val word = columns[0].trim()
            val meaning = columns[2].trim()
            if (word.isEmpty() || meaning.isEmpty() || word.length > 120) return@forEach
            val key = lookupKey(word) to partOfSpeech(columns[1])
            grouped.getOrPut(key) { word to mutableListOf() }.second.let { if (it.size < 12 && meaning !in it) it += meaning }
        }
        require(grouped.size >= MinEntries) { "Not an Olam dataset" }
        SqlitePackWriter(destination).use { writer ->
            writer.meta(SqliteDictionary.MetaName, "Olam")
            writer.meta(SqliteDictionary.MetaWordLanguage, SqliteDictionary.English)
            writer.meta(SqliteDictionary.MetaMeaningLanguage, "mal")
            writer.meta(SqliteDictionary.MetaAttribution, "Olam · ODbL")
            var done = 0
            grouped.forEach { (key, value) ->
                writer.add(PackEntry(key.first, value.first, key.second, value.second))
                if (++done % 20_000 == 0) onProgress(done.toFloat() / grouped.size)
            }
            writer.finish()
        }
        onProgress(1f)
    }

    /** The data file is the tarball's one large member: read the first regular file. */
    private fun tsvFromTar(input: InputStream): String {
        val size = openFirstTarFile(input, "Not an Olam dataset")
        require(size <= MaxDataBytes) { "Olam data is too large" }
        return BoundedInputStream(input, size).readBytes().toString(Charsets.UTF_8)
    }

    private fun partOfSpeech(type: String): PartOfSpeech = when (type.trim().trim('{', '}')) {
        "n", "propn" -> PartOfSpeech.NOUN
        "v", "phrv" -> PartOfSpeech.VERB
        "a", "adj" -> PartOfSpeech.ADJECTIVE
        "adv" -> PartOfSpeech.ADVERB
        else -> PartOfSpeech.UNKNOWN
    }

    private const val MinEntries = 1_000
    private const val MaxDataBytes = 128L * 1024 * 1024
}

/** Moves [input], an unpacked tar, to the content of its first regular file and returns that file's size. */
internal fun openFirstTarFile(input: InputStream, otherwise: String): Long {
    val header = ByteArray(512)
    while (true) {
        var read = 0
        while (read < 512) {
            val count = input.read(header, read, 512 - read)
            if (count < 0) throw IllegalArgumentException(otherwise)
            read += count
        }
        if (header.all { it == 0.toByte() }) throw IllegalArgumentException(otherwise)
        val size = String(header, 124, 12, Charsets.US_ASCII).trim(Char(0), ' ').toLongOrNull(8) ?: 0L
        val type = header[156].toInt()
        if ((type == '0'.code || type == 0) && size > 0) return size
        var left = (size + 511) / 512 * 512
        while (left > 0) left -= input.skip(left).takeIf { it > 0 } ?: (if (input.read() < 0) left else 1)
    }
}

/** The next [left] bytes of [input]. */
internal class BoundedInputStream(private val input: InputStream, private var left: Long) : InputStream() {
    override fun read(): Int = if (left <= 0) -1 else input.read().also { if (it >= 0) left-- }

    override fun read(buffer: ByteArray, offset: Int, length: Int): Int {
        if (length == 0) return 0
        if (left <= 0) return -1
        return input.read(buffer, offset, minOf(length.toLong(), left).toInt()).also { if (it > 0) left -= it }
    }
}

/** FreeDict's freedict-database.json: each dictionary with its StarDict release (URL, size, SHA-512). */
internal object FreeDictCatalog {
    fun parse(json: String): List<FreeDictOffer> {
        val array = JSONArray(json)
        return (0 until array.length()).mapNotNull { index ->
            val item = array.optJSONObject(index) ?: return@mapNotNull null
            val name = item.optString("name").takeIf { NameRegex.matches(it) } ?: return@mapNotNull null
            val releases = item.optJSONArray("releases") ?: return@mapNotNull null
            val stardict = (0 until releases.length()).mapNotNull { releases.optJSONObject(it) }
                .firstOrNull { it.optString("platform") == "stardict" } ?: return@mapNotNull null
            val url = stardict.optString("URL").takeIf { it.startsWith(DownloadPrefix) } ?: return@mapNotNull null
            FreeDictOffer(
                name = name,
                wordLanguage = name.substringBefore('-'),
                meaningLanguage = name.substringAfter('-'),
                headwords = item.optString("headwords").toIntOrNull() ?: 0,
                sizeBytes = stardict.optString("size").toLongOrNull() ?: 0L,
                status = item.optString("status"),
                url = url,
                sha512 = stardict.optString("checksum").lowercase(),
            )
        }
    }

    const val DownloadPrefix = "https://download.freedict.org/dictionaries/"
    private val NameRegex = Regex("^[a-z]{3}-[a-z]{3}$")
}
