package com.vayana.app.distribution

import android.content.Context
import android.net.Uri
import com.google.mlkit.nl.languageid.LanguageIdentification
import com.google.mlkit.nl.languageid.LanguageIdentificationOptions
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import com.vayana.core.wear.CompanionLink
import com.vayana.core.wear.companionConnection
import com.vayana.feature.library.QuoteLanguageIdentifier
import com.vayana.feature.notes.PhotoTextRecognizer
import dagger.Module
import dagger.Provides
import dagger.hilt.InstallIn
import dagger.hilt.android.qualifiers.ApplicationContext
import dagger.hilt.components.SingletonComponent
import javax.inject.Singleton
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlinx.coroutines.suspendCancellableCoroutine

/** The play build: Google Play services for the watch link, ML Kit for photo text and quote languages. */
@Module
@InstallIn(SingletonComponent::class)
object PlayServicesModule {
    @Provides
    fun companionLink(@ApplicationContext context: Context): CompanionLink =
        CompanionLink { capability -> companionConnection(context, capability) }

    @Provides
    fun photoTextRecognizer(@ApplicationContext context: Context): PhotoTextRecognizer = PhotoTextRecognizer { uri: Uri ->
        val recognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
        try {
            val image = InputImage.fromFilePath(context, uri)
            suspendCancellableCoroutine { continuation ->
                recognizer.process(image).addOnSuccessListener { result ->
                    if (continuation.isActive) continuation.resume(result.text)
                }.addOnFailureListener { error -> if (continuation.isActive) continuation.resumeWithException(error) }
            }
        } finally { recognizer.close() }
    }

    @Provides
    @Singleton
    fun quoteLanguageIdentifier(): QuoteLanguageIdentifier {
        val identifier by lazy {
            LanguageIdentification.getClient(
                LanguageIdentificationOptions.Builder().setConfidenceThreshold(LanguageConfidenceThreshold).build(),
            )
        }
        return QuoteLanguageIdentifier { text ->
            suspendCancellableCoroutine { continuation ->
                identifier.identifyLanguage(text)
                    .addOnSuccessListener { language -> if (continuation.isActive) continuation.resume(language) }
                    .addOnFailureListener { if (continuation.isActive) continuation.resume(null) }
            }
        }
    }

    private const val LanguageConfidenceThreshold = 0.5f
}
