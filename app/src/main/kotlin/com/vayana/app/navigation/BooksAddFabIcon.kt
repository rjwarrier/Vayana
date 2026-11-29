package com.vayana.app.navigation

import androidx.compose.animation.Crossfade
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import com.vayana.core.designsystem.theme.DisplayProfile
import com.vayana.core.designsystem.theme.LocalDisplayProfile
import com.vayana.core.designsystem.theme.LocalMotionSetting
import com.vayana.core.designsystem.theme.MotionSetting
import com.vayana.core.designsystem.theme.vayanaTween
import com.vayana.core.designsystem.tokens.Durations
import kotlin.math.cos
import kotlin.math.sin

/** Unequal book spines become equal strokes of a plus without swapping the FAB itself. */
@Composable
internal fun BooksAddFabIcon(showAdd: Boolean, color: Color) {
    val motion = LocalMotionSetting.current
    when {
        LocalDisplayProfile.current == DisplayProfile.E_INK || motion == MotionSetting.OFF ->
            BookSpines({ if (showAdd) 1f else 0f }, color)
        motion == MotionSetting.REDUCED -> Crossfade(showAdd,
            animationSpec = vayanaTween(Durations.short), label = "LibraryAddIconFade") { add ->
            BookSpines({ if (add) 1f else 0f }, color)
        }
        else -> {
            val progress = animateFloatAsState(
                targetValue = if (showAdd) 1f else 0f,
                // Preserve velocity when reversing; settle gently without overshoot.
                animationSpec = spring(dampingRatio = 1f, stiffness = 180f),
                label = "LibraryAddIconMorph",
            )
            BookSpines({ progress.value }, color)
        }
    }
}

@Composable
private fun BookSpines(progress: () -> Float, color: Color) {
    Canvas(Modifier.fillMaxSize()) {
        val t = progress().coerceIn(0f, 1f)
        val uprightX = (.26f + .24f * t) * size.width
        drawLine(
            color, Offset(uprightX, .16f * size.height), Offset(uprightX, .84f * size.height),
            strokeWidth = size.width * (.16f - .04f * t), cap = StrokeCap.Round,
        )
        // Rotate around the moving spine's center instead of interpolating its ends.
        // This keeps the stroke full length throughout the turn in either direction.
        val center = Offset((.78f - .28f * t) * size.width, (.51f - .01f * t) * size.height)
        val angle = 1.2015f * (1f - t)
        val halfLength = (.3324f + .0076f * t) * size.minDimension
        val radius = Offset(cos(angle) * halfLength, sin(angle) * halfLength)
        drawLine(
            color, center - radius, center + radius,
            strokeWidth = size.width * (.10f + .02f * t), cap = StrokeCap.Round,
        )
    }
}
