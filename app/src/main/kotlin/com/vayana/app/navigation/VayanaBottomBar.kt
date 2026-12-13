package com.vayana.app.navigation

import androidx.annotation.StringRes
import androidx.compose.animation.core.AnimationSpec
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.snap
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.LocalLibrary
import androidx.compose.material.icons.outlined.LocalLibrary
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBarDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.navigation.NavDestination
import androidx.navigation.NavDestination.Companion.hasRoute
import androidx.navigation.NavGraph.Companion.findStartDestination
import androidx.navigation.NavHostController
import androidx.navigation.compose.currentBackStackEntryAsState
import com.vayana.core.designsystem.theme.DisplayProfile
import com.vayana.core.designsystem.theme.LocalDisplayProfile
import com.vayana.core.designsystem.theme.LocalMotionSetting
import com.vayana.core.designsystem.theme.MotionSetting
import com.vayana.core.designsystem.tokens.Durations
import kotlin.math.roundToInt

private class BottomBarTab(
    @StringRes val labelRes: Int,
    val selectedIcon: ImageVector,
    val unselectedIcon: ImageVector,
    val selected: Boolean,
    val onClick: () -> Unit,
    val onLongPress: (() -> Unit)? = null,
)

/**
 * Desk, Books, Notes and Stats. One highlight springs across to the tab tapped (with reduced motion it glides; with
 * animations off or on e-ink it jumps), rather than each tab fading its own in. [labelsEnabled] off shows icons only.
 */
@Composable
fun VayanaBottomBar(
    navController: NavHostController,
    onBooksLongPress: () -> Unit,
    labelsEnabled: Boolean = true,
) {
    val currentDestination = navController.currentBackStackEntryAsState().value?.destination
    // Books gets its own tab, as on the tablet rail: the floating bar reaches it from Desk's side button,
    // which this bar has no room for.
    val booksSelected = currentDestination?.isBooksScreen() == true
    val tabs = buildList {
        TopLevelDestination.entries.forEach { destination ->
            add(
                BottomBarTab(
                    labelRes = destination.labelRes,
                    selectedIcon = destination.selectedIcon,
                    unselectedIcon = destination.unselectedIcon,
                    selected = !booksSelected && currentDestination?.isSelectedFor(destination) == true,
                    onClick = { navController.navigateToTopLevel(destination.route) },
                    onLongPress = onBooksLongPress.takeIf { destination == TopLevelDestination.LIBRARY },
                ),
            )
            if (destination == TopLevelDestination.LIBRARY) {
                add(
                    BottomBarTab(
                        labelRes = com.vayana.core.resources.R.string.nav_library,
                        selectedIcon = Icons.Filled.LocalLibrary,
                        unselectedIcon = Icons.Outlined.LocalLibrary,
                        selected = booksSelected,
                        onClick = { navController.openBooksTab() },
                    ),
                )
            }
        }
    }
    val selectedIndex = tabs.indexOfFirst { it.selected }
    val motion = LocalMotionSetting.current
    val slideSpec: AnimationSpec<Float> = when {
        LocalDisplayProfile.current == DisplayProfile.E_INK || motion == MotionSetting.OFF -> snap()
        motion == MotionSetting.REDUCED -> tween(Durations.short)
        else -> spring(dampingRatio = 0.62f, stiffness = Spring.StiffnessMediumLow)
    }
    val position by animateFloatAsState(
        targetValue = selectedIndex.coerceAtLeast(0).toFloat(),
        animationSpec = slideSpec,
        label = "bottomBarIndicatorPosition",
    )
    val colors = MaterialTheme.colorScheme
    val indicatorTop = if (labelsEnabled) 12.dp else 16.dp

    Surface(color = NavigationBarDefaults.containerColor, tonalElevation = NavigationBarDefaults.Elevation) {
        BoxWithConstraints(
            Modifier
                .fillMaxWidth()
                .windowInsetsPadding(NavigationBarDefaults.windowInsets)
                .height(if (labelsEnabled) 80.dp else 64.dp),
        ) {
            val itemWidth = maxWidth / tabs.size
            if (selectedIndex >= 0) {
                Box(
                    Modifier
                        // Read in placement, so the spring moves the pill without recomposing the tabs.
                        .offset {
                            IntOffset(
                                ((itemWidth - IndicatorWidth) / 2).roundToPx() + (itemWidth.toPx() * position).roundToInt(),
                                indicatorTop.roundToPx(),
                            )
                        }
                        .size(IndicatorWidth, IndicatorHeight)
                        .background(colors.secondaryContainer, CircleShape),
                )
            }
            Row(Modifier.fillMaxSize().selectableGroup()) {
                tabs.forEachIndexed { index, tab ->
                    key(index) {
                        val interactionSource = remember { MutableInteractionSource() }
                        tab.onLongPress?.let { NavigationLongPressEffect(interactionSource, it) }
                        val label = stringResource(tab.labelRes)
                        Column(
                            Modifier
                                .weight(1f)
                                .fillMaxHeight()
                                .selectable(
                                    selected = tab.selected,
                                    interactionSource = interactionSource,
                                    indication = null,
                                    role = Role.Tab,
                                    onClick = tab.onClick,
                                )
                                .padding(top = indicatorTop),
                            horizontalAlignment = Alignment.CenterHorizontally,
                            verticalArrangement = Arrangement.Top,
                        ) {
                            Box(Modifier.size(IndicatorWidth, IndicatorHeight), contentAlignment = Alignment.Center) {
                                Icon(
                                    imageVector = if (tab.selected) tab.selectedIcon else tab.unselectedIcon,
                                    contentDescription = if (labelsEnabled) null else label,
                                    tint = if (tab.selected) colors.onSecondaryContainer else colors.onSurfaceVariant,
                                )
                            }
                            if (labelsEnabled) {
                                Spacer(Modifier.height(4.dp))
                                Text(
                                    text = label,
                                    style = MaterialTheme.typography.labelMedium,
                                    color = if (tab.selected) colors.onSurface else colors.onSurfaceVariant,
                                    maxLines = 1,
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

private val IndicatorWidth = 64.dp
private val IndicatorHeight = 32.dp

internal fun NavHostController.navigateToTopLevel(route: TopLevelRoute) {
    if (route == TopLevelRoute.ReadingDesk && currentDestination?.isSelectedFor(TopLevelDestination.LIBRARY) == true) {
        if (popBackStack(TopLevelRoute.ReadingDesk, inclusive = false, saveState = true)) return
    }
    navigate(route) {
        popUpTo(graph.findStartDestination().id) {
            saveState = true
        }
        launchSingleTop = true
        restoreState = true
    }
}

/** The Library and the screens that belong to it, which the Books tab (not Desk) shows as selected. */
internal fun NavDestination.isBooksScreen(): Boolean =
    hasRoute(TopLevelRoute.Library::class) ||
        hasRoute(SeriesFolderRoute::class) ||
        hasRoute(OfflineBooksRoute::class)

/** Opens the Library from anywhere, keeping Desk beneath it so Back returns there as from Desk's own button. */
internal fun NavHostController.openBooksTab() {
    if (currentDestination?.hasRoute(TopLevelRoute.Library::class) == true) return
    if (currentDestination?.isSelectedFor(TopLevelDestination.LIBRARY) != true) {
        navigateToTopLevel(TopLevelRoute.ReadingDesk)
    }
    openLibraryFromDesk()
}

/** Restore Library's saved entry, including its ViewModel controls and lazy scroll state. */
internal fun NavHostController.openLibraryFromDesk() {
    navigate(TopLevelRoute.Library) {
        launchSingleTop = true
        restoreState = true
    }
}
