package com.vayana.feature.reader

import android.content.res.Configuration
import android.graphics.Bitmap
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.requiredWidth
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.test.platform.app.InstrumentationRegistry
import com.vayana.core.designsystem.theme.VayanaTheme
import com.vayana.core.designsystem.tokens.Spacing
import com.vayana.reader.api.Locator
import kotlinx.coroutines.flow.MutableStateFlow
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import java.util.Locale
import java.io.File

class ReaderHudLayoutTest {
    @get:Rule val compose = createComposeRule()

    @Test fun chapterTimeFitsAt392DpAndStillTogglesToBookTime() {
        compose.setContent { Hud(width = 392, fontScale = 1f) }
        savePreview("reader-hud-392dp.png")
        assertNoOverlap("session", "clock", "time")
        assertTextFits("45m chapter")
        compose.onNodeWithContentDescription("45m left in chapter", useUnmergedTree = true).assertIsDisplayed()
        assertCentered("clock", "header")
        compose.onNodeWithTag("time").performClick()
        assertTextFits("2h 5m book")
        compose.onNodeWithContentDescription("2h 5m left in book", useUnmergedTree = true).assertIsDisplayed()
    }

    @Test fun settingsDoesNotCoverPageTotalsAt360DpAnd200PercentFont() {
        compose.setContent { Hud(width = 360, fontScale = 2f) }
        assertNoOverlap("pages", "settings", "progress")
        assertTextFits("Page 1 of 1234")
        assertTextFits("45m chapter")
        assertNoOverlap("session", "clock", "time")
        savePreview("reader-hud-360dp-font-200.png")
        compose.onNodeWithTag("pages").performClick()
        compose.onNodeWithText("Go to page", useUnmergedTree = true).assertIsDisplayed()
    }

    @Test fun largeEstimatedPageCountsAndLongTranslationsRemainVisible() {
        compose.setContent {
            Hud(width = 360, fontScale = 2f, locale = Locale.FRENCH, estimated = true, totalPages = 12345)
        }
        assertNoOverlap("pages", "settings", "progress")
        assertNoOverlap("session", "clock", "time")
        assertTextFits("Page 1 sur environ 12345")
        assertTextFits("45 min chapitre")
    }

    @Test fun rightToLeftLayoutKeepsEveryControlSeparate() {
        compose.setContent { Hud(width = 360, fontScale = 2f, direction = LayoutDirection.Rtl) }
        assertNoOverlap("pages", "settings", "progress")
        assertNoOverlap("session", "clock", "time")
        assertTextFits("Page 1 of 1234")
        assertTrue(bounds("pages").left > bounds("progress").left)
        assertCentered("settings", "footer")
    }

    @Test fun settingsRemainsCenteredAndClickableWithFooterIndicatorsOff() {
        var opened = false
        compose.setContent { Hud(width = 360, fontScale = 2f, showFooter = false, onSettings = { opened = true }) }
        compose.onNodeWithTag("pages").assertDoesNotExist()
        compose.onNodeWithTag("progress").assertDoesNotExist()
        assertCentered("settings", "footer")
        compose.onNodeWithTag("settings").performClick()
        compose.runOnIdle { assertTrue(opened) }
    }

    private fun bounds(tag: String): Rect = compose.onNodeWithTag(tag).assertIsDisplayed().fetchSemanticsNode().boundsInRoot

    private fun assertNoOverlap(vararg tags: String) {
        val bounds = tags.associateWith(::bounds)
        tags.forEachIndexed { index, tag ->
            tags.drop(index + 1).forEach { other ->
                assertFalse("$tag overlaps $other: ${bounds[tag]} / ${bounds[other]}", bounds.getValue(tag).overlaps(bounds.getValue(other)))
            }
        }
    }

    private fun assertCentered(tag: String, parent: String) {
        assertEquals(bounds(parent).center.x, bounds(tag).center.x, 1f)
    }

    private fun assertTextFits(text: String) {
        val layouts = mutableListOf<TextLayoutResult>()
        compose.onNodeWithText(text, useUnmergedTree = true).assertIsDisplayed()
            .performSemanticsAction(SemanticsActions.GetTextLayoutResult) { it(layouts) }
        assertTrue("No text layout for $text", layouts.isNotEmpty())
        layouts.forEach {
            assertFalse("Clipped height: $text", it.didOverflowHeight)
            // A cached paragraph can have a wider alignment area; compare glyph widths, not that area.
            for (line in 0 until it.lineCount) {
                assertFalse("Ellipsized text: $text", it.isLineEllipsized(line))
                val lineWidth = it.getLineRight(line) - it.getLineLeft(line)
                assertTrue("Clipped line: $text ($lineWidth in ${it.size.width})", lineWidth <= it.size.width + 1f)
            }
        }
    }

    private fun savePreview(name: String) {
        val image = compose.onNodeWithTag("hud").captureToImage().asAndroidBitmap()
        val directory = InstrumentationRegistry.getInstrumentation().targetContext.getExternalFilesDir(null)
        File(directory, name).outputStream().use { image.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    @Composable
    private fun Hud(
        width: Int,
        fontScale: Float,
        locale: Locale = Locale.ENGLISH,
        direction: LayoutDirection = LayoutDirection.Ltr,
        estimated: Boolean = false,
        totalPages: Int = 1234,
        showFooter: Boolean = true,
        onSettings: () -> Unit = {},
    ) {
        val configuration = Configuration(LocalConfiguration.current).apply { setLocale(locale) }
        val context = LocalContext.current.createConfigurationContext(configuration)
        CompositionLocalProvider(
            LocalDensity provides Density(density = 1f, fontScale = fontScale),
            LocalContext provides context,
            LocalConfiguration provides configuration,
            LocalLayoutDirection provides direction,
        ) {
            VayanaTheme(dynamicColor = false) {
                val locator = Locator(null, null, .1f, null, 1, totalPages,
                    totalPagesEstimated = estimated, chapterMinutesLeft = 45, bookMinutesLeft = 125)
                var bookTime by remember { mutableStateOf(false) }
                val session = remember { MutableStateFlow(600L) }
                Column(Modifier.testTag("hud").requiredWidth(width.dp).background(androidx.compose.material3.MaterialTheme.colorScheme.background)) {
                    ReaderHudRow(
                        modifier = Modifier.testTag("header").fillMaxWidth().padding(horizontal = 24.dp),
                        centerOnTop = true,
                        start = { ReaderSessionHeader(Modifier.testTag("session"), session) },
                        center = { ReaderClockHeader(Modifier.testTag("clock"), true, null, ReaderSyncStatus.Idle) },
                        end = { ReaderTimeLeftHeader(Modifier.testTag("time"), locator, bookTime, 1f, { bookTime = !bookTime }) },
                    )
                    ReaderHudRow(
                        modifier = Modifier.testTag("footer").fillMaxWidth().padding(horizontal = Spacing.md),
                        centerOnTop = false,
                        start = {
                            if (showFooter) ReaderPageNumberFooter(Modifier.testTag("pages"), locator = locator,
                                onGoToPage = {}, onPreparePageJump = { it() }, onCancelPageJump = {})
                        },
                        center = { ReaderSettingsFooterButton(Modifier.testTag("settings"), onClick = onSettings) },
                        end = { if (showFooter) ReaderBookProgressFooter(Modifier.testTag("progress"), locator) },
                    )
                }
            }
        }
    }
}
