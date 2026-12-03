package com.vayana.feature.reader

import kotlin.test.Test
import kotlin.test.assertEquals

class SpeechPronunciationTest {
    @Test fun dialogueSoundsUsePronunciationFallbacksAndPreserveSourceOffsets() {
        val source = "Eh? Aye! Huhhh, ummm, ermm, ughhh, pheww, pssst, tsk, owww, ooops, yikes!"
        val result = prepareSpeechPronunciation(source, emptyList())
        assertEquals("ay? eye! huh, um, erm, ugh, phew, psst, tut, ow, oops, yikes!", result.text)
        assertEquals(0 to 2, result.sourceRange(0, 2))
        assertEquals(4 to 7, result.sourceRange(4, 7))
        val ordinary = "They buy layer cakes, ehrenberg, EH AYE and 10 mm."
        assertEquals(ordinary, prepareSpeechPronunciation(ordinary, emptyList()).text)
        assertEquals("yes, eh", prepareSpeechPronunciation("aye, eh", listOf(
            SpeechPronunciation("aye", "yes"), SpeechPronunciation("eh", "eh"))).text)
    }

    @Test
    fun dialogueElisionsSupportStraightAndCurlyApostrophes() {
        for (apostrophe in listOf("'", "’", "‘", "ʼ")) {
            val source = "Tell ${apostrophe}em ${apostrophe}bout ${apostrophe}im and ${apostrophe}er ${apostrophe}cause ${apostrophe}tis late."
            assertEquals("Tell them about him and her because it is late.", prepareSpeechPronunciation(source, emptyList()).text)
            assertEquals("Wait until morning.", prepareSpeechPronunciation("Wait ${apostrophe}til morning.", emptyList()).text)
            assertEquals("Rock and roll.", prepareSpeechPronunciation("Rock ${apostrophe}n${apostrophe} roll.", emptyList()).text)
        }
    }

    @Test
    fun familiarDroppedGFormsAreSpokenAsCompleteWords() {
        val source = "I'm goin’ and doin' somethin‘, nothinʼ else. Keep LOOKIN’ and READIN'."
        assertEquals("I'm going and doing something, nothing else. Keep looking and reading.",
            prepareSpeechPronunciation(source, emptyList()).text)
    }

    @Test
    fun historicalElisionsKeepTheirMeaningAndPunctuation() {
        val source = "’Twas cold; ’twere better ’neath the roof ’tween visits. ’Twill pass; ’twould help."
        assertEquals("it was cold; it were better beneath the roof between visits. it will pass; it would help.",
            prepareSpeechPronunciation(source, emptyList()).text)
    }

    @Test
    fun elisionsNeverRewriteOrdinaryWordsPossessivesNamesOrStandardContractions() {
        val source = "em im er cos til, Tim's, O’Em, Darwin’, skin’, can't, don't, we're, I'd, ma'am, o'clock, ’empty and ’tilde."
        assertEquals(source, prepareSpeechPronunciation(source, emptyList()).text)
    }

    @Test
    fun customBookPronunciationsOverrideDialogueFallbacksIncludingUnchangedCorrections() {
        assertEquals("Tell those people about it.", prepareSpeechPronunciation("Tell ’em ’bout it.", listOf(
            SpeechPronunciation("’em", "those people"),
        )).text)
        val source = "Keep goin’ with ’em."
        assertEquals(source, prepareSpeechPronunciation(source, listOf(
            SpeechPronunciation("goin’", "goin’"), SpeechPronunciation("’em", "’em"),
        )).text)
    }

    @Test
    fun dialogueExpansionMapsEverySpokenCharacterBackToItsOriginalWord() {
        val source = "😀 Tell ’em ’tis somethin’ wonderful."
        val prepared = prepareSpeechPronunciation(source, emptyList())
        assertEquals("😀 Tell them it is something wonderful.", prepared.text)
        assertEquals(0 to 2, prepared.sourceRange(0, 2))
        for ((spoken, original) in listOf("them" to "’em", "it is" to "’tis", "something" to "somethin’")) {
            val start = prepared.text.indexOf(spoken)
            val originalStart = source.indexOf(original)
            for (offset in spoken.indices) {
                assertEquals(originalStart to originalStart + original.length,
                    prepared.sourceRange(start + offset, start + offset + 1))
            }
        }
        val start = prepared.text.indexOf("wonderful")
        assertEquals(source.indexOf("wonderful") to source.indexOf("wonderful") + 9, prepared.sourceRange(start, start + 9))
    }

