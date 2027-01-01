package com.vayana.feature.library

import android.content.res.Configuration
import android.graphics.Bitmap
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.requiredWidth
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.StateRestorationTester
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.test.platform.app.InstrumentationRegistry
import com.vayana.core.designsystem.theme.DisplayProfile
import com.vayana.core.designsystem.theme.ThemeMode
import com.vayana.core.designsystem.theme.VayanaTheme
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import java.io.File
import java.time.LocalDate
import java.util.Locale

class DeskWeekChartTest {
    @get:Rule val compose = createComposeRule()
    private val today = LocalDate.of(2027, 1, 1)
    private val local = (6L downTo 0L).map { offset ->
        DeskReadingDay(today.minusDays(offset), (offset + 1) * 120L, (offset + 1) * 60L, (offset + 1) * 60L)
    }
    private val all = local.map { it.copy(seconds = it.seconds + 600, vayanaSeconds = it.vayanaSeconds + 600) }
    private val unknown = local.map { it.copy(seconds = 60, vayanaSeconds = 60, kelviSeconds = 0) }

    @Test fun tappingTheGraphSwitchesItsTypeAndScopeAndTypeSurviveRecreation() {
        val restoration = StateRestorationTester(compose)
        restoration.setContent { Preview() }
        device("All devices").assertIsSelected()
        assertDeviceTargets(48f)
        plot("All devices, Bars").assertContentDescriptionContains("Fri, 1 Jan: 12 min")
        val chart = plot("All devices, Bars").fetchSemanticsNode().boundsInRoot
        val preview = compose.onNodeWithTag("chart-preview").fetchSemanticsNode().boundsInRoot
        assertTrue("Chart header should occupy one compact row", chart.top - preview.top <= 100f)
        savePreview("desk-chart-all-bars.png")
        chooseDevice("This device")
        plot("This device, Bars").assertContentDescriptionContains("Fri, 1 Jan: 2 min").performClick()
        plot("This device, Line").assertIsDisplayed()
        savePreview("desk-chart-local-line.png")
        plot("This device, Line").performClick()
        plot("This device, Curve").assertIsDisplayed()
        savePreview("desk-chart-local-curve.png")
        plot("This device, Curve").performClick()
        plot("This device, Heatmap").assertIsDisplayed()
        savePreview("desk-chart-local-heatmap.png")
        restoration.emulateSavedInstanceStateRestore()
        device("This device").assertIsSelected()
        plot("This device, Heatmap").performClick()
        plot("This device, Bars").assertIsDisplayed()
    }

    @Test fun sourceComparisonSkipsTheHeatmapWithoutLosingIt() {
        val split = mutableStateOf(false)
        compose.setContent { Preview(split = split.value) }
        plot("All devices, Bars").performClick()
        plot("All devices, Line").performClick()
        plot("All devices, Curve").performClick()
        plot("All devices, Heatmap").assertIsDisplayed()
        compose.runOnIdle { split.value = true }
        plot("All devices, Bars").assertIsDisplayed()
        compose.runOnIdle { split.value = false }
        plot("All devices, Heatmap").assertIsDisplayed()
        compose.runOnIdle { split.value = true }
        savePreview("desk-chart-source-bars.png")
        plot("All devices, Bars").performClick()
        plot("All devices, Line").assertIsDisplayed()
        savePreview("desk-chart-source-line.png")
        plot("All devices, Line").performClick()
        plot("All devices, Bars").assertIsDisplayed()
    }

