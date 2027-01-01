package com.vayana.app.distribution

import com.vayana.format.ocr.OcrModel
import kotlin.test.Test
import kotlin.test.assertEquals

class PhotoTextTest {
    @Test fun `a Latin-script app language is read together with English`() {
        assertEquals(listOf(OcrModel.FrenchFast, OcrModel.EnglishFast), photoModels("fr"))
        assertEquals(listOf(OcrModel.GermanFast, OcrModel.EnglishFast), photoModels("de"))
    }

    @Test fun `other languages use English alone`() {
        for (language in listOf("en", "ml", "hi", "ru", "ja", "")) {
            assertEquals(listOf(OcrModel.EnglishFast), photoModels(language), language)
        }
    }

    @Test fun `a large photo is halved until it fits`() {
        assertEquals(1, photoSampleSize(3000, 3000))
        assertEquals(2, photoSampleSize(4000, 3000))
        assertEquals(4, photoSampleSize(8000, 3000))
        assertEquals(1, photoSampleSize(-1, 3000))
    }
}