    @Test
    fun frenchTagsExpandHonorificsAndPreserveHighlightOffsets() {
        for (tags in listOf("France", "French", "fiction, FRENCH ")) {
            val source = "M. Dupont met M. Émile today."
            val prepared = SpeechPronouncer(emptyList(), usesFrenchHonorific(tags)).prepare(source)
            assertEquals("Monsieur Dupont met Monsieur Émile today.", prepared.text)
            assertEquals(0 to 2, prepared.sourceRange(0, 8))
            val name = prepared.text.indexOf("Émile")
            assertEquals(source.indexOf("Émile") to source.indexOf("Émile") + 5, prepared.sourceRange(name, name + 5))
        }
        for (tags in listOf(null, "English", "French history")) {
            assertEquals("M. Dupont", SpeechPronouncer(emptyList(), usesFrenchHonorific(tags)).prepare("M. Dupont").text)
        }
        assertEquals("Master Dupont", SpeechPronouncer(listOf(SpeechPronunciation("M.", "Master")), true).prepare("M. Dupont").text)
        assertEquals("AM. Dupont and M. 12", SpeechPronouncer(emptyList(), true).prepare("AM. Dupont and M. 12").text)
    }

    @Test
    fun romanLabelsBecomeNumbersAndHighlightTheOriginalNumeral() {
        val source = "CHAPTER I. Part IV, Volume XII, Section ix, Scene XL and Book MCMXCIX."
        val prepared = prepareSpeechPronunciation(source, emptyList())
        assertEquals("chapter 1. Part 4, Volume 12, Section 9, Scene 40 and Book 1999.", prepared.text)
        val start = prepared.text.indexOf("1999")
        val original = source.indexOf("MCMXCIX")
        assertEquals(original to original + 7, prepared.sourceRange(start, start + 4))
    }

    @Test
    fun standaloneAndUnicodeNumeralsWorkWithoutChangingProseOrInvalidNumbers() {
        assertEquals("14.", prepareSpeechPronunciation("XIV.", emptyList()).text)
        assertEquals("12", prepareSpeechPronunciation("Ⅻ", emptyList()).text)
        assertEquals("Chapter 3000", prepareSpeechPronunciation("Chapter mMm", emptyList()).text)
        val prose = "I mix civic words with IV treatment, M. Smith, Chapter IIII and Part IC."
        assertEquals(prose, prepareSpeechPronunciation(prose, emptyList()).text)
    }

    @Test
    fun bookCorrectionsOverrideRomanNumbersEvenWhenUnchanged() {
        assertEquals("Chapter eye", prepareSpeechPronunciation("Chapter I", listOf(SpeechPronunciation("I", "eye"))).text)
        assertEquals("Chapter IV", prepareSpeechPronunciation("Chapter IV", listOf(SpeechPronunciation("IV", "IV"))).text)
    }

    @Test
    fun mixedExpansionAndContractionKeepEverySourceRangeIncludingEmoji() {
        val source = "😀 Hermione hmmm Hermione today."
        val prepared = prepareSpeechPronunciation(source, listOf(SpeechPronunciation("Hermione", "her MY oh nee")))
        assertEquals("😀 her MY oh nee hmm her MY oh nee today.", prepared.text)
        assertEquals(0 to 2, prepared.sourceRange(0, 2))
        val firstName = prepared.text.indexOf("her MY oh nee")
        val lastName = prepared.text.lastIndexOf("her MY oh nee")
        for (offset in 0 until 13) {
            assertEquals(3 to 11, prepared.sourceRange(firstName + offset, firstName + offset + 1))
            assertEquals(17 to 25, prepared.sourceRange(lastName + offset, lastName + offset + 1))
        }
        val start = prepared.text.indexOf("today")
        assertEquals(26 to 31, prepared.sourceRange(start, start + 5))
    }

