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
internal fun BooksAddFabIcon(showAdd: Boolean, color: Color, detailColor: Color) {
    val motion = LocalMotionSetting.current
    when {
        LocalDisplayProfile.current == DisplayProfile.E_INK || motion == MotionSetting.OFF ->
            BookSpines({ if (showAdd) 1f else 0f }, color, detailColor)
        motion == MotionSetting.REDUCED -> Crossfade(showAdd,
            animationSpec = vayanaTween(Durations.short), label = "LibraryAddIconFade") { add ->
            BookSpines({ if (add) 1f else 0f }, color, detailColor)
        }
        else -> {
            val progress = animateFloatAsState(
                targetValue = if (showAdd) 1f else 0f,
                // Preserve velocity when reversing; settle gently without overshoot.
                animationSpec = spring(dampingRatio = 1f, stiffness = 180f),
                label = "LibraryAddIconMorph",
            )
            BookSpines({ progress.value }, color, detailColor)
        }
    }
}

@Composable
private fun BookSpines(progress: () -> Float, color: Color, detailColor: Color) {
    Canvas(Modifier.fillMaxSize()) {
        val t = progress().coerceIn(0f, 1f)
        val uprightX = (.26f + .24f * t) * size.width
        val halfHeight = .38f - .04f * t
        val uprightWidth = size.width * (.18f - .06f * t)
        drawLine(
            color, Offset(uprightX, (.5f - halfHeight) * size.height), Offset(uprightX, (.5f + halfHeight) * size.height),
            strokeWidth = uprightWidth, cap = StrokeCap.Round,
        )
        // Rotate around the moving spine's center instead of interpolating its ends.
        // This keeps the stroke full length throughout the turn in either direction.
        val center = Offset((.78f - .28f * t) * size.width, (.51f - .01f * t) * size.height)
        val angle = 1.2015f * (1f - t)
        val halfLength = (.36f - .02f * t) * size.minDimension
        val radius = Offset(cos(angle) * halfLength, sin(angle) * halfLength)
        drawLine(
            color, center - radius, center + radius,
            strokeWidth = size.width * .12f, cap = StrokeCap.Round,
        )
        // Small spine bands make the two books recognizable; they fade away into the plus.
        if (t < 1f) {
            val ink = detailColor.copy(alpha = detailColor.alpha * (1f - t))
            val bandWidth = size.minDimension * .035f
            for (position in listOf(-.6f, .6f)) {
                val y = (.5f + halfHeight * position) * size.height
                drawLine(ink, Offset(uprightX - uprightWidth * .3f, y),
                    Offset(uprightX + uprightWidth * .3f, y), bandWidth)
                val bandCenter = center + radius * position
                val normal = Offset(-sin(angle), cos(angle)) * (size.width * .12f * .3f)
                drawLine(ink, bandCenter - normal, bandCenter + normal, bandWidth)
            }
        }
    }
}
