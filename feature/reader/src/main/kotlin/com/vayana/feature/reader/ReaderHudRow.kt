package com.vayana.feature.reader

import androidx.compose.foundation.layout.Box
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.constrainHeight
import com.vayana.core.designsystem.tokens.Spacing
import kotlin.math.max

/** Keeps the middle control centered, moving it to its own row when the labels need more room. */
@Composable
internal fun ReaderHudRow(
    modifier: Modifier = Modifier,
    centerOnTop: Boolean,
    start: @Composable () -> Unit,
    center: @Composable () -> Unit,
    end: @Composable () -> Unit,
) {
    Layout(
        modifier = modifier,
        content = {
            Box { start() }
            Box { center() }
            Box { end() }
        },
    ) { measurables, constraints ->
        val width = constraints.maxWidth
        val gap = Spacing.sm.roundToPx()
        // Each edge gets up to half the row and may wrap. No text or touch target overlaps its neighbour.
        val edgeConstraints = Constraints(maxWidth = ((width - gap) / 2).coerceAtLeast(0))
        val startPlaceable = measurables[0].measure(edgeConstraints)
        val centerPlaceable = measurables[1].measure(Constraints(maxWidth = width))
        val endPlaceable = measurables[2].measure(edgeConstraints)
        val edgesHeight = max(startPlaceable.height, endPlaceable.height)
        val hasCenter = centerPlaceable.width > 0 && centerPlaceable.height > 0
        val hasEdges = edgesHeight > 0
        val stacked = hasCenter && hasEdges &&
            2 * (max(startPlaceable.width, endPlaceable.width) + gap) + centerPlaceable.width > width
        val height = if (stacked) edgesHeight + gap + centerPlaceable.height else max(edgesHeight, centerPlaceable.height)
        layout(width, constraints.constrainHeight(height)) {
            val edgeY = if (stacked && centerOnTop) centerPlaceable.height + gap else 0
            val centerY = if (stacked && !centerOnTop) edgesHeight + gap else 0
            val rowHeight = if (stacked) edgesHeight else height
            startPlaceable.placeRelative(0, edgeY + (rowHeight - startPlaceable.height) / 2)
            endPlaceable.placeRelative(width - endPlaceable.width, edgeY + (rowHeight - endPlaceable.height) / 2)
            centerPlaceable.placeRelative(
                (width - centerPlaceable.width) / 2,
                if (stacked) centerY else (height - centerPlaceable.height) / 2,
            )
        }
    }
}
