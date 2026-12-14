package com.vayana.app.distribution

import android.content.Context
import android.graphics.Bitmap
import android.graphics.ImageDecoder
import android.net.Uri
import com.vayana.feature.notes.PhotoTextRecognizer
import com.vayana.format.ocr.BookRecognition
import com.vayana.format.ocr.OcrModel
import com.vayana.format.ocr.PageRecognizer
import dagger.hilt.android.qualifiers.ApplicationContext
import javax.inject.Inject
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/**
 * Photo highlights in the foss build: Tesseract with its English model (the same tessdata_fast file scanned PDFs use,
 * downloaded and checked against its SHA-256 the first time), in place of ML Kit's Latin recognizer.
 */
class TesseractPhotoTextRecognizer @Inject constructor(
    @param:ApplicationContext private val context: Context,
) : PhotoTextRecognizer {
    override suspend fun recognize(uri: Uri): String = withContext(Dispatchers.IO) {
        val models = BookRecognition.models(context)
        models.download(Model)
        val bitmap = decode(uri)
        try {
            PageRecognizer(models.dataPath, Model.language).use { recognizer ->
                recognizer.recognize(bitmap, pointsPerPixel = 1f).lines
                    .joinToString("\n") { line -> line.joinToString(" ") { it.text } }
            }
        } finally {
            bitmap.recycle()
        }
    }

    /** The photo upright (ImageDecoder applies its EXIF rotation), in memory Tesseract can read, at most [MaxSide]. */
    private fun decode(uri: Uri): Bitmap {
        val decoded = ImageDecoder.decodeBitmap(ImageDecoder.createSource(context.contentResolver, uri)) { decoder, info, _ ->
            decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
            val longest = maxOf(info.size.width, info.size.height)
            if (longest > MaxSide) {
                val scale = MaxSide.toFloat() / longest
                decoder.setTargetSize((info.size.width * scale).toInt().coerceAtLeast(1), (info.size.height * scale).toInt().coerceAtLeast(1))
            }
        }
        if (decoded.config == Bitmap.Config.ARGB_8888) return decoded
        return decoded.copy(Bitmap.Config.ARGB_8888, false).also { decoded.recycle() }
    }

    private companion object {
        val Model = OcrModel.EnglishFast

        /** Enough for a page photo's body text; a 50 MP original would need ~200 MB as a bitmap. */
        const val MaxSide = 3000
    }
}
