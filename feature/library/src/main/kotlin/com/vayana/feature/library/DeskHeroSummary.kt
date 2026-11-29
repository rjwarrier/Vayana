package com.vayana.feature.library

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.snap
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.vayana.core.designsystem.theme.DisplayProfile
import com.vayana.core.designsystem.theme.LocalDisplayProfile
import com.vayana.core.designsystem.theme.VayanaLinearWavyProgressIndicator
import com.vayana.core.designsystem.theme.vayanaTween
import com.vayana.core.designsystem.tokens.*
import com.vayana.core.resources.R

/** Goal information stays readable at large font sizes without squeezing the minutes label. */
@Composable
internal fun DeskHeroSummary(minutes: Int, goal: Int, onGoal: (() -> Unit)?) {
    val hasGoal = goal > 0
    val reached = hasGoal && minutes >= goal
    val progress = if (hasGoal) (minutes.toFloat() / goal).coerceIn(0f, 1f) else 0f
    val animatedProgress by animateFloatAsState(progress,
        animationSpec = if (currentDeskMotion() == DeskMotion.FULL) vayanaTween() else snap(), label = "DeskDailyGoal")
    val touchSize = if (LocalDisplayProfile.current == DisplayProfile.E_INK) Sizes.touchTargetEink else Sizes.touchTarget
    val summary: @Composable () -> Unit = {
        Column(verticalArrangement = Arrangement.spacedBy(Spacing.sm)) {
            Text(stringResource(R.string.today_minutes_read, minutes), style = MaterialTheme.typography.headlineMedium,
                fontWeight = FontWeight.Bold,
                color = if (reached) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurface)
            if (hasGoal) {
                Surface(shape = Radii.chipShape,
                    color = if (reached) MaterialTheme.colorScheme.primaryContainer else MaterialTheme.colorScheme.secondaryContainer,
                    contentColor = if (reached) MaterialTheme.colorScheme.onPrimaryContainer else MaterialTheme.colorScheme.onSecondaryContainer,
                    modifier = Modifier.heightIn(min = touchSize).then(
                        if (onGoal != null) Modifier.clickable(onClickLabel = stringResource(R.string.desk_goal), onClick = onGoal) else Modifier)) {
                    Row(Modifier.padding(horizontal = Spacing.md, vertical = Spacing.sm), verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(Spacing.xs)) {
                        if (reached) Icon(Icons.Outlined.CheckCircle, null, Modifier.size(Sizes.iconSmall))
                        Text(if (reached) stringResource(R.string.today_goal_reached)
                            else stringResource(R.string.today_goal_remaining, (goal - minutes).coerceAtLeast(0)),
                            style = MaterialTheme.typography.labelMedium)
                    }
                }
            } else onGoal?.let { TextButton(onClick = it) { Text(stringResource(R.string.desk_goal)) } }
        }
    }
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(Spacing.md)) {
        BoxWithConstraints(Modifier.fillMaxWidth()) {
            if (maxWidth < 320.dp || LocalDensity.current.fontScale > 1.3f) {
                summary()
            } else {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(Spacing.lg)) {
                    Box(Modifier.weight(1f)) { summary() }
                    if (hasGoal) Column(horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(Spacing.sm)) {
                        Box(Modifier.size(80.dp), contentAlignment = Alignment.Center) {
                            CircularProgressIndicator(progress = { animatedProgress }, modifier = Modifier.fillMaxSize(),
                                strokeWidth = 6.dp, color = MaterialTheme.colorScheme.primary,
                                trackColor = MaterialTheme.colorScheme.surfaceContainerHighest)
                            Text(stringResource(R.string.percent_value, (progress * 100).toInt()),
                                style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                        }
                        Text(stringResource(R.string.desk_goal), style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
            }
        }
        if (hasGoal) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically) {
                Text(stringResource(R.string.desk_goal), style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant)
                Text(stringResource(R.string.statistics_goals_daily_value, minutes, goal),
                    style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            VayanaLinearWavyProgressIndicator(progress = { progress }, modifier = Modifier.fillMaxWidth())
        }
    }
}
