package com.vayana.feature.library

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Watch
import androidx.compose.material3.Icon
import androidx.compose.ui.Alignment
import androidx.compose.ui.unit.dp
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import com.vayana.core.designsystem.theme.DisplayProfile
import com.vayana.core.designsystem.theme.LocalDisplayProfile
import com.vayana.core.designsystem.tokens.Sizes
import com.vayana.core.designsystem.tokens.Spacing
import com.vayana.core.resources.R

/** A compact reading total and goal, sharing one accessible goal-editing touch target. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun DeskHeroSummary(minutes: Int, goal: Int, onGoal: (() -> Unit)?, modifier: Modifier = Modifier,
    verticalGap: Dp = Spacing.xs, watchConnected: Boolean = false, splitKelviTime: Boolean = false,
    vayanaMinutes: Int = minutes, kelviMinutes: Int = 0, kelviIncludedInGoal: Boolean = false) {
    val touchSize = if (LocalDisplayProfile.current == DisplayProfile.E_INK) Sizes.touchTargetEink else Sizes.touchTarget
    Column(modifier.heightIn(min = touchSize)
        .then(if (onGoal != null) Modifier.clickable(onClickLabel = stringResource(R.string.desk_goal), onClick = onGoal) else Modifier)
        .padding(end = Spacing.sm), verticalArrangement = Arrangement.spacedBy(verticalGap)) {
        if (splitKelviTime) {
            FlowRow(horizontalArrangement = Arrangement.spacedBy(Spacing.md),
                verticalArrangement = Arrangement.spacedBy(Spacing.xs)) {
                Text(stringResource(R.string.desk_hero_vayana_minutes, vayanaMinutes), style = MaterialTheme.typography.titleLarge,
                    fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.onSurface)
                Text(stringResource(R.string.desk_hero_kelvi_minutes, kelviMinutes), style = MaterialTheme.typography.titleLarge,
                    fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.onSurface)
            }
        } else Text(stringResource(R.string.today_minutes_read, minutes), style = MaterialTheme.typography.headlineMedium,
            fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.onSurface)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(Spacing.sm), verticalArrangement = Arrangement.spacedBy(Spacing.xs)) {
            Text(if (goal > 0) stringResource(
                if (splitKelviTime && !kelviIncludedInGoal) R.string.desk_goal_progress_vayana else R.string.desk_goal_progress,
                minutes, goal) else stringResource(R.string.desk_goal),
                style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            if (watchConnected) Row(verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(Spacing.xs)) {
                Icon(Icons.Outlined.Watch, null, Modifier.size(16.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
                Text(stringResource(R.string.today_watch_connected), style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
    }
}
