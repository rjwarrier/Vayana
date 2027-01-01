package com.vayana.feature.notes

import android.net.Uri

/**
 * Reads the printed text in a photo of a book page, for a photo highlight. The app uses Tesseract
 * (format:ocr) with models for English and the app's own Latin-script language, downloaded on first use.
 * Throws when the photo can't be read.
 */
fun interface PhotoTextRecognizer {
    suspend fun recognize(uri: Uri): String
}
