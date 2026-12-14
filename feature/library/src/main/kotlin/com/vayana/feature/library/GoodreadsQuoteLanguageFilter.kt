package com.vayana.feature.library

import com.vayana.core.common.ParsedQuote
import com.vayana.core.common.quoteMatchKey
import java.util.Locale
import java.util.concurrent.atomic.AtomicInteger

/**
 * Names the language of a quote as a BCP 47 tag (`en`, `ml`), or null/`und` when unsure. The play build asks ML Kit;
 * the foss build uses [ScriptLanguageIdentifier].
 */
fun interface QuoteLanguageIdentifier {
    suspend fun identify(text: String): String?
}

/** Languages detected in this exact batch; undetermined quotes are never eligible for import. */
data class GoodreadsQuoteLanguages(
    val quotesByLanguage: Map<String, List<ParsedQuote>>,
    val undeterminedCount: Int,
) {
    val defaultLanguageTag: String?
        get() = "en".takeIf { it in quotesByLanguage }
            ?: quotesByLanguage.maxByOrNull { it.value.size }?.key

    fun quotesFor(languageTag: String?): List<ParsedQuote> = quotesByLanguage[languageTag].orEmpty()
}

internal suspend fun detectGoodreadsQuoteLanguages(
    quotes: List<ParsedQuote>,
    onProgress: (GoodreadsQuoteProgress) -> Unit = {},
    identifyLanguage: suspend (String) -> String?,
): GoodreadsQuoteLanguages {
    val unique = quotes.filter { hasGoodreadsQuoteMinimumLength(it.quoteText) }
        .distinctBy { quoteMatchKey(it.quoteText) }
    val processed = AtomicInteger()
    val languages = classifyGoodreadsQuotes(unique.map { it.quoteText }) { text ->
        val tag = identifyLanguage(text)?.trim()?.lowercase(Locale.ROOT)?.substringBefore('-')
            ?.takeUnless { it.isBlank() || it == "und" }
        onProgress(GoodreadsQuoteProgress(processed.incrementAndGet(), unique.size))
        tag
    }
    val grouped = linkedMapOf<String, MutableList<ParsedQuote>>()
    unique.zip(languages).forEach { (quote, tag) ->
        if (tag != null) grouped.getOrPut(tag) { mutableListOf() }.add(quote)
    }
    return GoodreadsQuoteLanguages(grouped, languages.count { it == null })
}
