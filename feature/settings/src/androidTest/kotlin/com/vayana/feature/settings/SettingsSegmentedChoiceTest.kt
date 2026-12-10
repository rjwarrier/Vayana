package com.vayana.feature.settings

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.SideEffect
import androidx.compose.material3.MaterialTheme
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsNotSelected
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.test.platform.app.InstrumentationRegistry
import com.vayana.core.datastore.settings.SettingsRegistry
import com.vayana.core.designsystem.theme.MotionSetting
import com.vayana.core.designsystem.theme.DarkVariant
import com.vayana.core.designsystem.theme.ThemeMode
import com.vayana.core.designsystem.theme.VayanaTheme
import com.vayana.core.resources.R
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assert.assertFalse
import org.junit.Rule
import org.junit.Test

class SettingsSegmentedChoiceTest {
    @get:Rule val compose = createComposeRule()
    private fun label(id: Int) = InstrumentationRegistry.getInstrumentation().targetContext.getString(id)

    @Test fun manualCheckWorksWithLaunchChecksOffAndShowsItsResultStates() {
        val state = mutableStateOf<ManualUpdateCheckState>(ManualUpdateCheckState.Idle)
        var requests = 0
        compose.setContent {
            VayanaTheme {
                SettingsAboutDetail(PaddingValues(), rememberLazyListState(), false,
                    onCheckedChange = {}, manualUpdateCheck = state.value,
                    onCheckNow = { requests++; state.value = ManualUpdateCheckState.Checking })
            }
        }
        compose.onNodeWithText(label(R.string.settings_check_updates_now)).assertIsEnabled().performClick()
        compose.onNodeWithText(label(R.string.update_checking)).assertIsNotEnabled()
        compose.runOnIdle { assertEquals(1, requests); state.value = ManualUpdateCheckState.UpToDate }
        compose.onNodeWithText(label(R.string.update_up_to_date)).assertIsDisplayed()
        compose.onNodeWithText(label(R.string.settings_check_updates_now)).assertIsEnabled()
        compose.runOnIdle { state.value = ManualUpdateCheckState.Failed }
        compose.onNodeWithText(label(R.string.update_check_failed)).assertIsDisplayed()
        compose.onNodeWithText(label(R.string.settings_check_updates_now)).performClick()
        compose.runOnIdle {
            assertEquals(2, requests)
            state.value = ManualUpdateCheckState.Available(com.vayana.core.common.updates.AppRelease("999.0",
                "https://github.com/rjwarrier/Vayana/releases/tag/v999.0"))
        }
        compose.onNodeWithText(label(R.string.update_view_release)).assertIsDisplayed()
    }

    @Test fun aboutUpdateCheckSwitchIsOptInAndTogglesFromItsLabel() {
        val enabled = mutableStateOf(false)
        compose.setContent {
            VayanaTheme {
                SettingsAboutDetail(PaddingValues(), rememberLazyListState(), enabled.value,
                    onCheckedChange = { enabled.value = it }, manualUpdateCheck = ManualUpdateCheckState.Idle, onCheckNow = {})
            }
        }
        compose.runOnIdle { assertFalse(enabled.value) }
        compose.onNodeWithText(label(R.string.settings_check_updates_title)).assertIsDisplayed().performClick()
        compose.runOnIdle { assertTrue(enabled.value) }
        compose.onNodeWithText(label(R.string.settings_check_updates_title)).performClick()
        compose.runOnIdle { assertFalse(enabled.value) }
    }

