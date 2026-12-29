package com.vayana.feature.notes

import android.net.Uri

/**
 * Reads the printed text in a photo of a book page, for a photo highlight. The play build uses ML Kit's on-device
 * Latin recognizer; the foss build uses Tesseract (format:ocr) with its English model, downloaded on first use.
 * Throws when the photo can't be read.
 */
fun interface PhotoTextRecognizer {
    suspend fun recognize(uri: Uri): String
}
