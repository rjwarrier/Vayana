package com.vayana.app.navigation

import com.vayana.core.datastore.settings.NavigationMode

enum class NavigationPresentation {
    Hidden,
    Rail,
    BottomBar,
    FloatingBar,
}

fun resolveNavigationPresentation(
    showNavigation: Boolean,
    useNavigationRail: Boolean,
    navigationMode: NavigationMode,
): NavigationPresentation = when {
    !showNavigation -> NavigationPresentation.Hidden
    // Tablets get the same floating bar as phones; with "Bottom bar" chosen they keep the side rail,
    // which suits a wide screen better than a full-width bar.
    navigationMode == NavigationMode.FLOATING_BAR -> NavigationPresentation.FloatingBar
    useNavigationRail -> NavigationPresentation.Rail
    else -> NavigationPresentation.BottomBar
}
