package com.vayana.feature.library

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.KeyboardArrowDown
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.vayana.core.designsystem.theme.isMonochromeEink
import com.vayana.core.designsystem.tokens.Sizes
import com.vayana.core.designsystem.tokens.Spacing
import com.vayana.core.resources.R

/** Small visual controls inside full-size, non-overlapping touch targets. */
@OptIn(ExperimentalLayoutApi::class, ExperimentalMaterial3Api::class)
@Composable
internal fun DeskChartControls(canFilter: Boolean, localOnly: Boolean, onDevice: (Boolean) -> Unit,
    mode: Int, styles: List<String>, onStyle: (Int) -> Unit) {
    val eink = isMonochromeEink()
    val touchTarget = if (eink) Sizes.touchTargetEink else Sizes.touchTarget
    FlowRow(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween,
        verticalArrangement = Arrangement.spacedBy(Spacing.xs)) {
        if (canFilter) {
            var expanded by remember { mutableStateOf(false) }
            val devices = listOf(stringResource(R.string.desk_chart_this_device), stringResource(R.string.desk_chart_all_devices))
            Box {
                TextButton(onClick = { expanded = true }, modifier = Modifier.heightIn(min = touchTarget),
                    contentPadding = PaddingValues(horizontal = Spacing.xs),
                    colors = ButtonDefaults.textButtonColors(contentColor = MaterialTheme.colorScheme.onSurfaceVariant)) {
                    Text(devices[if (localOnly) 0 else 1], modifier = Modifier.weight(1f, fill = false),
                        style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.SemiBold)
                    Spacer(Modifier.width(Spacing.xs))
                    Icon(Icons.Default.KeyboardArrowDown, contentDescription = null, modifier = Modifier.size(Sizes.iconSmall))
                }
                DropdownMenu(expanded = expanded, onDismissRequest = { expanded = false }) {
                    devices.forEachIndexed { index, label ->
                        val active = localOnly == (index == 0)
                        DropdownMenuItem(text = { Text(label) },
                            trailingIcon = { if (active) Icon(Icons.Default.Check, contentDescription = null) },
                            modifier = Modifier.semantics { selected = active },
                            onClick = { onDevice(index == 0); expanded = false })
                    }
                }
            }
        }
        Row(Modifier.selectableGroup()) {
            styles.forEachIndexed { index, label ->
                val active = mode == index
                val ink = when {
                    active && eink -> MaterialTheme.colorScheme.inverseOnSurface
                    active -> MaterialTheme.colorScheme.onSecondaryContainer
                    else -> MaterialTheme.colorScheme.onSurfaceVariant
                }
                val fill = if (eink) MaterialTheme.colorScheme.inverseSurface else MaterialTheme.colorScheme.secondaryContainer
                TooltipBox(positionProvider = TooltipDefaults.rememberPlainTooltipPositionProvider(),
                    tooltip = { PlainTooltip { Text(label) } }, state = rememberTooltipState()) {
                    Box(Modifier.size(touchTarget).selectable(selected = active, role = Role.RadioButton,
                        onClick = { onStyle(index) }).semantics { contentDescription = label },
                        contentAlignment = Alignment.Center) {
                        Box(Modifier.size(32.dp).then(if (active) Modifier.background(fill, RoundedCornerShape(8.dp)) else Modifier),
                            contentAlignment = Alignment.Center) {
                            Canvas(Modifier.size(18.dp)) {
                                val stroke = 1.8.dp.toPx()
                                when (index) {
                                    0 -> drawPath(Path().apply {
                                        moveTo(0f, size.height * .8f)
                                        lineTo(size.width * .33f, size.height * .45f)
                                        lineTo(size.width * .6f, size.height * .6f)
                                        lineTo(size.width, size.height * .15f)
                                    }, ink, style = Stroke(stroke, cap = StrokeCap.Round))
                                    1 -> listOf(.45f, .75f, 1f).forEachIndexed { column, fraction ->
                                        val width = size.width / 5
                                        val height = size.height * fraction
                                        drawRect(ink, Offset(column * size.width * .4f, size.height - height), Size(width, height))
                                    }
                                    else -> repeat(9) { cell ->
                                        val edge = size.width / 4
                                        drawRect(ink, Offset((cell % 3) * size.width * .375f, (cell / 3) * size.height * .375f),
                                            Size(edge, edge), style = if (cell % 2 == 0) Stroke(stroke / 2) else androidx.compose.ui.graphics.drawscope.Fill)
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
