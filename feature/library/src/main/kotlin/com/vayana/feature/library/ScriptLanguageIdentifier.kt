package com.vayana.feature.library

import java.lang.Character.UnicodeScript
import java.util.Locale

/**
 * A small language guess for Goodreads quotes with no model and no network, for builds without ML Kit (foss).
 *
 * Text written mostly in one non-Latin script is named by its script (Malayalam is `ml`, Cyrillic is `ru`, Devanagari
 * `hi`). Latin text is named by its common words: the language whose short function words ("the", "que", "und") make
 * up a clear share of the quote wins. Anything less certain is null, and the quote is left out of the import, as an
 * undetermined quote is with ML Kit.
 */
object ScriptLanguageIdentifier : QuoteLanguageIdentifier {
    override suspend fun identify(text: String): String? = guess(text)

    fun guess(text: String): String? {
        val counts = HashMap<UnicodeScript, Int>()
        var letters = 0
        var index = 0
        while (index < text.length) {
            val codePoint = text.codePointAt(index)
            index += Character.charCount(codePoint)
            if (!Character.isLetter(codePoint)) continue
            letters++
            val script = UnicodeScript.of(codePoint)
            counts[script] = (counts[script] ?: 0) + 1
        }
        if (letters == 0) return null
        val (script, count) = counts.maxBy { it.value }
        if (count * 2 <= letters) return null
        if (script != UnicodeScript.LATIN) return ScriptLanguages[script]
        return latinLanguage(text)
    }

    private fun latinLanguage(text: String): String? {
        val words = text.lowercase(Locale.ROOT).split(NonLetters).filter { it.isNotEmpty() }
        if (words.isEmpty()) return null
        val scores = CommonWords.mapValues { (_, common) -> words.count { it in common } }
        val ranked = scores.entries.sortedByDescending { it.value }
        val best = ranked[0]
        val runnerUp = ranked.getOrNull(1)?.value ?: 0
        // At least two common words, a clear lead over the next language, and a real share of a short quote.
        if (best.value < 2 || best.value <= runnerUp || best.value * 8 < words.size) return null
        return best.key
    }

    private val NonLetters = Regex("[^\\p{L}']+")

    private val ScriptLanguages = mapOf(
        UnicodeScript.MALAYALAM to "ml",
        UnicodeScript.TAMIL to "ta",
        UnicodeScript.DEVANAGARI to "hi",
        UnicodeScript.BENGALI to "bn",
        UnicodeScript.GUJARATI to "gu",
        UnicodeScript.GURMUKHI to "pa",
        UnicodeScript.KANNADA to "kn",
        UnicodeScript.TELUGU to "te",
        UnicodeScript.ORIYA to "or",
        UnicodeScript.SINHALA to "si",
        UnicodeScript.CYRILLIC to "ru",
        UnicodeScript.GREEK to "el",
        UnicodeScript.ARABIC to "ar",
        UnicodeScript.HEBREW to "he",
        UnicodeScript.THAI to "th",
        UnicodeScript.HANGUL to "ko",
        UnicodeScript.HIRAGANA to "ja",
        UnicodeScript.KATAKANA to "ja",
        UnicodeScript.HAN to "zh",
        UnicodeScript.ARMENIAN to "hy",
        UnicodeScript.GEORGIAN to "ka",
    )

    /**
     * Each language's most frequent short words. A word shared by several languages ("de", "la") counts for each of
     * them alike, so only the words they don't share decide between them.
     */
    private val CommonWords: Map<String, Set<String>> = mapOf(
        "en" to "the and of to a in is that it you was for with as his he be not this are but have they at by from or one all we she her what their will my which there if so me an do can when your".split(' ').toSet(),
        "es" to "de la que el en y a los se del las un por con no una su para es al lo como más pero sus le ya o muy sin sobre también me hasta hay donde quien desde todo nos durante uno ni contra ese eso mi porque yo".split(' ').toSet(),
        "pt" to "de a o que e do da em um para é com não uma os no se na por mais as dos como mas foi ao ele das tem à seu sua ou ser quando muito há nos já está eu também só pelo pela até isso ela entre era depois sem mesmo aos você".split(' ').toSet(),
        "fr" to "de la le et les des en un du une que est pour qui dans a par plus pas au sur ne se ce il sont avec ou son mais comme on tout nous vous je elle cette ont aux fait était ses leur bien très".split(' ').toSet(),
        "de" to "der die und in den von zu das mit sich des auf für ist im dem nicht ein eine als auch es an werden aus er hat dass sie nach wird bei einer um am sind noch wie einem über einen so zum war haben nur oder aber vor zur bis mehr ich".split(' ').toSet(),
        "it" to "di e il la che in a per un è non una con del da i si le sono della al lo come ma più anche ci questo io ho mi tutto quando perché gli alla nel nella dei delle era ha suo sua".split(' ').toSet(),
        "nl" to "de en van het een in is dat op te zijn met voor niet aan er die maar ook als je wat bij hij zij nog wel naar dan geen ik om kan of".split(' ').toSet(),
    )
}
