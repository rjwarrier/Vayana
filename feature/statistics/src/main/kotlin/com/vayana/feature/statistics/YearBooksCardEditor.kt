package com.vayana.feature.statistics

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import com.vayana.core.designsystem.tokens.Spacing
import com.vayana.core.resources.R
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import kotlin.math.roundToInt

@Composable
internal fun YearBooksCardEditor(initial: YearBooksCardPreferences, initialGoal: Int, onDismiss: () -> Unit,
    onSave: suspend (YearBooksCardPreferences, Int) -> Unit) {
    var encoded by rememberSaveable { mutableStateOf(initial.encode()) }
    val value = remember(encoded) { YearBooksCardPreferences.decode(encoded) }
    var goal by rememberSaveable { mutableIntStateOf(initialGoal) }
    var saving by remember { mutableStateOf(false) }
    var failed by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    fun change(next: YearBooksCardPreferences) { encoded = next.encode() }
    AlertDialog(onDismissRequest = { if (!saving) onDismiss() },
        title = { Text(stringResource(R.string.statistics_year_card_customize)) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(Spacing.md)) {
                Text(stringResource(R.string.statistics_year_card_editor_note), style = MaterialTheme.typography.bodySmall)
                YearEditorChoices(stringResource(R.string.statistics_year_card_layout), YearBooksLayout.entries,
                    value.layout, !saving, { stringResource(when (it) {
                        YearBooksLayout.LIST -> R.string.statistics_year_card_layout_list
                        YearBooksLayout.COVERS -> R.string.statistics_year_card_layout_covers
                        YearBooksLayout.SUMMARY -> R.string.statistics_year_card_layout_summary
                    }) }) { change(value.copy(layout = it)) }
                if (value.layout != YearBooksLayout.SUMMARY) {
                    YearEditorChoices(stringResource(R.string.statistics_year_card_sort), YearBooksSort.entries,
                        value.sort, !saving, { stringResource(when (it) {
                            YearBooksSort.NEWEST -> R.string.statistics_year_card_sort_newest
                            YearBooksSort.OLDEST -> R.string.statistics_year_card_sort_oldest
                            YearBooksSort.TITLE -> R.string.statistics_year_card_sort_title
                            YearBooksSort.RATING -> R.string.statistics_year_card_sort_rating
                        }) }) { change(value.copy(sort = it)) }
                    YearEditorChoices(stringResource(R.string.statistics_year_card_filter), YearBooksFormat.entries,
                        value.format, !saving, { stringResource(it.labelRes()) }) { change(value.copy(format = it)) }
                    YearEditorSlider(stringResource(R.string.statistics_year_card_limit), value.bookLimit, 1, 24, 1, !saving) {
                        change(value.copy(bookLimit = it))
                    }
                }
                HorizontalDivider()
                YearEditorSwitch(stringResource(R.string.statistics_year_card_show_summary), value.showSummary, !saving) { change(value.copy(showSummary = it)) }
                YearEditorSwitch(stringResource(R.string.statistics_year_card_show_formats), value.showFormats, !saving) { change(value.copy(showFormats = it)) }
                YearEditorSwitch(stringResource(R.string.statistics_year_card_show_chart), value.showChart, !saving) { change(value.copy(showChart = it)) }
                if (value.showChart) YearEditorSlider(stringResource(R.string.statistics_year_card_chart_height), value.chartHeight, 32, 160, 8, !saving) {
                    change(value.copy(chartHeight = it))
                }
                YearEditorSwitch(stringResource(R.string.statistics_year_card_show_goal), value.showGoal, !saving) { change(value.copy(showGoal = it)) }
                if (value.showGoal) YearEditorSlider(stringResource(R.string.statistics_year_card_goal), goal, 0, 100, 1, !saving) { goal = it }
                if (value.layout != YearBooksLayout.SUMMARY) {
                    HorizontalDivider()
                    YearEditorSwitch(stringResource(R.string.statistics_year_card_show_covers), value.showCovers, !saving) { change(value.copy(showCovers = it)) }
                    YearEditorSwitch(stringResource(R.string.statistics_year_card_show_authors), value.showAuthors, !saving) { change(value.copy(showAuthors = it)) }
                    YearEditorSwitch(stringResource(R.string.statistics_year_card_show_dates), value.showDates, !saving) { change(value.copy(showDates = it)) }
                    YearEditorSwitch(stringResource(R.string.statistics_year_card_show_ratings), value.showRatings, !saving) { change(value.copy(showRatings = it)) }
                }
                HorizontalDivider()
                YearEditorSwitch(stringResource(R.string.statistics_year_card_show_review), value.showReview, !saving) { change(value.copy(showReview = it)) }
                YearEditorSwitch(stringResource(R.string.statistics_year_card_compact), value.compact, !saving) { change(value.copy(compact = it)) }
                TextButton(enabled = !saving, onClick = { change(YearBooksCardPreferences()) }) {
                    Text(stringResource(R.string.statistics_year_card_reset))
                }
                if (failed) Text(stringResource(R.string.statistics_year_card_save_failed), color = MaterialTheme.colorScheme.error)
            }
        },
        confirmButton = { TextButton(enabled = !saving, onClick = {
            saving = true; failed = false
            scope.launch {
                try { onSave(value, goal); onDismiss() }
                catch (cancelled: CancellationException) { throw cancelled }
                catch (_: Exception) { failed = true }
                finally { saving = false }
            }
        }) { Text(stringResource(R.string.desk_save)) } },
        dismissButton = { TextButton(enabled = !saving, onClick = onDismiss) { Text(stringResource(R.string.desk_cancel)) } })
}

@Composable
private fun YearEditorSwitch(label: String, checked: Boolean, enabled: Boolean, onChange: (Boolean) -> Unit) {
    Row(Modifier.fillMaxWidth().heightIn(min = 56.dp).toggleable(checked, enabled = enabled, role = Role.Switch, onValueChange = onChange),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Spacing.md)) {
        Text(label, modifier = Modifier.weight(1f))
        Switch(checked, onCheckedChange = null, enabled = enabled)
    }
}

@Composable
private fun <T> YearEditorChoices(label: String, values: List<T>, selected: T, enabled: Boolean,
    title: @Composable (T) -> String, onChange: (T) -> Unit) {
    Column {
        Text(label, style = MaterialTheme.typography.titleSmall)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(Spacing.sm)) {
            values.forEach { item -> FilterChip(selected = item == selected, onClick = { onChange(item) },
                enabled = enabled, label = { Text(title(item)) }) }
        }
    }
}

@Composable
private fun YearEditorSlider(label: String, value: Int, minimum: Int, maximum: Int, step: Int, enabled: Boolean,
    onChange: (Int) -> Unit) {
    Column {
        Text("$label: $value", style = MaterialTheme.typography.titleSmall)
        Slider(value = value.toFloat(), onValueChange = {
            onChange((minimum + ((it - minimum) / step).roundToInt() * step).coerceIn(minimum, maximum))
        }, valueRange = minimum.toFloat()..maximum.toFloat(), steps = (maximum - minimum) / step - 1,
            enabled = enabled, modifier = Modifier.semantics { contentDescription = label })
    }
}
