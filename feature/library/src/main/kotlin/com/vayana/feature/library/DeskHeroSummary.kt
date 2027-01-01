package com.vayana.feature.library

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Check
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.coerceIn
import androidx.compose.ui.unit.dp
import com.vayana.core.designsystem.theme.isMonochromeEink
import com.vayana.core.designsystem.theme.vayanaTween
import com.vayana.core.designsystem.tokens.Sizes
import com.vayana.core.designsystem.tokens.Spacing
import com.vayana.core.designsystem.tokens.Strokes
import com.vayana.core.resources.R

/** Today's minutes in a ring that fills towards the goal, beside the figures, or above them when space is short. */
@Composable
internal fun DeskHeroSummary(minutes: Int, goal: Int, onGoal: (() -> Unit)?, figures: DeskDashboardFigures,
    onDetails: (() -> Unit)?, modifier: Modifier = Modifier, splitKelviTime: Boolean = false,
    vayanaMinutes: Int = minutes, kelviMinutes: Int = 0, kelviIncludedInGoal: Boolean = false) {
    BoxWithConstraints(modifier.fillMaxWidth()) {
        val fontScale = LocalDensity.current.fontScale
        val available = maxWidth
        val ring = (maxWidth * .3f).coerceIn(104.dp, 120.dp)
        val gap = if (maxWidth < 400.dp) Spacing.lg else Spacing.xl
        val details: @Composable (Modifier) -> Unit = { space ->
            Column(space, verticalArrangement = Arrangement.spacedBy(2.dp)) {
                DeskGoalStatus(minutes, goal, vayanaOnly = splitKelviTime && !kelviIncludedInGoal)
                if (splitKelviTime) {
                    Text(stringResource(R.string.desk_hero_vayana_minutes, vayanaMinutes),
                        style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Text(stringResource(R.string.desk_hero_kelvi_minutes, kelviMinutes),
                        style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                DeskDashboardStats(figures, onDetails)
            }
        }
        if (maxWidth - ring - gap >= 170.dp * fontScale) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(gap)) {
                DeskGoalRing(minutes, goal, ring, onGoal)
                details(Modifier.weight(1f))
            }
        } else Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(Spacing.sm)) {
            DeskGoalRing(minutes, goal, (112.dp * fontScale).coerceIn(ring, minOf(192.dp, available)), onGoal)
            details(Modifier.fillMaxWidth())
        }
    }
}

@Composable
private fun DeskGoalRing(minutes: Int, goal: Int, diameter: Dp, onGoal: (() -> Unit)?) {
    val accent = MaterialTheme.colorScheme.primary
    val monochrome = isMonochromeEink()
    val track = if (monochrome) MaterialTheme.colorScheme.outline else accent.copy(alpha = .16f)
    val fraction by animateFloatAsState(if (goal > 0) (minutes.toFloat() / goal).coerceIn(0f, 1f) else 0f,
        vayanaTween(), label = "DeskGoalRing")
    // The number belongs to the ring, so it follows the ring's size; the ring itself grows with the font.
    val numberSize = with(LocalDensity.current) { (diameter * .32f).toSp() }
    Box(Modifier.size(diameter).clip(CircleShape)
        .then(if (onGoal != null) Modifier.clickable(onClickLabel = stringResource(R.string.desk_goal), onClick = onGoal) else Modifier)
        .semantics(mergeDescendants = true) {}, contentAlignment = Alignment.Center) {
        Canvas(Modifier.matchParentSize()) {
            val width = size.minDimension / 12
            val origin = Offset(width / 2, width / 2)
            val arc = Size(size.width - width, size.height - width)
            // E-Ink has no tint to spare: a thin circle is the track, the thick arc the progress.
            drawArc(track, 0f, 360f, false, origin, arc,
                style = Stroke(if (monochrome) Strokes.hairlineEink.toPx() else width))
            if (fraction > 0f) drawArc(accent, -90f, 360f * fraction, false, origin, arc, style = Stroke(width, cap = StrokeCap.Round))
        }
        Column(Modifier.padding(horizontal = diameter / 7), horizontalAlignment = Alignment.CenterHorizontally) {
            Text(minutes.toString(), maxLines = 1, style = MaterialTheme.typography.displaySmall.merge(
                TextStyle(fontSize = numberSize, lineHeight = numberSize, fontWeight = FontWeight.Bold)),
                color = MaterialTheme.colorScheme.onSurface)
            Text(stringResource(R.string.desk_minutes_read_unit), style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.Center)
        }
    }
}

@Composable
private fun DeskGoalStatus(minutes: Int, goal: Int, vayanaOnly: Boolean) {
    if (goal <= 0) return
    val reached = minutes >= goal
    val color = if (reached) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Spacing.sm)) {
        if (reached) Icon(Icons.Outlined.Check, null, Modifier.size(Sizes.iconSmall), tint = color)
        Text(when {
            // Only Vayana's minutes count here, so the label has to keep saying so.
            vayanaOnly -> stringResource(R.string.desk_goal_progress_vayana, minutes, goal)
            reached -> stringResource(R.string.desk_goal_reached_minutes, goal)
            else -> stringResource(R.string.desk_goal_remaining, goal - minutes, goal)
        }, style = MaterialTheme.typography.labelLarge, fontWeight = FontWeight.SemiBold, color = color)
    }
}
