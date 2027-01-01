package com.vayana.feature.library

import android.content.res.Configuration
import android.graphics.Bitmap
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.requiredWidth
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.assertHasNoClickAction
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.test.platform.app.InstrumentationRegistry
import com.vayana.core.designsystem.theme.DisplayProfile
import com.vayana.core.designsystem.theme.ThemeMode
import com.vayana.core.designsystem.theme.VayanaTheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import java.io.File
import java.util.Locale

class DeskDashboardStatsTest {
    @get:Rule val compose = createComposeRule()
    private val sample = DeskDashboardFigures(12_000, 1500, 14)

    @Test fun figuresAreVisibleBesideTodaysSummaryAndOpenStatistics() {
        var clicks = 0
        compose.setContent { Preview(392, 1f, sample, onDetails = { clicks++ }) }
        assertFigures("3h 20m", "25m", "14 days")
        savePreview("desk-dashboard-392dp.png")
        compose.onNodeWithText("Streak").performClick()
        compose.runOnIdle { assertEquals(1, clicks) }
    }

    @Test fun narrowEinkLayoutAt200PercentFontShowsCompleteValues() {
        compose.setContent { Preview(320, 2f, DeskDashboardFigures(45_300, 59, 365), profile = DisplayProfile.E_INK) }
        assertFigures("12h 35m", "<1m", "365 days")
        savePreview("desk-dashboard-320dp-font-200.png")
    }

    @Test fun emptyHistoryShowsZeroActivityAndNoInventedLastSession() {
        compose.setContent { Preview(320, 1f, DeskDashboardFigures(0, null, 0)) }
        assertFigures("0m", "—", "0 days")
        compose.onNodeWithText("Last session").assertHasNoClickAction()
    }

    @Test fun rightToLeftLayoutMirrorsTheFiguresWithoutCollisions() {
        compose.setContent { Preview(392, 1f, sample, direction = LayoutDirection.Rtl) }
        assertFigures("3h 20m", "25m", "14 days")
        fun left(text: String) = compose.onNodeWithText(text, useUnmergedTree = true).fetchSemanticsNode().boundsInRoot.left
        assertTrue(left("This week") > left("3h 20m"))
        assertTrue("The ring should lead the row", left("22") > left("This week"))
    }

    @Test fun ringShowsTodaysMinutesOpensTheGoalAndSaysWhatIsLeft() {
        var clicks = 0
        compose.setContent { Preview(392, 1f, sample, onGoal = { clicks++ }) }
        compose.onNodeWithText("8 min to your 30 min goal").assertIsDisplayed()
        compose.onNodeWithText("22").assertIsDisplayed().performClick()
        compose.runOnIdle { assertEquals(1, clicks) }
    }

    @Test fun reachedGoalIsStatedOnceAndThreeDigitMinutesFitTheRing() {
        compose.setContent { Preview(320, 2f, sample, minutes = 247) }
        compose.onNodeWithText("30 min goal reached").assertIsDisplayed()
        val layouts = mutableListOf<TextLayoutResult>()
        compose.onNodeWithText("247", useUnmergedTree = true).assertIsDisplayed()
            .performSemanticsAction(SemanticsActions.GetTextLayoutResult) { it(layouts) }
        val number = layouts.single()
        assertEquals("The number should stay on one line", 3, number.getLineEnd(0, visibleEnd = true))
        assertTrue("The number should fit: ${number.size}, ${number.multiParagraph.width} x ${number.multiParagraph.height}",
            number.getLineRight(0) - number.getLineLeft(0) <= number.size.width + 1f)
        savePreview("desk-dashboard-goal-reached-font-200.png")
    }

    private fun bounds(label: String): Rect = compose.onNodeWithText(label, useUnmergedTree = true).assertIsDisplayed().fetchSemanticsNode().boundsInRoot

    private fun assertFigures(week: String, session: String, streak: String) {
        val labels = listOf("This week", "Last session", "Streak")
        val boxes = labels.map(::bounds)
        boxes.forEachIndexed { i, box ->
            boxes.drop(i + 1).forEach { assertFalse("Overlapping dashboard figures", box.overlaps(it)) }
        }
        (labels + listOf(week, session, streak)).forEach { text ->
            val layouts = mutableListOf<TextLayoutResult>()
            compose.onNodeWithText(text, useUnmergedTree = true).assertIsDisplayed()
                .performSemanticsAction(SemanticsActions.GetTextLayoutResult) { it(layouts) }
            assertTrue(layouts.isNotEmpty())
            layouts.forEach { layout ->
                assertFalse("Clipped text: $text", layout.didOverflowHeight)
                for (line in 0 until layout.lineCount) {
                    assertFalse(layout.isLineEllipsized(line))
                    assertTrue("Clipped line: $text", layout.getLineRight(line) - layout.getLineLeft(line) <= layout.size.width + 1f)
                }
            }
        }
    }

    private fun savePreview(name: String) {
        val image = compose.onNodeWithTag("desk-preview").captureToImage().asAndroidBitmap()
        val directory = InstrumentationRegistry.getInstrumentation().targetContext.getExternalFilesDir(null)
        File(directory, name).outputStream().use { image.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    @Composable private fun Preview(width: Int, scale: Float, figures: DeskDashboardFigures,
        profile: DisplayProfile = DisplayProfile.STANDARD, direction: LayoutDirection = LayoutDirection.Ltr,
        minutes: Int = 22, onGoal: (() -> Unit)? = null, onDetails: (() -> Unit)? = null) {
        val configuration = Configuration(LocalConfiguration.current).apply { setLocale(Locale.ENGLISH) }
        val context = LocalContext.current.createConfigurationContext(configuration)
        CompositionLocalProvider(LocalDensity provides Density(1f, scale), LocalContext provides context,
            LocalConfiguration provides configuration, LocalLayoutDirection provides direction) {
            VayanaTheme(themeMode = ThemeMode.LIGHT, dynamicColor = false, displayProfile = profile) {
                Surface(Modifier.testTag("desk-preview").requiredWidth(width.dp), color = MaterialTheme.colorScheme.surfaceContainerHigh) {
                    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        DeskHeroSummary(minutes, 30, onGoal, figures, onDetails)
                    }
                }
            }
        }
    }
}
