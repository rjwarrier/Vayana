package com.vayana.core.designsystem

import com.vayana.core.designsystem.theme.*
import com.vayana.core.designsystem.tokens.Palette
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test

class AmoledThemeTest {
    @Test
    fun `amoled forces black surfaces while other modes retain the saved variant`() {
        DarkVariant.entries.forEach { saved ->
            val variant = ThemeMode.AMOLED.effectiveDarkVariant(saved)
            assertEquals(DarkVariant.TRUE_BLACK, variant)
            val scheme = ColorSchemes.forProfile(DisplayProfile.STANDARD, true, variant)
            assertEquals(Palette.Amoled, scheme.background)
            assertEquals(Palette.Amoled, scheme.surface)
            ThemeMode.entries.filter { it != ThemeMode.AMOLED }.forEach { mode ->
                assertEquals(saved, mode.effectiveDarkVariant(saved))
            }
        }
    }

    @Test
    fun `amoled preserves the eink palette rules`() {
        val variant = ThemeMode.AMOLED.effectiveDarkVariant(DarkVariant.SOFTER)
        assertSame(ColorSchemes.eInk, ColorSchemes.forProfile(DisplayProfile.E_INK, true, variant))
        assertSame(ColorSchemes.eInkColorDark, ColorSchemes.forProfile(DisplayProfile.E_INK, true, variant, EinkPalette.COLOR))
    }
}
