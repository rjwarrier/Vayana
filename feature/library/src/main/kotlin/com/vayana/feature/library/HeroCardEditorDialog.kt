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
    val topDp: Int = 8, val bottomDp: Int = 8, val leftDp: Int = 16, val rightDp: Int = 16)

@Composable
internal fun HeroCardEditorDialog(
    initial: HeroCardPreferences,
    onDismiss: () -> Unit,
    onSave: suspend (HeroCardPreferences) -> Unit,
) {
    var showWeek by rememberSaveable { mutableStateOf(initial.showWeek) }
    var gap by rememberSaveable { mutableIntStateOf(initial.verticalGapDp) }
    var top by rememberSaveable { mutableIntStateOf(initial.topDp) }
    var bottom by rememberSaveable { mutableIntStateOf(initial.bottomDp) }
    var left by rememberSaveable { mutableIntStateOf(initial.leftDp) }
    var right by rememberSaveable { mutableIntStateOf(initial.rightDp) }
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
                HeroDimensionSlider(stringResource(R.string.desk_hero_vertical_gap), gap, 24, !saving) { gap = it }
                HorizontalDivider()
                Text(stringResource(R.string.desk_hero_margins), style = MaterialTheme.typography.titleSmall)
                HeroDimensionSlider(stringResource(R.string.desk_hero_margin_top), top, 32, !saving) { top = it }
                HeroDimensionSlider(stringResource(R.string.desk_hero_margin_bottom), bottom, 32, !saving) { bottom = it }
                HeroDimensionSlider(stringResource(R.string.desk_hero_margin_left), left, 32, !saving) { left = it }
                HeroDimensionSlider(stringResource(R.string.desk_hero_margin_right), right, 32, !saving) { right = it }
                if (failed) Text(stringResource(R.string.desk_hero_save_failed), color = MaterialTheme.colorScheme.error)
            }
        },
        confirmButton = {
            TextButton(enabled = !saving, onClick = {
                saving = true
                failed = false
                scope.launch {
                    try {
                        onSave(HeroCardPreferences(showWeek, gap, top, bottom, left, right))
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
private fun HeroDimensionSlider(label: String, value: Int, maximum: Int, enabled: Boolean, onChange: (Int) -> Unit) {
    val valueLabel = stringResource(R.string.desk_hero_gap_value, value)
    Column(verticalArrangement = Arrangement.spacedBy(Spacing.sm)) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(Spacing.md)) {
            Text(label, modifier = Modifier.weight(1f))
            Text(valueLabel, color = MaterialTheme.colorScheme.primary)
        }
        Slider(value = value.toFloat(), onValueChange = { onChange((it / 2).roundToInt() * 2) },
            valueRange = 0f..maximum.toFloat(), steps = maximum / 2 - 1, enabled = enabled,
            modifier = Modifier.fillMaxWidth().semantics {
                contentDescription = label
                stateDescription = valueLabel
            })
    }
}