    @Test fun largeFontEinkControlsWrapAndAnEmptyLocalWeekDoesNotShowRemoteTime() {
        val emptyLocal = local.map { it.copy(seconds = 0, vayanaSeconds = 0, kelviSeconds = 0) }
        compose.setContent { Preview(width = 320, scale = 2f, localDays = emptyLocal, profile = DisplayProfile.E_INK) }
        chooseDevice("This device")
        compose.onNodeWithText("No reading logged in the last 7 days.").assertIsDisplayed()
        compose.onNodeWithText("Reading without a device name appears only in All.").assertIsDisplayed()
        plot("This device, Bars").assertContentDescriptionContains("Fri, 1 Jan: 0 min")
        assertDeviceTargets(56f)
        listOf("This", "All").forEach { label ->
            val layouts = mutableListOf<TextLayoutResult>()
            compose.onNodeWithText(label, useUnmergedTree = true).assertIsDisplayed()
                .performSemanticsAction(SemanticsActions.GetTextLayoutResult) { it(layouts) }
            assertTrue(layouts.isNotEmpty())
            layouts.forEach { layout ->
                assertFalse(layout.didOverflowHeight)
                for (line in 0 until layout.lineCount) {
                    assertFalse(layout.isLineEllipsized(line))
                    assertTrue(layout.getLineRight(line) - layout.getLineLeft(line) <= layout.size.width + 1f)
                }
            }
        }
        compose.onNodeWithText("Today", useUnmergedTree = true).assertDoesNotExist()
        compose.onNodeWithText("F", useUnmergedTree = true).assertIsDisplayed()
        savePreview("desk-chart-320dp-font-200.png")
    }

    @Test fun rtlScopeAndGraphRemainUsable() {
        compose.setContent { Preview(direction = LayoutDirection.Rtl) }
        chooseDevice("This device")
        plot("This device, Bars").assertIsDisplayed()
        savePreview("desk-chart-rtl-bars.png")
        plot("This device, Bars").performClick()
        plot("This device, Line").performClick()
        plot("This device, Curve").assertIsDisplayed()
        savePreview("desk-chart-rtl-curve.png")
    }

    private fun chooseDevice(label: String) {
        device(label).performClick().assertIsSelected()
    }

    private fun device(label: String) = compose.onNodeWithContentDescription(label)

    private fun assertDeviceTargets(minimumSize: Float) {
        val (first, second) = listOf("This device", "All devices").map { device(it).assertIsDisplayed().fetchSemanticsNode().boundsInRoot }
        listOf(first, second).forEach { assertTrue(it.width >= minimumSize && it.height >= minimumSize) }
        assertFalse("Overlapping device chips", first.overlaps(second))
    }

    private fun plot(state: String) = compose.onNode(SemanticsMatcher.expectValue(SemanticsProperties.StateDescription, state))
    private fun SemanticsNodeInteraction.assertContentDescriptionContains(text: String) =
        assert(hasContentDescription(text, substring = true))

    private fun savePreview(name: String) {
        compose.mainClock.advanceTimeBy(500)
        compose.waitForIdle()
        val bitmap = compose.onNodeWithTag("chart-preview").captureToImage().asAndroidBitmap()
        val directory = InstrumentationRegistry.getInstrumentation().targetContext.getExternalFilesDir(null)
        File(directory, name).outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    @Composable private fun Preview(width: Int = 392, scale: Float = 1f, split: Boolean = false,
        localDays: List<DeskReadingDay> = local, profile: DisplayProfile = DisplayProfile.STANDARD,
        direction: LayoutDirection = LayoutDirection.Ltr) {
        val configuration = Configuration(LocalConfiguration.current).apply { setLocale(Locale.ENGLISH) }
        val context = LocalContext.current.createConfigurationContext(configuration)
        CompositionLocalProvider(LocalDensity provides Density(1f, scale), LocalContext provides context,
            LocalConfiguration provides configuration, LocalLayoutDirection provides direction) {
            VayanaTheme(themeMode = ThemeMode.LIGHT, dynamicColor = false, displayProfile = profile) {
                Surface(Modifier.testTag("chart-preview").requiredWidth(width.dp), color = MaterialTheme.colorScheme.surfaceContainerHigh) {
                    Surface(Modifier.padding(16.dp), color = MaterialTheme.colorScheme.surfaceContainerHigh) {
                        DeskWeekChart(all, 30, splitKelviTime = split, thisDeviceDays = localDays, unassignedDays = unknown)
                    }
                }
            }
        }
    }
}
