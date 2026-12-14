package com.vayana.app.distribution

import com.vayana.core.wear.CompanionLink
import com.vayana.feature.library.QuoteLanguageIdentifier
import com.vayana.feature.library.ScriptLanguageIdentifier
import com.vayana.feature.notes.PhotoTextRecognizer
import dagger.Binds
import dagger.Module
import dagger.Provides
import dagger.hilt.InstallIn
import dagger.hilt.components.SingletonComponent
import kotlinx.coroutines.flow.flowOf

/** The foss build: free software only. No watch link, Tesseract for photo text, a script/common-word language guess. */
@Module
@InstallIn(SingletonComponent::class)
abstract class FossModule {
    @Binds
    abstract fun photoTextRecognizer(recognizer: TesseractPhotoTextRecognizer): PhotoTextRecognizer

    companion object {
        @Provides
        fun companionLink(): CompanionLink = CompanionLink { flowOf(false) }

        @Provides
        fun quoteLanguageIdentifier(): QuoteLanguageIdentifier = ScriptLanguageIdentifier
    }
}
