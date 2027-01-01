package com.vayana.feature.library

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.vayana.core.designsystem.theme.isMonochromeEink
import com.vayana.core.designsystem.tokens.Radii
import com.vayana.core.designsystem.tokens.Spacing
import com.vayana.core.resources.R

/** A compact list of figures. The whole list is one touch target, since every row opens Statistics. */
@Composable
internal fun DeskDashboardStats(figures: DeskDashboardFigures, onDetails: (() -> Unit)?, modifier: Modifier = Modifier) {
    val metrics = listOf(
        stringResource(R.string.statistics_period_title_week) to dashboardDuration(figures.weekSeconds),
        stringResource(R.string.desk_dashboard_last_session) to dashboardDuration(figures.lastSessionSeconds),
        stringResource(R.string.statistics_streak_title) to (figures.streakDays?.let {
            pluralStringResource(R.plurals.statistics_streak_days, it, it)
        } ?: "—"),
    )
    val clickLabel = stringResource(R.string.statistics_title)
    Column(modifier.fillMaxWidth()
        .then(if (onDetails != null) Modifier.clip(RoundedCornerShape(Radii.small))
            .clickable(onClickLabel = clickLabel, onClick = onDetails) else Modifier)) {
        metrics.forEachIndexed { index, (label, value) ->
            if (index > 0) HorizontalDivider(color = deskRuleColor())
            Row(Modifier.fillMaxWidth().heightIn(min = 30.dp),
                horizontalArrangement = Arrangement.spacedBy(Spacing.sm), verticalAlignment = Alignment.CenterVertically) {
                Text(label, Modifier.weight(1f), style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant)
                Text(value, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold,
                    color = MaterialTheme.colorScheme.onSurface)
            }
        }
    }
}

/** Hairlines inside the hero card: quiet on a colour screen, solid on E-Ink. */
@Composable
internal fun deskRuleColor() =
    if (isMonochromeEink()) MaterialTheme.colorScheme.outline else MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = .2f)

@Composable
private fun dashboardDuration(seconds: Long?): String = when {
    seconds == null -> "—"
    seconds in 1..59 -> stringResource(R.string.desk_dashboard_less_minute)
    seconds < 3600 -> stringResource(R.string.reader_duration_minutes, seconds / 60)
    else -> stringResource(R.string.reader_duration_hours_minutes, seconds / 3600, (seconds % 3600) / 60)
}
