package com.vayana.app.distribution

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.ImageDecoder
import android.graphics.Matrix
import android.media.ExifInterface
import android.net.Uri
import android.os.Build
import com.vayana.feature.notes.PhotoTextRecognizer
import com.vayana.format.ocr.BookRecognition
import com.vayana.format.ocr.OcrModel
import com.vayana.format.ocr.PageRecognizer
import dagger.hilt.android.qualifiers.ApplicationContext
import java.io.IOException
import java.util.Locale
import javax.inject.Inject
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/**
 * Photo highlights: Tesseract, the engine scanned PDFs use too, so no build ships a second one. It reads English and
 * the app's own language when that is written in Latin script ([photoModels]); each model is the same tessdata_fast
 * file scanned PDFs use, downloaded and checked against its SHA-256 the first time.
 */
class TesseractPhotoTextRecognizer @Inject constructor(
    @param:ApplicationContext private val context: Context,
) : PhotoTextRecognizer {
    override suspend fun recognize(uri: Uri): String = withContext(Dispatchers.IO) {
        val models = BookRecognition.models(context)
        models.download(OcrModel.EnglishFast)
        // Without the app's own language a photo is still read, only with fewer accents.
        val wanted = photoModels(Locale.getDefault().language)
            .filter { it == OcrModel.EnglishFast || runCatching { models.download(it) }.isSuccess }
        val bitmap = decode(uri)
        try {
            PageRecognizer(models.dataPath, wanted.joinToString("+") { it.language }).use { recognizer ->
                recognizer.recognize(bitmap, pointsPerPixel = 1f).lines
                    .joinToString("\n") { line -> line.joinToString(" ") { it.text } }
            }
        } finally {
            bitmap.recycle()
        }
    }

    /** The photo upright, in memory Tesseract can read, at most [MaxSide]. */
    private fun decode(uri: Uri): Bitmap =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) decodeWithImageDecoder(uri) else decodeBeforeAndroid9(uri)

    /** Android 8 has no ImageDecoder: the size and the EXIF rotation are applied here. */
    private fun decodeBeforeAndroid9(uri: Uri): Bitmap {
        fun <T> read(block: (java.io.InputStream) -> T): T =
            (context.contentResolver.openInputStream(uri) ?: throw IOException("The photo could not be opened")).use(block)
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        read { BitmapFactory.decodeStream(it, null, bounds) }
        val options = BitmapFactory.Options().apply {
            inSampleSize = photoSampleSize(maxOf(bounds.outWidth, bounds.outHeight), MaxSide)
            inPreferredConfig = Bitmap.Config.ARGB_8888
        }
        val decoded = read { BitmapFactory.decodeStream(it, null, options) } ?: throw IOException("The photo could not be read")
        // Not every image has EXIF data, and one without it is upright.
        val orientation = runCatching {
            read { ExifInterface(it).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL) }
        }.getOrDefault(ExifInterface.ORIENTATION_NORMAL)
        val degrees = when (orientation) {
            ExifInterface.ORIENTATION_ROTATE_90 -> 90f
            ExifInterface.ORIENTATION_ROTATE_180 -> 180f
            ExifInterface.ORIENTATION_ROTATE_270 -> 270f
            else -> return decoded
        }
        val turned = Bitmap.createBitmap(decoded, 0, 0, decoded.width, decoded.height, Matrix().apply { postRotate(degrees) }, true)
        return turned.also { if (it !== decoded) decoded.recycle() }
    }

    @androidx.annotation.RequiresApi(Build.VERSION_CODES.P)
    private fun decodeWithImageDecoder(uri: Uri): Bitmap {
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
        /** Enough for a page photo's body text; a 50 MP original would need ~200 MB as a bitmap. */
        const val MaxSide = 3000
    }
}

private val LatinModels = setOf(
    OcrModel.FrenchFast, OcrModel.GermanFast, OcrModel.SpanishFast, OcrModel.PortugueseFast, OcrModel.ItalianFast,
)

/** English, after the app's [language] when a model reads it in Latin script: the first one leads in Tesseract. */
internal fun photoModels(language: String): List<OcrModel> =
    listOfNotNull(OcrModel.forLanguage(language)?.takeIf { it in LatinModels }, OcrModel.EnglishFast)

/** The power of two that brings [longest] to at most [maxSide]. */
internal fun photoSampleSize(longest: Int, maxSide: Int): Int {
    var sample = 1
    while (longest / sample > maxSide) sample *= 2
    return sample
}
