package com.vayana.feature.library

import androidx.compose.animation.Crossfade
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.StrokeCap
import kotlin.math.roundToInt
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.graphics.compositeOver
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.Constraints
import com.vayana.core.designsystem.theme.isMonochromeEink
import com.vayana.core.designsystem.theme.vayanaTween
import com.vayana.core.designsystem.tokens.*
import com.vayana.core.resources.R
import java.time.format.DateTimeFormatter
import java.time.format.TextStyle

/** One data set, three saved views. The full chart remains the accessible view-switching target. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun DeskWeekChart(days: List<DeskReadingDay>, goal: Int, verticalGap: Dp = Spacing.xs,
    extraHeight: Dp = 0.dp, splitKelviTime: Boolean = false) {
    if (days.size != 7) return
    var mode by rememberSaveable { mutableIntStateOf(0) }
    val shownMode = if (splitKelviTime) 0 else mode
    val labels = listOf(R.string.statistics_chart_line, R.string.statistics_chart_bars, R.string.desk_chart_heatmap)
    val locale = LocalConfiguration.current.locales[0]
    val dateFormat = remember(locale) { DateTimeFormatter.ofPattern("EEE, d MMM", locale) }
    val descriptions = days.map {
        if (splitKelviTime) stringResource(R.string.desk_chart_source_summary, it.date.format(dateFormat), it.vayanaMinutes, it.kelviMinutes)
        else stringResource(R.string.desk_chart_day_summary, it.date.format(dateFormat), it.minutes)
    }
    val hint = stringResource(R.string.desk_chart_hint)
    val averageMinutes = (days.sumOf { it.seconds } / 7.0 / 60.0).roundToInt()
    val averageLabel = stringResource(R.string.desk_chart_average, averageMinutes)
    val goalLabel = if (goal > 0) stringResource(R.string.desk_chart_goal, goal) else ""
    val view = stringResource(labels[shownMode])
    val splitDescription = stringResource(R.string.desk_chart_split_description)
    val chartHeight = maxOf(96.dp, 64.dp * LocalDensity.current.fontScale) + extraHeight.coerceAtLeast(0.dp)
    val next = { mode = (mode + 1) % labels.size }
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(verticalGap)) {
        FlowRow(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween,
            verticalArrangement = Arrangement.spacedBy(verticalGap)) {
            Text(if (splitKelviTime) stringResource(R.string.desk_chart_split_heading, stringResource(R.string.desk_last_seven_days))
                else stringResource(R.string.desk_chart_heading, stringResource(R.string.desk_last_seven_days), view),
                style = MaterialTheme.typography.labelLarge, fontWeight = FontWeight.SemiBold)
            if (splitKelviTime) FlowRow(horizontalArrangement = Arrangement.spacedBy(Spacing.md),
                verticalArrangement = Arrangement.spacedBy(Spacing.xs)) {
                DeskChartGuideLabel(stringResource(R.string.desk_chart_vayana_source), MaterialTheme.colorScheme.primary, dotted = false, solid = true)
                DeskChartGuideLabel(stringResource(R.string.desk_chart_kelvi_source), MaterialTheme.colorScheme.secondary, dotted = false)
            } else if (mode != 2) FlowRow(horizontalArrangement = Arrangement.spacedBy(Spacing.sm),
                verticalArrangement = Arrangement.spacedBy(Spacing.xs)) {
                DeskChartGuideLabel(stringResource(R.string.desk_chart_average_compact, averageMinutes),
                    MaterialTheme.colorScheme.tertiary, dotted = true)
                if (goal > 0) DeskChartGuideLabel(goalLabel, MaterialTheme.colorScheme.onSurfaceVariant, dotted = false)
            }
        }
        Surface(shape = RoundedCornerShape(Radii.medium),
            color = Color.Transparent,
            border = BorderStroke(
                if (isMonochromeEink()) Strokes.hairlineEink else Strokes.outline,
                MaterialTheme.colorScheme.outline,
            ),
            modifier = Modifier.fillMaxWidth()
                .then(if (splitKelviTime) Modifier else Modifier.clickable(onClickLabel = hint, onClick = next))
                .semantics {
                contentDescription = if (splitKelviTime) splitDescription else
                    descriptions.joinToString("; ") + ". " + averageLabel + ". " + goalLabel + ". " + hint
                stateDescription = view
            }) {
            Crossfade(targetState = shownMode, animationSpec = vayanaTween(), label = "DeskWeekChart") { chartMode ->
                DeskWeekPlot(days, goal, chartMode, Modifier.fillMaxWidth().height(chartHeight)
                    .then(if (chartMode == 2) Modifier.padding(Spacing.sm) else Modifier), splitKelviTime)
            }
        }
        Row(Modifier.fillMaxWidth()) {
            days.forEachIndexed { index, day ->
                Column(Modifier.weight(1f).then(if (splitKelviTime) Modifier.clearAndSetSemantics {
                    contentDescription = descriptions[index]
                } else Modifier), horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text(if (index == days.lastIndex) stringResource(R.string.desk_chart_today)
                        else day.date.dayOfWeek.getDisplayName(TextStyle.SHORT, locale),
                        style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        }
        if (days.all { if (splitKelviTime) it.vayanaSeconds == 0L && it.kelviSeconds == 0L else it.seconds == 0L }) Text(stringResource(R.string.desk_chart_empty),
            style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

@Composable
private fun DeskChartGuideLabel(label: String, color: Color, dotted: Boolean, solid: Boolean = false) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Spacing.xs)) {
        Canvas(Modifier.width(16.dp).height(8.dp)) {
            drawLine(color, Offset(0f, size.height / 2), Offset(size.width, size.height / 2),
                strokeWidth = 1.5.dp.toPx(), cap = StrokeCap.Round,
                pathEffect = if (solid) null else PathEffect.dashPathEffect(if (dotted) floatArrayOf(.1f, 5.dp.toPx())
                    else floatArrayOf(5.dp.toPx(), 3.dp.toPx())))
        }
        Text(label, style = MaterialTheme.typography.labelSmall, color = color)
    }
}

@Composable
private fun DeskWeekPlot(days: List<DeskReadingDay>, goal: Int, mode: Int, modifier: Modifier, splitKelviTime: Boolean = false) {
    val accent = MaterialTheme.colorScheme.primary
    val kelviColor = MaterialTheme.colorScheme.secondary
    val grid = MaterialTheme.colorScheme.outlineVariant
    val tertiary = MaterialTheme.colorScheme.tertiary
    val averageSeconds = days.sumOf { it.seconds } / 7.0
    val paper = MaterialTheme.colorScheme.surfaceContainerHigh
    val labels = days.map { stringResource(R.string.desk_chart_day_minutes, if (splitKelviTime) it.vayanaMinutes else it.minutes) }
    val kelviLabels = if (splitKelviTime) days.map { stringResource(R.string.desk_chart_day_minutes, it.kelviMinutes) } else emptyList()
    val labelStyle = MaterialTheme.typography.labelSmall.copy(
        color = MaterialTheme.colorScheme.onSurface, fontWeight = FontWeight.SemiBold, textAlign = TextAlign.Center)
    val textMeasurer = rememberTextMeasurer(cacheSize = 16)
    val monochrome = isMonochromeEink()
    val pointColor = if (monochrome) accent else lerp(accent, Color.Black, .30f)
    val minorGrid = if (monochrome) grid else grid.copy(alpha = .5f)
    val maximum = if (splitKelviTime) maxOf(days.maxOf { maxOf(it.vayanaSeconds, it.kelviSeconds) }, 60L).toFloat()
        else maxOf(days.maxOf { it.seconds }, goal.coerceAtLeast(1) * 60L, 60L).toFloat()
    Canvas(modifier) {
        val leftEdge = if (mode == 2) 1.dp.toPx() else 0f
        val rightEdge = size.width - leftEdge
        val cell = (rightEdge - leftEdge) / 7
        val layouts = labels.map { textMeasurer.measure(it, style = labelStyle,
            constraints = Constraints(maxWidth = (cell - 4.dp.toPx()).toInt().coerceAtLeast(1)),
            maxLines = 2, overflow = TextOverflow.Ellipsis) }
        val kelviLayouts = kelviLabels.map { textMeasurer.measure(it, style = labelStyle,
            constraints = Constraints(maxWidth = (cell - 4.dp.toPx()).toInt().coerceAtLeast(1)),
            maxLines = 2, overflow = TextOverflow.Ellipsis) }
        val top = if (mode == 2) 2.dp.toPx() else 0f
        val gridBottom = size.height
        // Zero values need room for the full point above the border, just like positive values.
        val bottom = size.height - (if (mode == 2) 6.dp else 8.dp).toPx()
        val height = bottom - top
        // Keep the highest mark and its label comfortably inside the top grid border.
        val maxLabelHeight = maxOf(layouts.maxOfOrNull { it.size.height } ?: 0, kelviLayouts.maxOfOrNull { it.size.height } ?: 0)
        val headroom = maxOf(height * .2f, maxLabelHeight + 10.dp.toPx()).coerceAtMost(height * .6f)
        val plotMaximum = maximum / (1f - headroom / height)
        fun dataLabel(index: Int, x: Float, y: Float, centered: Boolean = false,
            background: Boolean = true, ink: Color = labelStyle.color,
            text: TextLayoutResult = layouts[index], topOverride: Float? = null) {
            val left = (x - text.size.width / 2f).coerceIn(0f, (size.width - text.size.width).coerceAtLeast(0f))
            val labelTop = topOverride ?: if (centered) y - text.size.height / 2f else y - text.size.height - 6.dp.toPx()
            val pad = 2.dp.toPx()
            if (background) drawRoundRect(paper, Offset(left - pad, labelTop - pad),
                Size(text.size.width + pad * 2, text.size.height + pad * 2), CornerRadius(pad))
            drawText(textLayoutResult = text, color = ink, topLeft = Offset(left, labelTop))
        }
        if (mode != 2) {
            val minorWidth = if (monochrome) .75.dp.toPx() else .5.dp.toPx()
            val step = cell / 4f
            // Uniform graph-paper guides stay behind the data instead of competing with it.
            repeat(29) { column ->
                val x = leftEdge + step * column
                drawLine(minorGrid, Offset(x, top), Offset(x, gridBottom), minorWidth)
            }
            repeat((gridBottom / step).toInt() + 1) { row ->
                val y = gridBottom - step * row
                drawLine(minorGrid, Offset(leftEdge, y), Offset(rightEdge, y), minorWidth)
            }
            // The rounded surface border is the grid boundary; no second inset frame.
        }
        fun goalGuide() {
            if (goal <= 0) return
            val y = bottom - goal * 60f / plotMaximum * height
            drawLine(labelStyle.color.copy(alpha = if (monochrome) 1f else .5f),
                Offset(leftEdge, y), Offset(rightEdge, y), strokeWidth = 1.dp.toPx(),
                pathEffect = PathEffect.dashPathEffect(floatArrayOf(5.dp.toPx(), 3.dp.toPx())))
        }
        fun averageGuide() {
            val y = bottom - (averageSeconds / plotMaximum * height).toFloat()
            drawLine(tertiary, Offset(leftEdge, y), Offset(rightEdge, y),
                strokeWidth = 1.5.dp.toPx(), cap = StrokeCap.Round,
                pathEffect = PathEffect.dashPathEffect(floatArrayOf(.1f, 5.dp.toPx())))
        }
        when (mode) {
            0 -> {
                fun sourcePoints(seconds: (DeskReadingDay) -> Long) = days.mapIndexed { index, day ->
                    Offset(leftEdge + cell * (index + .5f), bottom - seconds(day) / plotMaximum * height)
                }
                val points = sourcePoints { if (splitKelviTime) it.vayanaSeconds else it.seconds }
                val path = Path().apply {
                    moveTo(points.first().x, points.first().y)
                    points.drop(1).forEach { point -> lineTo(point.x, point.y) }
                }
                drawPath(path, accent, style = Stroke(width = 2.5.dp.toPx()))
                points.forEachIndexed { index, point ->
                    drawCircle(pointColor, if (index == days.lastIndex) 5.dp.toPx() else 4.dp.toPx(), point)
                }
                if (splitKelviTime) {
                    val kelviPoints = sourcePoints { it.kelviSeconds }
                    val kelviPath = Path().apply {
                        moveTo(kelviPoints.first().x, kelviPoints.first().y)
                        kelviPoints.drop(1).forEach { point -> lineTo(point.x, point.y) }
                    }
                    drawPath(kelviPath, kelviColor, style = Stroke(width = 2.5.dp.toPx(),
                        pathEffect = PathEffect.dashPathEffect(floatArrayOf(6.dp.toPx(), 4.dp.toPx()))))
                    kelviPoints.forEachIndexed { index, point ->
                        val radius = if (index == days.lastIndex) 5.dp.toPx() else 4.dp.toPx()
                        drawCircle(paper, radius, point)
                        drawCircle(kelviColor, radius, point, style = Stroke(2.dp.toPx()))
                    }
                    points.forEachIndexed { index, point ->
                        val other = kelviPoints[index]
                        val (vayanaTop, kelviTop) = deskSourceLabelTops(point.y, other.y,
                            layouts[index].size.height.toFloat(), kelviLayouts[index].size.height.toFloat(),
                            size.height - 2.dp.toPx(), 6.dp.toPx())
                        dataLabel(index, point.x, point.y, ink = accent, topOverride = vayanaTop)
                        dataLabel(index, other.x, other.y, ink = kelviColor, text = kelviLayouts[index], topOverride = kelviTop)
                    }
                } else {
                    goalGuide()
                    averageGuide()
                    points.forEachIndexed { index, point -> dataLabel(index, point.x, point.y) }
                }
            }
            1 -> {
                days.forEachIndexed { index, day ->
                    val barHeight = if (day.seconds > 0) maxOf(3.dp.toPx(), day.seconds / plotMaximum * height) else 0f
                    if (barHeight > 0) drawRoundRect(accent, Offset(leftEdge + cell * index + cell * .23f, bottom - barHeight),
                        Size(cell * .54f, barHeight), CornerRadius(3.dp.toPx()))
                    else drawLine(grid, Offset(leftEdge + cell * (index + .3f), bottom), Offset(leftEdge + cell * (index + .7f), bottom), 3.dp.toPx())
                }
                goalGuide()
                averageGuide()
                days.forEachIndexed { index, day ->
                    val barHeight = if (day.seconds > 0) maxOf(3.dp.toPx(), day.seconds / plotMaximum * height) else 0f
                    dataLabel(index, leftEdge + cell * (index + .5f), bottom - barHeight)
                }
            }
            else -> days.forEachIndexed { index, day ->
                val center = Offset(leftEdge + cell * (index + .5f), size.height / 2)
                val radius = minOf(cell * .33f, size.height * .34f)
                val fraction = (day.seconds / maximum).coerceIn(0f, 1f)
                drawCircle(grid, radius, center, style = Stroke(1.5.dp.toPx()))
                if (day.seconds > 0) {
                    if (monochrome) {
                        drawCircle(accent, radius * (.25f + fraction * .75f), center)
                    } else drawCircle(accent.copy(alpha = .2f + fraction * .8f), radius, center)
                } else drawCircle(paper, radius - 1.5.dp.toPx(), center)
                if (index == days.lastIndex) drawCircle(accent, radius + 3.dp.toPx(), center, style = Stroke(1.5.dp.toPx()))
                val fill = when {
                    day.seconds == 0L -> paper
                    monochrome -> accent
                    else -> accent.copy(alpha = .2f + fraction * .8f).compositeOver(paper)
                }
                val ink = if (fill.luminance() > .179f) Color.Black else Color.White
                dataLabel(index, center.x, center.y, centered = true, background = false, ink = ink)
            }
        }
    }
}
