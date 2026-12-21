package com.vayana.feature.settings

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Slider
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import com.vayana.core.datastore.settings.BooleanSetting
import com.vayana.core.datastore.settings.ChoiceSetting
import com.vayana.core.datastore.settings.FloatSetting
import com.vayana.core.datastore.settings.IntSetting
import com.vayana.core.datastore.settings.Setting
import com.vayana.core.datastore.settings.SettingsRegistry
import com.vayana.core.datastore.settings.StringSetting
import com.vayana.core.designsystem.theme.DisplayProfile
import com.vayana.core.designsystem.theme.LocalDisplayProfile
import com.vayana.core.designsystem.tokens.Paddings
import com.vayana.core.designsystem.tokens.Radii
import com.vayana.core.designsystem.tokens.Sizes
import com.vayana.core.designsystem.tokens.Spacing
import com.vayana.core.resources.R
import java.time.LocalTime
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import java.util.Locale
import kotlin.math.roundToInt

/** Short choice lists apply inline; other values use a toggle or a focused editor. */
@Composable
internal fun SettingRow(
    setting: Setting<out Any>,
    value: Any,
    onUpdate: (Setting<Any>, Any) -> Unit,
    onEdit: (Setting<out Any>) -> Unit,
    onReset: (Setting<out Any>) -> Unit,
    reselectCurrentChoice: Boolean = false,
) {
    if (setting is ChoiceSetting<*> && setting.options.size in 2..4) {
        SettingsSegmentedChoiceRow(setting, value, onUpdate, onReset, reselectCurrentChoice)
        return
    }
    val toggle = setting is BooleanSetting
    val summary = if (toggle && setting.subtitleRes != null) stringResource(setting.subtitleRes!!) else settingValueLabel(setting, value)
    val action = if (toggle) {
        Modifier.toggleable(value = value as Boolean, role = Role.Switch, onValueChange = { onUpdate(setting.asAny(), it) })
    } else {
        Modifier.clickable { onEdit(setting) }
    }
    Row(
        modifier = Modifier.fillMaxWidth().then(action)
            .heightIn(min = if (LocalDisplayProfile.current == DisplayProfile.E_INK) Sizes.touchTargetEink else Sizes.touchTarget)
            .padding(Paddings.card),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(Spacing.lg),
    ) {
        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(Spacing.xs)) {
            Text(stringResource(setting.titleRes), style = MaterialTheme.typography.bodyLarge)
            Text(summary, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        if (toggle) Switch(checked = value as Boolean, onCheckedChange = null)
    }
}

@Composable
internal fun settingValueLabel(setting: Setting<out Any>, value: Any): String = when (setting) {
    is BooleanSetting -> stringResource(if (value as Boolean) R.string.settings_value_on else R.string.settings_value_off)
    is ChoiceSetting<*> -> setting.options.firstOrNull { it.value == value }?.let { stringResource(it.labelRes) } ?: value.toString()
    is IntSetting -> when (setting) {
        SettingsRegistry.ReaderFontSize -> stringResource(R.string.settings_value_percent, value as Int)
        SettingsRegistry.ReaderSideMargin, SettingsRegistry.ReaderWarmLight, SettingsRegistry.FinishedPercent -> stringResource(R.string.settings_value_percent, value as Int)
        SettingsRegistry.ReaderBrightness -> if (value == 0) stringResource(R.string.settings_theme_mode_system) else stringResource(R.string.settings_value_percent, value as Int)
        SettingsRegistry.DailyReadingGoalMinutes -> stringResource(R.string.settings_value_minutes, value as Int)
        SettingsRegistry.EinkRefreshEveryPages, SettingsRegistry.ReadingAutoSyncEveryPages -> if (value == 0) stringResource(R.string.settings_value_off) else stringResource(R.string.settings_value_pages, value as Int)
        SettingsRegistry.ReaderHeaderGap, SettingsRegistry.ReaderFooterGap,
        SettingsRegistry.ReaderTopMargin, SettingsRegistry.ReaderBottomMargin -> stringResource(R.string.settings_value_dp, value as Int)
        else -> setting.intDisplay()(value as Int)
    }
    is FloatSetting -> (value as Float).formatScale()
    is StringSetting -> if ((value as String).isBlank()) stringResource(R.string.settings_value_not_set)
        else if (setting.secure) stringResource(R.string.settings_value_configured) else value
}

@Composable
internal fun SettingEditor(
    setting: Setting<out Any>,
    value: Any,
    onUpdate: (Setting<Any>, Any) -> Unit,
    onReset: (Setting<out Any>) -> Unit,
    onDismiss: () -> Unit,
) {
    // A sync emission must not discard edits already being typed. Credentials stay out of saved state.
    var pending by if (setting is StringSetting && setting.secure) {
        remember(setting.key) { mutableStateOf(value) }
    } else {
        rememberSaveable(setting.key) { mutableStateOf(value) }
    }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(stringResource(setting.titleRes)) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()).selectableGroup(), verticalArrangement = Arrangement.spacedBy(Spacing.md)) {
                setting.subtitleRes?.let { Text(stringResource(it), style = MaterialTheme.typography.bodyMedium) }
                when (setting) {
                    is ChoiceSetting<*> -> setting.options.forEach { option ->
                        Row(
                            Modifier.fillMaxWidth().selectable(selected = pending == option.value, role = Role.RadioButton, onClick = { pending = option.value })
                                .heightIn(min = Sizes.touchTarget).padding(vertical = Spacing.sm),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(Spacing.md),
                        ) {
                            RadioButton(selected = pending == option.value, onClick = null)
                            Text(stringResource(option.labelRes), style = MaterialTheme.typography.bodyLarge)
                        }
                    }
                    is IntSetting -> IntSettingControl(setting, pending as Int) { pending = it }
                    is FloatSetting -> FloatSettingControl(setting, pending as Float) { pending = it }
                    is StringSetting -> StringSettingControl(setting, pending as String) { pending = it }
                    is BooleanSetting -> Unit
                }
                if (value != setting.defaultValue) {
                    TextButton(onClick = { onReset(setting); onDismiss() }) { Text(stringResource(R.string.settings_reset_default)) }
                }
            }
        },
        // Selecting a built-in font also clears an imported-font override, even when its stored family is unchanged.
        confirmButton = { TextButton(onClick = { onUpdate(setting.asAny(), pending); onDismiss() }) { Text(stringResource(R.string.settings_save)) } },
        dismissButton = { TextButton(onClick = onDismiss) { Text(stringResource(R.string.settings_reset_all_cancel)) } },
        shape = RoundedCornerShape(Radii.extraLargeIncreased),
    )
}

