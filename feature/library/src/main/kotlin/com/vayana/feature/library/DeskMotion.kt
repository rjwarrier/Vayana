package com.vayana.feature.library

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.tween
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyGridItemScope
import androidx.compose.foundation.lazy.grid.LazyGridScope
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import com.vayana.core.designsystem.theme.DisplayProfile
import com.vayana.core.designsystem.theme.LocalDisplayProfile
import com.vayana.core.designsystem.theme.LocalMotionSetting
import com.vayana.core.designsystem.theme.MotionSetting
import com.vayana.core.designsystem.theme.vayanaAnimateContentSize
import com.vayana.core.designsystem.theme.vayanaSpring
import com.vayana.core.designsystem.tokens.Durations

internal enum class DeskMotion { NONE, FADE, FULL }

internal fun deskMotionFor(profile: DisplayProfile, setting: MotionSetting): DeskMotion = when {
    profile == DisplayProfile.E_INK || setting == MotionSetting.OFF -> DeskMotion.NONE
    setting == MotionSetting.REDUCED -> DeskMotion.FADE
    else -> DeskMotion.FULL
}

@Composable
internal fun currentDeskMotion(): DeskMotion = deskMotionFor(LocalDisplayProfile.current, LocalMotionSetting.current)

/** Reduced motion uses fades, so size and placement changes should be immediate. */
@Composable
internal fun Modifier.deskContentSize(): Modifier =
    if (currentDeskMotion() == DeskMotion.FULL) vayanaAnimateContentSize() else this

/** Reveal each item once per visit; scrolling and progress checkpoints never restart its entrance. */
@Composable
internal fun Modifier.deskReveal(key: String, revealed: MutableSet<String>, order: Int = 0): Modifier {
    val motion = currentDeskMotion()
    val fraction = remember(key) { Animatable(if (key in revealed || motion == DeskMotion.NONE) 1f else 0f) }
    val distance = with(LocalDensity.current) { 12.dp.toPx() }
    LaunchedEffect(key, motion) {
        if (revealed.add(key) && motion != DeskMotion.NONE) {
            fraction.animateTo(1f, tween(
                durationMillis = if (motion == DeskMotion.FULL) Durations.medium else Durations.short,
                delayMillis = if (motion == DeskMotion.FULL) order.coerceIn(0, 4) * 30 else 0,
            ))
        } else fraction.snapTo(1f)
    }
    if (motion == DeskMotion.NONE) return this
    return graphicsLayer {
        alpha = fraction.value
        translationY = if (motion == DeskMotion.FULL) distance * (1f - fraction.value) else 0f
    }
}

@Composable
internal fun LazyGridItemScope.deskItemMotion(): Modifier {
    val motion = currentDeskMotion()
    if (motion == DeskMotion.NONE) return Modifier
    val duration = if (motion == DeskMotion.FULL) Durations.medium else Durations.short
    return Modifier.animateItem(
        fadeInSpec = tween(duration),
        fadeOutSpec = tween(Durations.short),
        placementSpec = if (motion == DeskMotion.FULL) vayanaSpring<IntOffset>(dampingRatio = Spring.DampingRatioNoBouncy) else null,
    )
}

/** Stable section keys let the grid animate timer/empty-state insertion without moving book identities. */
internal fun LazyGridScope.deskSection(
    key: String,
    revealed: MutableSet<String>,
    order: Int = 0,
    content: @Composable () -> Unit,
) {
    item(key = key, span = { GridItemSpan(maxLineSpan) }) {
        Column(Modifier.fillMaxWidth().then(deskItemMotion()).deskReveal(key, revealed, order)) { content() }
    }
}
