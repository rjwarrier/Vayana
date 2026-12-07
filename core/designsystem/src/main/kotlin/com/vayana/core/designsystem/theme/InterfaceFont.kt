package com.vayana.core.designsystem.theme

import androidx.compose.runtime.staticCompositionLocalOf

/** App chrome only; book text and branded share-card templates have their own font choices. */
enum class InterfaceFont { ANDROID_DEFAULT, JETBRAINS_MONO }

val LocalInterfaceFont = staticCompositionLocalOf { InterfaceFont.JETBRAINS_MONO }
