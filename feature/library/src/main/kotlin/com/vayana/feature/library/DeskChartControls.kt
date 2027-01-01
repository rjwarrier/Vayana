package com.vayana.feature.library

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.vayana.core.designsystem.theme.isMonochromeEink
import com.vayana.core.designsystem.tokens.Sizes
import com.vayana.core.designsystem.tokens.Spacing
import com.vayana.core.designsystem.tokens.Strokes
import com.vayana.core.resources.R

/** The week's average and the device scope on one row when they fit. The chart itself switches its style. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun DeskChartHeader(average: String?, heading: String, canFilter: Boolean, localOnly: Boolean,
    onDevice: (Boolean) -> Unit) {
    val touchTarget = if (isMonochromeEink()) Sizes.touchTargetEink else Sizes.touchTarget
    FlowRow(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
        FlowRow(Modifier.align(Alignment.CenterVertically), horizontalArrangement = Arrangement.spacedBy(Spacing.sm)) {
            if (average != null) Text(average, Modifier.alignByBaseline(), style = MaterialTheme.typography.titleSmall,
                fontWeight = FontWeight.Bold)
            Text(heading, Modifier.alignByBaseline(),
                style = if (average != null) MaterialTheme.typography.labelMedium else MaterialTheme.typography.titleSmall,
                color = if (average != null) MaterialTheme.colorScheme.onSurfaceVariant else MaterialTheme.colorScheme.onSurface)
        }
        if (canFilter) Row(Modifier.selectableGroup()) {
            DeskDeviceChip(stringResource(R.string.desk_chart_this_short), stringResource(R.string.desk_chart_this_device),
                localOnly, touchTarget) { onDevice(true) }
            DeskDeviceChip(stringResource(R.string.desk_chart_all_short), stringResource(R.string.desk_chart_all_devices),
                !localOnly, touchTarget) { onDevice(false) }
        }
    }
}

/** A small chip in a full-size touch target; screen readers hear the full device scope. */
@Composable
private fun DeskDeviceChip(label: String, description: String, active: Boolean, touchTarget: Dp, onClick: () -> Unit) {
    val colors = MaterialTheme.colorScheme
    val eink = isMonochromeEink()
    Box(Modifier.defaultMinSize(minWidth = touchTarget, minHeight = touchTarget)
        .selectable(selected = active, interactionSource = null, indication = null, role = Role.RadioButton, onClick = onClick)
        .semantics { contentDescription = description }.padding(start = Spacing.sm),
        contentAlignment = Alignment.CenterEnd) {
        Surface(shape = CircleShape,
            color = if (!active) Color.Transparent else if (eink) colors.inverseSurface else colors.secondaryContainer,
            contentColor = if (!active) colors.onSurfaceVariant else if (eink) colors.inverseOnSurface else colors.onSecondaryContainer,
            border = if (active) null else BorderStroke(if (eink) Strokes.hairlineEink else Strokes.hairline, deskRuleColor())) {
            Text(label, Modifier.padding(horizontal = Spacing.md, vertical = 6.dp), style = MaterialTheme.typography.labelMedium)
        }
    }
}
