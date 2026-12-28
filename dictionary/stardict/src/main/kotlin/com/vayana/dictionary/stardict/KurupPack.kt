package com.vayana.dictionary.stardict

import com.vayana.dictionary.api.PartOfSpeech
import java.io.File
import java.io.Reader
import java.util.zip.GZIPInputStream

/**
 * E.K. Kurup's English–Malayalam thesaurus (CC BY-SA 4.0): olam.in's ekkurup.tar.gz, one YAML file of about 43 MB
 * that is read line by line. A word has parts of speech, each with its senses (the usual one first) as a list of
 * English words (`en`) and one of Malayalam words (`ml`). A sense becomes one definition: two of the English words,
 * which say what sense it is, and the first Malayalam ones.
 */
internal object KurupPack {
    fun build(archive: File, destination: File, onProgress: (Float) -> Unit) {
        val grouped = GZIPInputStream(archive.inputStream().buffered()).use { input ->
            val size = openFirstTarFile(input, "Not E.K. Kurup's dictionary")
            require(size <= MaxDataBytes) { "E.K. Kurup's dictionary is too large" }
            read(BoundedInputStream(input, size).reader(Charsets.UTF_8)) { onProgress(it.toFloat() / size * ReadShare) }
        }
        require(grouped.size >= MinEntries) { "Not E.K. Kurup's dictionary" }
        SqlitePackWriter(destination).use { writer ->
            writer.meta(SqliteDictionary.MetaName, "E.K. Kurup")
            writer.meta(SqliteDictionary.MetaWordLanguage, SqliteDictionary.English)
            writer.meta(SqliteDictionary.MetaMeaningLanguage, "mal")
            writer.meta(SqliteDictionary.MetaAttribution, "E.K. Kurup · CC BY-SA 4.0")
            grouped.forEachIndexed { index, entry ->
                writer.add(entry)
                if (index % 5_000 == 0) onProgress(ReadShare + (1f - ReadShare) * index / grouped.size)
            }
            writer.finish()
        }
        onProgress(1f)
    }

    /** The entries of the YAML file, one for each part of speech of a word, in the file's order. */
    fun read(yaml: Reader, onRead: (chars: Long) -> Unit = {}): List<PackEntry> {
        val grouped = LinkedHashMap<Pair<String, PartOfSpeech>, Pair<String, MutableList<String>>>()
        var word = ""
        var part = PartOfSpeech.UNKNOWN
        var english = emptyList<List<String>>()
        var chars = 0L
        var lines = 0
        yaml.buffered().forEachLine { line ->
            chars += line.length + 1
            if (++lines % 5_000 == 0) onRead(chars)
            when {
                // bank-1 and bank-2 are two words with one spelling.
                line.startsWith(Head) -> word = scalar(line.substring(Head.length).trim()).replace(Homonym, "")
                line.startsWith(Pos) -> part = partOfSpeech(line.substring(Pos.length))
                line.startsWith(English) -> english = lists(line.substring(English.length))
                line.startsWith(Malayalam) -> lists(line.substring(Malayalam.length)).forEachIndexed { index, group ->
                    val meanings = group.map(::tidy).filter { it.length > 1 && it.any(::isMalayalam) && Markup !in it }.distinct().take(MaxWords)
                    if (word.isEmpty() || word.length > 120 || meanings.isEmpty()) return@forEachIndexed
                    val hint = english.getOrNull(index).orEmpty().map(::tidy)
                        .filter { it.isNotEmpty() && Markup !in it && '(' !in it && !it.equals(word, ignoreCase = true) }.take(2)
                    val definition = (if (hint.isEmpty()) "" else "(${hint.joinToString()}) ") + meanings.joinToString()
                    grouped.getOrPut(lookupKey(word) to part) { word to mutableListOf() }.second.let { if (definition !in it) it += definition }
                }
            }
        }
        return grouped.map { (key, value) -> PackEntry(key.first, value.first, key.second, value.second) }
    }

    /** `[[a, 'b, c'], [d]]`: the only kind of YAML list the file has. */
    fun lists(text: String): List<List<String>> {
        val result = mutableListOf<List<String>>()
        var group: MutableList<String>? = null
        var depth = 0
        var at = 0
        while (at < text.length) {
            when (val char = text[at]) {
                '[' -> { if (++depth == 2) group = mutableListOf(); at++ }
                ']' -> { if (depth-- == 2) result += group.orEmpty(); at++ }
                ',', ' ' -> at++
                '\'', '"' -> {
                    var end = at + 1
                    while (end < text.length && (text[end] != char || (char == '\'' && text.getOrNull(end + 1) == char))) {
                        end += if (text[end] == '\\' && char == '"' || text[end] == char) 2 else 1
                    }
                    group?.add(scalar(text.substring(at, minOf(end + 1, text.length))))
                    at = end + 1
                }
                else -> {
                    var end = at
                    while (end < text.length && text[end] !in "[],") end++
                    group?.add(text.substring(at, end).trim())
                    at = end
                }
            }
        }
        return result
    }

    private fun scalar(text: String): String = when {
        text.length < 2 -> text
        text.first() == '\'' && text.last() == '\'' -> text.substring(1, text.length - 1).replace("''", "'")
        text.first() == '"' && text.last() == '"' -> text.substring(1, text.length - 1).replace(Escape) { match ->
            val code = match.groupValues[1]
            if (code.length > 1) code.drop(1).toInt(16).let { String(Character.toChars(it)) } else code
        }
        else -> text
    }

    private fun tidy(text: String): String = text.replace(Spaces, " ").trim(' ', ',', ';', '.')

    private fun isMalayalam(char: Char): Boolean = char in '\u0D00'..'\u0D7F'

    private fun partOfSpeech(text: String): PartOfSpeech = when (scalar(text.trim()).substringBefore(',')) {
        "noun" -> PartOfSpeech.NOUN
        "verb", "phrasal verb" -> PartOfSpeech.VERB
        "adjective" -> PartOfSpeech.ADJECTIVE
        "adverb" -> PartOfSpeech.ADVERB
        else -> PartOfSpeech.UNKNOWN
    }

    private const val Head = "- head: "
    private const val Pos = "    - pos: "
    private const val English = "      en: "
    private const val Malayalam = "      ml: "
    /** `{poser-2}`: a reference to another word that was left in the file. */
    private const val Markup = '{'
    private const val MaxWords = 10
    private const val MinEntries = 1_000
    private const val MaxDataBytes = 128L * 1024 * 1024
    private const val ReadShare = 0.8f
    private val Homonym = Regex("-\\d+$")
    private val Spaces = Regex("\\s+")
    private val Escape = Regex("""\\(x[0-9A-Fa-f]{2}|u[0-9A-Fa-f]{4}|U[0-9A-Fa-f]{8}|.)""")
}
