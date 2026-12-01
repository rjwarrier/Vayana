package com.vayana.core.designsystem.component

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import com.vayana.core.designsystem.theme.DisplayProfile
import com.vayana.core.designsystem.theme.LocalDisplayProfile
import com.vayana.core.designsystem.tokens.Sizes
import com.vayana.core.designsystem.tokens.Strokes

/** Shared utility capsule for screen headers, matching the Reading Desk. */
@Composable
fun VayanaTopBarActions(
    modifier: Modifier = Modifier,
    content: @Composable RowScope.() -> Unit,
) {
    val touchSize = if (LocalDisplayProfile.current == DisplayProfile.E_INK) Sizes.touchTargetEink else Sizes.touchTarget
    Surface(
        modifier = modifier.height(touchSize),
        shape = CircleShape,
        color = MaterialTheme.colorScheme.surfaceContainerLow,
        contentColor = MaterialTheme.colorScheme.onSurface,
        border = BorderStroke(Strokes.outline, MaterialTheme.colorScheme.outlineVariant),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, content = content)
    }
}

@Composable
fun VayanaTopBarIconButton(
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    content: @Composable () -> Unit,
) {
    val touchSize = if (LocalDisplayProfile.current == DisplayProfile.E_INK) Sizes.touchTargetEink else Sizes.touchTarget
    IconButton(onClick = onClick, modifier = modifier.size(touchSize), enabled = enabled, content = content)
}
