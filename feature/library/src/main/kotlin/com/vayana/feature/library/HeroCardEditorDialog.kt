package com.vayana.feature.library

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Edit
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import com.vayana.core.designsystem.tokens.*
import com.vayana.core.resources.R
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import kotlin.math.roundToInt

internal data class HeroCardPreferences(val showWeek: Boolean = true, val verticalGapDp: Int = 4,
    val marginDp: Int = 8, val extraHeightDp: Int = 0, val splitKelviTime: Boolean = false)

@Composable
internal fun HeroCardEditorDialog(
    initial: HeroCardPreferences,
    kelviInstalled: Boolean,
    onDismiss: () -> Unit,
    onSave: suspend (HeroCardPreferences) -> Unit,
) {
    var showWeek by rememberSaveable { mutableStateOf(initial.showWeek) }
    var splitKelviTime by rememberSaveable { mutableStateOf(initial.splitKelviTime) }
    var gap by rememberSaveable { mutableIntStateOf(initial.verticalGapDp) }
    var margin by rememberSaveable { mutableIntStateOf(initial.marginDp) }
    var extraHeight by rememberSaveable { mutableIntStateOf(initial.extraHeightDp) }
    var saving by remember { mutableStateOf(false) }
    var failed by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    AlertDialog(
        onDismissRequest = { if (!saving) onDismiss() },
        icon = { DeskDialogIcon(Icons.Outlined.Edit) },
        title = { Text(stringResource(R.string.desk_edit_hero)) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(Spacing.lg)) {
                Row(Modifier.fillMaxWidth().heightIn(min = Sizes.touchTargetEink)
                    .toggleable(value = showWeek, enabled = !saving, role = Role.Switch, onValueChange = { showWeek = it }),
                    verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Spacing.md)) {
                    Text(stringResource(R.string.desk_hero_show_week), modifier = Modifier.weight(1f))
                    Switch(checked = showWeek, onCheckedChange = null, enabled = !saving)
                }
                if (kelviInstalled) {
                    Row(Modifier.fillMaxWidth().heightIn(min = Sizes.touchTargetEink)
                        .toggleable(value = splitKelviTime, enabled = !saving, role = Role.Switch, onValueChange = { splitKelviTime = it }),
                        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Spacing.md)) {
                        Text(stringResource(R.string.desk_hero_split_kelvi_time), modifier = Modifier.weight(1f))
                        Switch(checked = splitKelviTime, onCheckedChange = null, enabled = !saving)
                    }
                    Text(stringResource(R.string.desk_hero_split_kelvi_hint), style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                HeroDimensionSlider(stringResource(R.string.desk_hero_vertical_gap), gap, 24, !saving) { gap = it }
                HorizontalDivider()
                HeroDimensionSlider(stringResource(R.string.desk_hero_margins), margin, 32, !saving) { margin = it }
                HeroDimensionSlider(stringResource(R.string.desk_hero_height), extraHeight, 240, !saving,
                    step = 8, valueText = if (extraHeight == 0) stringResource(R.string.desk_hero_height_default)
                        else stringResource(R.string.desk_hero_height_extra, extraHeight)) { extraHeight = it }
                if (failed) Text(stringResource(R.string.desk_hero_save_failed), color = MaterialTheme.colorScheme.error)
            }
        },
        confirmButton = {
            TextButton(enabled = !saving, onClick = {
                saving = true
                failed = false
                scope.launch {
                    try {
                        onSave(HeroCardPreferences(showWeek, gap, margin, extraHeight, splitKelviTime))
                        onDismiss()
                    } catch (cancelled: CancellationException) {
                        throw cancelled
                    } catch (_: Exception) {
                        failed = true
                    } finally {
                        saving = false
                    }
                }
            }) { Text(stringResource(R.string.desk_save)) }
        },
        dismissButton = { TextButton(enabled = !saving, onClick = onDismiss) { Text(stringResource(R.string.desk_cancel)) } },
    )
}

@Composable
private fun HeroDimensionSlider(label: String, value: Int, maximum: Int, enabled: Boolean,
    step: Int = 2, valueText: String? = null, onChange: (Int) -> Unit) {
    val valueLabel = valueText ?: stringResource(R.string.desk_hero_gap_value, value)
    Column(verticalArrangement = Arrangement.spacedBy(Spacing.sm)) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(Spacing.md)) {
            Text(label, modifier = Modifier.weight(1f))
            Text(valueLabel, color = MaterialTheme.colorScheme.primary)
        }
        Slider(value = value.toFloat(), onValueChange = { onChange((it / step).roundToInt() * step) },
            valueRange = 0f..maximum.toFloat(), steps = maximum / step - 1, enabled = enabled,
            modifier = Modifier.fillMaxWidth().semantics {
                contentDescription = label
                stateDescription = valueLabel
            })
    }
}
