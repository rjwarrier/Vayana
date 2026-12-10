package com.vayana.core.designsystem

import androidx.compose.material3.ColorScheme
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import com.vayana.core.designsystem.theme.ColorSchemes
import com.vayana.core.designsystem.theme.DarkVariant
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test

class DarkVariantTest {
    @Test
    fun `softer dark raises surfaces without changing text or accents`() {
        val original = ColorSchemes.dark
        val softer = ColorSchemes.applyDarkVariant(original, DarkVariant.SOFTER)
        surfaces(original).zip(surfaces(softer)).forEach { (before, after) ->
            assertTrue(after.luminance() > before.luminance())
        }
        assertEquals(original.primary, softer.primary)
        assertEquals(original.secondary, softer.secondary)
        assertEquals(original.tertiary, softer.tertiary)
        assertEquals(original.onSurface, softer.onSurface)
        assertEquals(original.onSurfaceVariant, softer.onSurfaceVariant)
        assertEquals(surfaces(softer), surfaces(ColorSchemes.softerDark))
        assertSame(original, ColorSchemes.applyDarkVariant(original, DarkVariant.STANDARD))
    }

    @Test
    fun `softer dark text remains readable on every surface`() {
        val scheme = ColorSchemes.softerDark
        surfaces(scheme).forEach { surface ->
            for (text in listOf(scheme.onSurface, scheme.onSurfaceVariant)) {
                assertTrue(contrast(text, surface) >= 4.5f, "$text on $surface")
            }
        }
    }

    private fun surfaces(scheme: ColorScheme) = listOf(
        scheme.background, scheme.surface, scheme.surfaceDim, scheme.surfaceBright,
        scheme.surfaceVariant, scheme.surfaceContainerLowest, scheme.surfaceContainerLow,
        scheme.surfaceContainer, scheme.surfaceContainerHigh, scheme.surfaceContainerHighest,
    )

    private fun contrast(a: Color, b: Color) =
        (maxOf(a.luminance(), b.luminance()) + 0.05f) / (minOf(a.luminance(), b.luminance()) + 0.05f)
}