@Composable
private fun IntSettingControl(setting: IntSetting, value: Int, onUpdate: (Int) -> Unit) {
    SettingsSlider(
        value = value.toFloat(),
        range = setting.range.first.toFloat()..setting.range.last.toFloat(),
        steps = ((setting.range.last - setting.range.first) / setting.step - 1).coerceAtLeast(0),
        label = settingValueLabel(setting, value),
        minimum = settingValueLabel(setting, setting.range.first),
        maximum = settingValueLabel(setting, setting.range.last),
        onUpdate = { raw -> onUpdate(((raw - setting.range.first) / setting.step).roundToInt().times(setting.step).plus(setting.range.first).coerceIn(setting.range)) },
    )
}

@Composable
private fun SettingsSlider(
    value: Float,
    range: ClosedFloatingPointRange<Float>,
    steps: Int,
    label: String,
    minimum: String,
    maximum: String,
    onUpdate: (Float) -> Unit,
) {
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(Spacing.sm)) {
        Text(label, modifier = Modifier.fillMaxWidth(), textAlign = TextAlign.Center, style = MaterialTheme.typography.titleLarge, color = MaterialTheme.colorScheme.primary)
        Slider(value = value, onValueChange = onUpdate, valueRange = range, steps = steps)
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(Spacing.md)) {
            Text(minimum, modifier = Modifier.weight(1f), style = MaterialTheme.typography.bodySmall)
            Text(maximum, modifier = Modifier.weight(1f), textAlign = TextAlign.End, style = MaterialTheme.typography.bodySmall)
        }
    }
}

private fun IntSetting.intDisplay(): (Int) -> String = when (this) {
    SettingsRegistry.ReaderFontSize -> { value -> (value / 100f).formatScale() }
    SettingsRegistry.ReaderSideMargin -> { value -> value.toString() }
    SettingsRegistry.ReaderHeaderGap -> { value -> "${value}dp" }
    SettingsRegistry.ReaderFooterGap -> { value -> "${value}dp" }
    SettingsRegistry.ReaderTopMargin, SettingsRegistry.ReaderBottomMargin -> { value -> "${value}dp" }
    SettingsRegistry.DailyReadingGoalMinutes -> { value -> value.toString() }
    // An hour of the day in the phone's own clock style (20:00 or 8:00 PM).
    SettingsRegistry.ReadingReminderHour -> { value ->
        LocalTime.of(value, 0).format(DateTimeFormatter.ofLocalizedTime(FormatStyle.SHORT))
    }
    SettingsRegistry.YearlyBooksGoal -> { value -> value.toString() }
    else -> { value -> value.toString() }
}

@Composable
private fun FloatSettingControl(setting: FloatSetting, value: Float, onUpdate: (Float) -> Unit) {
    SettingsSlider(
        value = value,
        range = setting.range,
        steps = (((setting.range.endInclusive - setting.range.start) / setting.step).roundToInt() - 1).coerceAtLeast(0),
        label = value.formatScale(),
        minimum = setting.range.start.formatScale(),
        maximum = setting.range.endInclusive.formatScale(),
        onUpdate = { raw -> onUpdate((setting.range.start + ((raw - setting.range.start) / setting.step).roundToInt() * setting.step).coerceIn(setting.range)) },
    )
}

private fun Float.formatScale(): String {
    val roundedToHundredth = (this * 100).roundToInt() / 100f
    val label = if (roundedToHundredth % 1f == 0f) {
        roundedToHundredth.toInt().toString()
    } else {
        "%.2f".format(Locale.getDefault(), roundedToHundredth).trimEnd('0').trimEnd('.')
    }
    return "${label}x"
}

@Composable
private fun StringSettingControl(setting: StringSetting, value: String, onUpdate: (String) -> Unit) {
    val focusManager = LocalFocusManager.current
    OutlinedTextField(
        label = { Text(stringResource(setting.titleRes)) },
        value = value,
        onValueChange = {
            onUpdate(it.take(setting.maxLength))
        },
        modifier = Modifier
            .fillMaxWidth()
            .padding(start = Paddings.card, end = Paddings.card, bottom = Spacing.md),
        singleLine = true,
        shape = RoundedCornerShape(Radii.large),
        keyboardOptions = KeyboardOptions(
            imeAction = ImeAction.Done,
            keyboardType = if (setting.secure) KeyboardType.Password else KeyboardType.Text,
        ),
        keyboardActions = KeyboardActions(onDone = { focusManager.clearFocus() }),
        visualTransformation = if (setting.secure) PasswordVisualTransformation() else VisualTransformation.None,
        colors = OutlinedTextFieldDefaults.colors(
            focusedBorderColor = MaterialTheme.colorScheme.primary,
            unfocusedBorderColor = MaterialTheme.colorScheme.outlineVariant,
        ),
    )
}
