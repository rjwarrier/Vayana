package com.vayana.core.designsystem

import androidx.compose.material3.Typography
import androidx.compose.ui.text.font.FontFamily
import com.vayana.core.designsystem.theme.InterfaceFont
import com.vayana.core.designsystem.tokens.FontFamilies
import com.vayana.core.designsystem.tokens.typographyFor
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test

class InterfaceTypographyTest {
    @Test
    fun `every interface role switches family while preserving its scale and weight`() {
        val android = roles(typographyFor(InterfaceFont.ANDROID_DEFAULT))
        val mono = roles(typographyFor(InterfaceFont.JETBRAINS_MONO))
        android.zip(mono).forEach { (systemStyle, monoStyle) ->
            assertEquals(FontFamily.Default, systemStyle.fontFamily)
            assertEquals(FontFamilies.Mono, monoStyle.fontFamily)
            assertEquals(monoStyle, systemStyle.copy(fontFamily = FontFamilies.Mono))
        }
    }

    private fun roles(type: Typography) = listOf(
        type.displayLarge, type.displayMedium, type.displaySmall,
        type.headlineLarge, type.headlineMedium, type.headlineSmall,
        type.titleLarge, type.titleMedium, type.titleSmall,
        type.bodyLarge, type.bodyMedium, type.bodySmall,
        type.labelLarge, type.labelMedium, type.labelSmall,
    )
}
