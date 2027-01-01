package com.vayana.feature.library

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

class ScriptLanguageIdentifierTest {
    private fun guess(text: String) = ScriptLanguageIdentifier.guess(text)

    @Test
    fun namesNonLatinTextByItsScript() {
        assertEquals("ml", guess("ഇത് മലയാളത്തിലുള്ള ഒരു ഉദ്ധരണിയാണ്."))
        assertEquals("ta", guess("கற்றது கைம்மண் அளவு, கல்லாதது உலகளவு."))
        assertEquals("hi", guess("जहाँ चाह वहाँ राह।"))
        assertEquals("ru", guess("Все счастливые семьи похожи друг на друга."))
    }

    @Test
    fun namesLatinTextByItsCommonWords() {
        assertEquals("en", guess("It is a truth universally acknowledged, that a single man in possession of a good fortune, must be in want of a wife."))
        assertEquals("es", guess("En un lugar de la Mancha, de cuyo nombre no quiero acordarme, no ha mucho tiempo que vivía un hidalgo."))
        assertEquals("fr", guess("Il faut cultiver notre jardin, et c'est ce que nous faisons dans la vie."))
        assertEquals("de", guess("Ich denke, also bin ich, und das ist nicht immer leicht für den Menschen."))
        assertEquals("pt", guess("Tudo vale a pena se a alma não é pequena, e isso é para sempre com você."))
        assertEquals("it", guess("Nel mezzo del cammin di nostra vita mi ritrovai per una selva oscura, che la diritta via era smarrita."))
    }

    @Test
    fun leavesUncertainTextUndetermined() {
        assertNull(guess(""))
        assertNull(guess("12345 !!! ..."))
        assertNull(guess("Supercalifragilisticexpialidocious"))
        // Latin, but too few common words to tell the language.
        assertNull(guess("Carpe diem, quam minimum credula postero."))
    }
}
