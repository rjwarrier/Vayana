package com.vayana.feature.library

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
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
@Composable
internal fun DeskHeroSummary(minutes: Int, goal: Int, onGoal: (() -> Unit)?, modifier: Modifier = Modifier, verticalGap: Dp = Spacing.xs) {
    val touchSize = if (LocalDisplayProfile.current == DisplayProfile.E_INK) Sizes.touchTargetEink else Sizes.touchTarget
    Column(modifier.heightIn(min = touchSize)
        .then(if (onGoal != null) Modifier.clickable(onClickLabel = stringResource(R.string.desk_goal), onClick = onGoal) else Modifier)
        .padding(end = Spacing.sm), verticalArrangement = Arrangement.spacedBy(verticalGap)) {
        Text(stringResource(R.string.today_minutes_read, minutes), style = MaterialTheme.typography.headlineMedium,
            fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.onSurface)
        Text(if (goal > 0) stringResource(R.string.desk_goal_minutes, goal) else stringResource(R.string.desk_goal),
            style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}
