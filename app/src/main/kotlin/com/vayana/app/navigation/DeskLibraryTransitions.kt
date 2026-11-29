package com.vayana.app.navigation

import androidx.compose.animation.EnterTransition
import androidx.compose.animation.ExitTransition
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import com.vayana.core.designsystem.theme.DisplayProfile
import com.vayana.core.designsystem.theme.MotionSetting
import com.vayana.core.designsystem.tokens.Durations

/** Library sits one level to the right of Desk, with the same movement on toolbar and system Back. */
internal fun deskLibraryEnter(
    profile: DisplayProfile,
    motion: MotionSetting,
    openingLibrary: Boolean,
): EnterTransition = when {
    profile == DisplayProfile.E_INK || motion == MotionSetting.OFF -> EnterTransition.None
    motion == MotionSetting.REDUCED -> fadeIn(tween(Durations.short))
    else -> slideInHorizontally(
        animationSpec = tween(Durations.long, easing = FastOutSlowInEasing),
        initialOffsetX = { width -> if (openingLibrary) width else -width / 4 },
    ) + fadeIn(tween(Durations.medium))
}

internal fun deskLibraryExit(
    profile: DisplayProfile,
    motion: MotionSetting,
    openingLibrary: Boolean,
): ExitTransition = when {
    profile == DisplayProfile.E_INK || motion == MotionSetting.OFF -> ExitTransition.None
    motion == MotionSetting.REDUCED -> fadeOut(tween(Durations.short))
    else -> slideOutHorizontally(
        animationSpec = tween(Durations.long, easing = FastOutSlowInEasing),
        targetOffsetX = { width -> if (openingLibrary) -width / 4 else width },
    ) + fadeOut(tween(Durations.medium))
}
