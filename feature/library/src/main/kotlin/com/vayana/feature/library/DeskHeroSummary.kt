package com.vayana.feature.library

import androidx.compose.foundation.layout.*
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import com.vayana.core.designsystem.theme.VayanaLinearWavyProgressIndicator
import com.vayana.core.designsystem.tokens.Spacing
import com.vayana.core.resources.R

/** The headline and M3 wavy progress line from the Desk hero design. */
@Composable
internal fun DeskHeroSummary(minutes: Int, goal: Int) {
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(Spacing.sm)) {
        Text(stringResource(R.string.today_minutes_read, minutes), style = MaterialTheme.typography.headlineMedium,
            fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.onSurface)
        if (goal > 0) VayanaLinearWavyProgressIndicator(
            progress = { (minutes.toFloat() / goal).coerceIn(0f, 1f) }, modifier = Modifier.fillMaxWidth())
    }
}