    @Test fun materialYouSofterDarkChangesThePaletteAndStandardRestoresIt() {
        val variant = mutableStateOf(DarkVariant.STANDARD)
        var background = Color.Unspecified
        var primary = Color.Unspecified
        compose.setContent {
            VayanaTheme(themeMode = ThemeMode.DARK, dynamicColor = true, darkVariant = variant.value,
                motionSetting = MotionSetting.OFF) {
                val scheme = MaterialTheme.colorScheme
                SideEffect { background = scheme.background; primary = scheme.primary }
                SettingRow(SettingsRegistry.DarkVariant, variant.value,
                    onUpdate = { _, next -> variant.value = next as DarkVariant }, onEdit = {}, onReset = {})
            }
        }
        var standard = Color.Unspecified
        var accent = Color.Unspecified
        compose.runOnIdle { standard = background; accent = primary }
        compose.onNodeWithText(label(R.string.settings_dark_variant_softer)).performClick().assertIsSelected()
        compose.runOnIdle {
            assertTrue(background.luminance() > standard.luminance())
            assertEquals(accent, primary)
        }
        compose.onNodeWithText(label(R.string.settings_dark_variant_standard)).performClick().assertIsSelected()
        compose.runOnIdle { assertEquals(standard, background) }
        compose.onNodeWithText(label(R.string.settings_theme_mode_amoled)).assertDoesNotExist()
    }

    @Test fun choicesApplyImmediatelySkipUnchangedAndReset() {
        val value = mutableStateOf(ThemeMode.SYSTEM)
        var writes = 0
        var resets = 0
        compose.setContent {
            VayanaTheme(themeMode = value.value, motionSetting = MotionSetting.OFF) {
                SettingRow(SettingsRegistry.ThemeMode, value.value,
                    onUpdate = { _, next -> writes++; value.value = next as ThemeMode },
                    onEdit = { error("Short choices must stay inline") },
                    onReset = { resets++; value.value = ThemeMode.SYSTEM })
            }
        }
        compose.onNodeWithText(label(R.string.settings_theme_mode_system)).assertIsSelected().performClick()
        compose.runOnIdle { assertEquals(0, writes) }
        compose.onNodeWithText(label(R.string.settings_theme_mode_dark)).performClick().assertIsSelected()
        compose.runOnIdle { assertEquals(ThemeMode.DARK, value.value); assertEquals(1, writes) }
        compose.onNodeWithText(label(R.string.settings_theme_mode_amoled)).performClick().assertIsSelected()
        compose.runOnIdle { assertEquals(ThemeMode.AMOLED, value.value); assertEquals(2, writes) }
        compose.onNodeWithText(label(R.string.settings_reset_default)).performClick()
        compose.onNodeWithText(label(R.string.settings_theme_mode_system)).assertIsSelected()
        compose.runOnIdle { assertEquals(1, resets) }
    }

    @Test fun importedFontCanBeReplacedByTheStoredBuiltInFamily() {
        val custom = mutableStateOf(true)
        var writes = 0
        val setting = SettingsRegistry.ReaderFontFamily
        compose.setContent {
            VayanaTheme {
                SettingRow(setting, setting.defaultValue,
                    onUpdate = { _, _ -> writes++; custom.value = false }, onEdit = {}, onReset = {},
                    reselectCurrentChoice = custom.value)
            }
        }
        compose.onNodeWithText(label(R.string.settings_reader_font_family_serif)).assertIsNotSelected().performClick().assertIsSelected()
        compose.runOnIdle { assertEquals(1, writes) }
    }

    @Test fun longChoicesRemainReachableWithLargeTextAndRtl() {
        val setting = SettingsRegistry.RecentlyDeletedRetention
        val value = mutableStateOf(setting.defaultValue)
        compose.setContent {
            VayanaTheme(motionSetting = MotionSetting.OFF) {
                CompositionLocalProvider(
                    LocalLayoutDirection provides LayoutDirection.Rtl,
                    LocalDensity provides Density(LocalDensity.current.density, fontScale = 1.5f),
                ) {
                    Box(Modifier.width(280.dp)) {
                        SettingRow(setting, value.value,
                            onUpdate = { _, next -> value.value = next as com.vayana.core.datastore.settings.RecentlyDeletedRetention },
                            onEdit = {}, onReset = {})
                    }
                }
            }
        }
        val last = setting.options.last()
        compose.onNodeWithText(label(last.labelRes)).performScrollTo().assertIsDisplayed().performClick().assertIsSelected()
        compose.runOnIdle { assertEquals(last.value, value.value) }
        compose.onNodeWithTag("settings-segments-${setting.key}").assertIsDisplayed()
    }
}
