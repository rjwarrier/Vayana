package com.vayana.feature.library

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import com.vayana.core.designsystem.tokens.Spacing
import com.vayana.core.resources.R

/** A quiet number strip, wrapping into fewer columns as the available text space shrinks. */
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
    BoxWithConstraints(modifier.fillMaxWidth()) {
        val columns = ((maxWidth.value + Spacing.sm.value) /
            (100f * LocalDensity.current.fontScale + Spacing.sm.value)).toInt().coerceIn(1, 3)
        Column(verticalArrangement = Arrangement.spacedBy(Spacing.sm)) {
            metrics.chunked(columns).forEach { row ->
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(Spacing.sm)) {
                    row.forEach { (label, value) ->
                        Column(
                            Modifier.weight(1f).semantics(mergeDescendants = true) {}
                                .then(if (onDetails != null) Modifier.clickable(onClickLabel = clickLabel, onClick = onDetails) else Modifier)
                                .padding(horizontal = Spacing.sm, vertical = Spacing.sm),
                            verticalArrangement = Arrangement.spacedBy(Spacing.xs),
                        ) {
                            Text(label, style = MaterialTheme.typography.labelMedium,
                                color = MaterialTheme.colorScheme.onSurfaceVariant)
                            Text(value, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold,
                                color = MaterialTheme.colorScheme.onSurface)
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun dashboardDuration(seconds: Long?): String = when {
    seconds == null -> "—"
    seconds in 1..59 -> stringResource(R.string.desk_dashboard_less_minute)
    seconds < 3600 -> stringResource(R.string.reader_duration_minutes, seconds / 60)
    else -> stringResource(R.string.reader_duration_hours_minutes, seconds / 3600, (seconds % 3600) / 60)
}