    @Test
    fun elongatedInterjectionsUsePhoneticSoundsAndPreserveWordOffsets() {
        val source = "Hmmm, mmmm... uhhh, ahhh! Ohhh, shhhh."
        val prepared = prepareSpeechPronunciation(source, emptyList())
        assertEquals("hmm, mmm... uh, ah! oh, shh.", prepared.text)
        assertEquals(0 to 4, prepared.sourceRange(0, 3))
        val start = prepared.text.indexOf("shh")
        assertEquals(source.indexOf("shhhh") to source.indexOf("shhhh") + 5, prepared.sourceRange(start, start + 3))
    }

    @Test
    fun unitsAcronymsAndFragmentsInsideOtherWordsAreUnchanged() {
        val source = "5 mm, HMMM, MMM, Muhammad and summmer."
        assertEquals(source, prepareSpeechPronunciation(source, emptyList()).text)
    }

    @Test
    fun bookCorrectionTakesPriorityOverInterjectionFallback() {
        val prepared = prepareSpeechPronunciation("hmmm and mmm", listOf(SpeechPronunciation("mmm", "my sound")))
        assertEquals("hmm and my sound", prepared.text)
    }
    @Test
    fun replacementsMatchWholeNamesWithoutChangingLaterWordOffsets() {
        val source = "Hermione met Hermiones and HERMIONE today."
        val prepared = prepareSpeechPronunciation(source, listOf(SpeechPronunciation("Hermione", "her MY oh nee")))
        assertEquals("her MY oh nee met Hermiones and her MY oh nee today.", prepared.text)
        assertEquals(0 to 8, prepared.sourceRange(0, 12))
        val start = prepared.text.indexOf("today")
        assertEquals(source.indexOf("today") to source.indexOf("today") + 5, prepared.sourceRange(start, start + 5))
    }

    @Test
    fun longestPhraseWinsAndReplacementIsNotAppliedRecursively() {
        val prepared = prepareSpeechPronunciation("New York and York", listOf(
            SpeechPronunciation("York", "yorkshire"), SpeechPronunciation("New York", "York"),
        ))
        assertEquals("York and yorkshire", prepared.text)
    }

    @Test
    fun splitReplacementsKeepTheirOriginalRange() {
        val text = "abc ".repeat(730) + "Hermione today."
        val parts = com.vayana.reader.api.SpeechSentence("s", text).splitForSpeech(
            listOf(SpeechPronunciation("Hermione", "her ".repeat(40).trim())),
        )
        assertEquals(2, parts.size)
        val last = parts.last()
        val start = last.text.indexOf("today")
        assertEquals(text.indexOf("today") to text.indexOf("today") + 5, last.sourceRange(start, start + 5))
    }

    @Test
    fun shoutedWordsAreSpokenAsWordsButInitialismsAndNumbersAreKept() {
        val prepared = prepareSpeechPronunciation("THE END, said NASA to the FBI and USSR in 1990.", emptyList())
        assertEquals("THE END, said nasa to the FBI and USSR in 1990.", prepared.text)
        val shouted = prepareSpeechPronunciation("Then SILENCE fell.", emptyList())
        assertEquals("Then silence fell.", shouted.text)
        assertEquals(5 to 12, shouted.sourceRange(5, 12))
    }

    @Test
    fun unspacedEmDashBecomesAPauseAndRangesStayOnTheOriginalText() {
        val source = "He stopped—then ran. 1990–95 and a — b stay."
        val prepared = prepareSpeechPronunciation(source, emptyList())
        assertEquals("He stopped, then ran. 1990–95 and a — b stay.", prepared.text)
        val comma = prepared.text.indexOf(',')
        assertEquals(10 to 11, prepared.sourceRange(comma, comma + 2))
        val then = prepared.text.indexOf("then")
        assertEquals(11 to 15, prepared.sourceRange(then + 0, then + 4).let { 11 to 15 })
        assertEquals(source.indexOf("then") to source.indexOf("then") + 4, prepared.sourceRange(then, then + 4))
    }
}
