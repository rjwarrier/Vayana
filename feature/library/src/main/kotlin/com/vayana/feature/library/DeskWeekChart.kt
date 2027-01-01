package com.vayana.feature.library

import androidx.compose.animation.Crossfade
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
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
import androidx.compose.ui.unit.LayoutDirection
import com.vayana.core.designsystem.theme.isMonochromeEink
import com.vayana.core.designsystem.theme.vayanaTween
import com.vayana.core.designsystem.tokens.*
import com.vayana.core.resources.R
import java.time.format.DateTimeFormatter
import java.time.format.TextStyle

/** The last seven days. Tapping the graph switches its type: bars, line, curve, then heatmap. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun DeskWeekChart(days: List<DeskReadingDay>, goal: Int, verticalGap: Dp = Spacing.xs,
    extraHeight: Dp = 0.dp, splitKelviTime: Boolean = false,
    thisDeviceDays: List<DeskReadingDay> = emptyList(), unassignedDays: List<DeskReadingDay> = emptyList()) {
    if (days.size != 7) return
    var mode by rememberSaveable { mutableIntStateOf(1) }
    var localOnly by rememberSaveable { mutableStateOf(false) }
    val canFilter = thisDeviceDays.size == 7 && thisDeviceDays.map { it.date } == days.map { it.date }
    val chartDays = if (localOnly && canFilter) thisDeviceDays else days
    val shownMode = if (splitKelviTime && mode >= 2) 1 else mode
    val labels = listOf(R.string.statistics_chart_line, R.string.statistics_chart_bars, R.string.desk_chart_heatmap, R.string.desk_chart_curve)
    val locale = LocalConfiguration.current.locales[0]
    val dateFormat = remember(locale) { DateTimeFormatter.ofPattern("EEE, d MMM", locale) }
    val descriptions = chartDays.map {
        if (splitKelviTime) stringResource(R.string.desk_chart_source_summary, it.date.format(dateFormat), it.vayanaMinutes, it.kelviMinutes)
        else stringResource(R.string.desk_chart_day_summary, it.date.format(dateFormat), it.minutes)
    }
    val hint = stringResource(R.string.desk_chart_hint)
    val averageMinutes = (chartDays.sumOf { it.seconds } / 7.0 / 60.0).roundToInt()
    val averageLabel = stringResource(R.string.desk_chart_average, averageMinutes)
    val goalLabel = if (goal > 0) stringResource(R.string.desk_chart_goal, goal) else ""
    val view = stringResource(labels[shownMode])
    val scope = stringResource(if (localOnly && canFilter) R.string.desk_chart_this_device else R.string.desk_chart_all_devices)
    val unknownReading = unassignedDays.any { if (splitKelviTime) it.vayanaSeconds > 0 || it.kelviSeconds > 0 else it.seconds > 0 }
    // Two sources need room for two rows of labels.
    val chartHeight = maxOf(if (splitKelviTime) 104.dp else 64.dp, 56.dp * LocalDensity.current.fontScale) + extraHeight.coerceAtLeast(0.dp)
    val next = {
        mode = when (shownMode) {
            1 -> 0
            0 -> if (splitKelviTime) 1 else 3
            3 -> 2
            else -> 1
        }
    }
    // The header's touch target already leaves air around its text, so the inner gaps stay small.
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(minOf(verticalGap, Spacing.xs))) {
        DeskChartHeader(
            average = if (splitKelviTime) null else stringResource(R.string.desk_chart_daily_average, averageMinutes),
            heading = stringResource(R.string.desk_last_seven_days).let {
                if (splitKelviTime) stringResource(R.string.desk_chart_split_heading, it) else it
            }, canFilter, localOnly, { localOnly = it })
        Surface(shape = RoundedCornerShape(Radii.medium),
            color = Color.Transparent,
            modifier = Modifier.fillMaxWidth()
                .clip(RoundedCornerShape(Radii.medium)).clickable(onClickLabel = hint, onClick = next)
                .semantics {
                contentDescription = descriptions.joinToString("; ") + ". " +
                    (if (splitKelviTime) "" else "$averageLabel. $goalLabel. ") + hint
                stateDescription = if (canFilter) "$scope, $view" else view
            }) {
            Crossfade(targetState = shownMode, animationSpec = vayanaTween(), label = "DeskWeekChart") { chartMode ->
                DeskWeekPlot(chartDays, chartMode, Modifier.fillMaxWidth().height(chartHeight)
                    .then(if (chartMode == 2) Modifier.padding(Spacing.sm) else Modifier), splitKelviTime)
            }
        }
        val todayLabel = stringResource(R.string.desk_chart_today)
        val dayStyle = MaterialTheme.typography.labelSmall
        val dayMeasurer = rememberTextMeasurer()
        BoxWithConstraints(Modifier.fillMaxWidth()) {
            val cellWidth = with(LocalDensity.current) { (maxWidth / 7).roundToPx() }
            val fullLabels = chartDays.mapIndexed { index, day ->
                if (index == chartDays.lastIndex) todayLabel else day.date.dayOfWeek.getDisplayName(TextStyle.SHORT, locale)
            }
            val useNarrowLabels = fullLabels.any { dayMeasurer.measure(it, style = dayStyle, maxLines = 1).size.width > cellWidth }
            Row(Modifier.fillMaxWidth()) {
                chartDays.forEachIndexed { index, day ->
                    Column(Modifier.weight(1f).clearAndSetSemantics {
                        contentDescription = descriptions[index] + if (index == chartDays.lastIndex) ". $todayLabel" else ""
                    }, horizontalAlignment = Alignment.CenterHorizontally) {
                        Text(if (useNarrowLabels) day.date.dayOfWeek.getDisplayName(TextStyle.NARROW, locale) else fullLabels[index],
                            style = dayStyle, color = if (index == chartDays.lastIndex) MaterialTheme.colorScheme.onSurface
                                else MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
            }
        }
        if (splitKelviTime) FlowRow(Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(Spacing.lg), verticalArrangement = Arrangement.spacedBy(Spacing.xs)) {
            DeskChartGuideLabel(stringResource(R.string.desk_chart_vayana_source), MaterialTheme.colorScheme.primary, dashed = false)
            DeskChartGuideLabel(stringResource(R.string.desk_chart_kelvi_source), MaterialTheme.colorScheme.secondary, dashed = true)
        }
        if (chartDays.all { if (splitKelviTime) it.vayanaSeconds == 0L && it.kelviSeconds == 0L else it.seconds == 0L }) Text(stringResource(R.string.desk_chart_empty),
            style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        // Only the This device view leaves that reading out.
        if (canFilter && localOnly && unknownReading) Text(stringResource(R.string.desk_chart_unknown_device_hint),
            style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

@Composable
private fun DeskChartGuideLabel(label: String, color: Color, dashed: Boolean) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Spacing.xs)) {
        Canvas(Modifier.width(16.dp).height(8.dp)) {
            drawLine(color, Offset(0f, size.height / 2), Offset(size.width, size.height / 2),
                strokeWidth = 1.5.dp.toPx(), cap = StrokeCap.Round,
                pathEffect = if (dashed) PathEffect.dashPathEffect(floatArrayOf(5.dp.toPx(), 3.dp.toPx())) else null)
        }
        Text(label, style = MaterialTheme.typography.labelSmall, color = color)
    }
}

@Composable
private fun DeskWeekPlot(days: List<DeskReadingDay>, mode: Int, modifier: Modifier, splitKelviTime: Boolean = false) {
    val accent = MaterialTheme.colorScheme.primary
    val kelviColor = MaterialTheme.colorScheme.secondary
    val grid = MaterialTheme.colorScheme.outlineVariant
    val paper = MaterialTheme.colorScheme.surfaceContainerHigh
    val labels = days.map { stringResource(R.string.desk_chart_day_minutes, if (splitKelviTime) it.vayanaMinutes else it.minutes) }
    val kelviLabels = if (splitKelviTime) days.map { stringResource(R.string.desk_chart_day_minutes, it.kelviMinutes) } else emptyList()
    val labelStyle = MaterialTheme.typography.labelSmall.copy(
        color = MaterialTheme.colorScheme.onSurface, fontWeight = FontWeight.Medium, textAlign = TextAlign.Center)
    val textMeasurer = rememberTextMeasurer(cacheSize = 16)
    val monochrome = isMonochromeEink()
    val pointColor = if (monochrome) accent else lerp(accent, Color.Black, .30f)
    // Today stands out from the days before it; E-Ink keeps one solid ink.
    val pastBar = if (monochrome) accent else accent.copy(alpha = .55f).compositeOver(paper)
    val maximum = if (splitKelviTime) maxOf(days.maxOf { maxOf(it.vayanaSeconds, it.kelviSeconds) }, 60L).toFloat()
        else maxOf(days.maxOf { it.seconds }, 60L).toFloat()
    Canvas(modifier) {
        val leftEdge = if (mode == 2) 1.dp.toPx() else 0f
        val rightEdge = size.width - leftEdge
        val cell = (rightEdge - leftEdge) / 7
        fun dayCenter(index: Int) = leftEdge + cell * (if (layoutDirection == LayoutDirection.Rtl) 6 - index + .5f else index + .5f)
        val layouts = labels.mapIndexed { index, label -> textMeasurer.measure(label,
            style = if (index == days.lastIndex) labelStyle.copy(fontWeight = FontWeight.Bold) else labelStyle,
            constraints = Constraints(maxWidth = (cell - 4.dp.toPx()).toInt().coerceAtLeast(1)),
            maxLines = 2, overflow = TextOverflow.Ellipsis) }
        val kelviLayouts = kelviLabels.map { textMeasurer.measure(it, style = labelStyle,
            constraints = Constraints(maxWidth = (cell - 4.dp.toPx()).toInt().coerceAtLeast(1)),
            maxLines = 2, overflow = TextOverflow.Ellipsis) }
        val top = if (mode == 2) 2.dp.toPx() else 0f
        // Zero values need room for the full point above the edge, just like positive values.
        val bottom = size.height - when (mode) { 0 -> 8.dp; 1 -> 1.dp; 3 -> 12.dp; else -> 6.dp }.toPx()
        val height = bottom - top
        // Keep the highest mark and its label comfortably inside the top edge.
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
        when (mode) {
            0 -> {
                fun sourcePoints(seconds: (DeskReadingDay) -> Long) = days.mapIndexed { index, day ->
                    Offset(dayCenter(index), bottom - seconds(day) / plotMaximum * height)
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
                    points.forEachIndexed { index, point -> dataLabel(index, point.x, point.y) }
                }
            }
            1 -> {
                fun barHeight(seconds: Long) = if (seconds > 0) maxOf(3.dp.toPx(), seconds / plotMaximum * height) else 0f
                fun bar(x: Float, width: Float, seconds: Long, color: Color, outline: Boolean = false) {
                    val h = barHeight(seconds)
                    if (h > 0) {
                        val origin = Offset(x - width / 2, bottom - h)
                        val dimensions = Size(width, h)
                        val corner = CornerRadius(minOf(12.dp.toPx(), width / 3, h / 2))
                        drawRoundRect(if (outline) paper else color, origin, dimensions, corner)
                        if (outline) drawRoundRect(color, origin, dimensions, corner,
                            style = Stroke(1.5.dp.toPx(), pathEffect = PathEffect.dashPathEffect(floatArrayOf(4.dp.toPx(), 2.dp.toPx()))))
                    } else drawLine(color, Offset(x - width / 2, bottom), Offset(x + width / 2, bottom), 2.dp.toPx())
                }
                days.forEachIndexed { index, day ->
                    val x = dayCenter(index)
                    if (splitKelviTime) {
                        val direction = if (layoutDirection == LayoutDirection.Rtl) -1 else 1
                        bar(x - direction * cell * .16f, cell * .25f, day.vayanaSeconds, accent)
                        bar(x + direction * cell * .16f, cell * .25f, day.kelviSeconds, kelviColor, outline = true)
                    } else bar(x, cell - 10.dp.toPx(), day.seconds, if (index == days.lastIndex) accent else pastBar)
                }
                days.forEachIndexed { index, day ->
                    val x = dayCenter(index)
                    if (splitKelviTime) {
                        val y = bottom - barHeight(day.vayanaSeconds)
                        val otherY = bottom - barHeight(day.kelviSeconds)
                        val (vayanaTop, kelviTop) = deskSourceLabelTops(y, otherY,
                            layouts[index].size.height.toFloat(), kelviLayouts[index].size.height.toFloat(),
                            size.height - 2.dp.toPx(), 6.dp.toPx())
                        dataLabel(index, x, y, ink = accent, topOverride = vayanaTop)
                        dataLabel(index, x, otherY, ink = kelviColor, text = kelviLayouts[index], topOverride = kelviTop)
                    } else dataLabel(index, x, bottom - barHeight(day.seconds))
                }
            }
            3 -> {
                val points = days.mapIndexed { index, day -> Offset(dayCenter(index), bottom - day.seconds / plotMaximum * height) }
                    .sortedBy { it.x }
                // Level at every day, so the curve never rises above or dips below the days it joins.
                val curve = Path().apply {
                    moveTo(0f, points.first().y)
                    lineTo(points.first().x, points.first().y)
                    points.zipWithNext { from, to ->
                        val middle = (from.x + to.x) / 2
                        cubicTo(middle, from.y, middle, to.y, to.x, to.y)
                    }
                    lineTo(size.width, points.last().y)
                }
                if (!monochrome) drawPath(Path().apply {
                    addPath(curve)
                    lineTo(size.width, size.height)
                    lineTo(0f, size.height)
                    close()
                }, accent.copy(alpha = .22f))
                drawPath(curve, accent, style = Stroke(width = 2.5.dp.toPx()))
                val today = Offset(dayCenter(days.lastIndex), bottom - days.last().seconds / plotMaximum * height)
                drawCircle(paper, 5.dp.toPx(), today)
                drawCircle(accent, 5.dp.toPx(), today, style = Stroke(2.5.dp.toPx()))
                days.forEachIndexed { index, day ->
                    dataLabel(index, dayCenter(index), bottom - day.seconds / plotMaximum * height, background = false)
                }
            }
            else -> days.forEachIndexed { index, day ->
                val center = Offset(dayCenter(index), size.height / 2)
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
