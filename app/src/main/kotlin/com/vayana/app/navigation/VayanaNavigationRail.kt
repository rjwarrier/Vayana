package com.vayana.app.navigation

import androidx.compose.foundation.layout.Spacer
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material.icons.filled.CollectionsBookmark
import androidx.compose.material.icons.filled.RestoreFromTrash
import androidx.compose.material.icons.filled.LocalLibrary
import androidx.compose.material.icons.outlined.Settings
import androidx.compose.material.icons.outlined.CollectionsBookmark
import androidx.compose.material.icons.outlined.RestoreFromTrash
import androidx.compose.material.icons.outlined.LocalLibrary
import androidx.compose.material3.Icon
import androidx.compose.material3.NavigationRail
import androidx.compose.material3.NavigationRailItem
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.graphicsLayer
import androidx.navigation.NavHostController
import androidx.navigation.NavDestination.Companion.hasRoute
import androidx.navigation.compose.currentBackStackEntryAsState
import com.vayana.core.designsystem.theme.vayanaSpring

/**
 * Tablet/wide-screen counterpart to [VayanaBottomBar]: the same destinations plus Books, Shelves, Recently deleted
 * and Settings (at the bottom) in either orientation, so screens drop their own buttons for those.
 */
@Composable
fun VayanaNavigationRail(navController: NavHostController, labelsEnabled: Boolean = true) {
    val currentDestination = navController.currentBackStackEntryAsState().value?.destination
    val settingsSelected = currentDestination?.hasRoute(SettingsRoute::class) == true ||
        currentDestination?.hasRoute(HelpRoute::class) == true ||
        currentDestination?.hasRoute(DiagnosticsRoute::class) == true ||
        currentDestination?.hasRoute(DataUsageRoute::class) == true ||
        currentDestination?.hasRoute(PrivacyRoute::class) == true
    val shelvesSelected = currentDestination?.hasRoute(ShelvesRoute::class) == true ||
        currentDestination?.hasRoute(ShelfDetailRoute::class) == true
    val deletedSelected = currentDestination?.hasRoute(RecentlyDeletedRoute::class) == true
    val secondarySelected = settingsSelected || shelvesSelected || deletedSelected
    // Books has its own item here, as on the phone bottom bar (the floating bar reaches it from Desk's side button).
    val booksSelected = !secondarySelected && currentDestination?.isBooksScreen() == true

    NavigationRail {
        TopLevelDestination.entries.forEach { destination ->
            val selected = !secondarySelected && !booksSelected && currentDestination?.isSelectedFor(destination) == true
            NavigationRailItem(
                selected = selected,
                onClick = {
                    navController.navigateToTopLevel(destination.route)
                },
                icon = {
                    TabletRailIcon(
                        imageVector = if (selected) destination.selectedIcon else destination.unselectedIcon,
                        selected = selected,
                        animationLabel = "${destination.name}RailIcon",
                        contentDescription = if (labelsEnabled) null else stringResource(destination.labelRes),
                    )
                },
                label = if (labelsEnabled) { { Text(stringResource(destination.labelRes)) } } else null,
            )
            if (destination == TopLevelDestination.LIBRARY) {
                NavigationRailItem(
                    selected = booksSelected,
                    onClick = { navController.openBooksTab() },
                    icon = {
                        TabletRailIcon(
                            imageVector = if (booksSelected) Icons.Filled.LocalLibrary else Icons.Outlined.LocalLibrary,
                            selected = booksSelected,
                            animationLabel = "BooksRailIcon",
                            contentDescription = if (labelsEnabled) null else stringResource(com.vayana.core.resources.R.string.nav_library),
                        )
                    },
                    label = if (labelsEnabled) { { Text(stringResource(com.vayana.core.resources.R.string.nav_library)) } } else null,
                )
            }
        }
        NavigationRailItem(
            selected = shelvesSelected,
            onClick = { navController.navigate(ShelvesRoute) },
            icon = {
                TabletRailIcon(
                    imageVector = if (shelvesSelected) Icons.Filled.CollectionsBookmark else Icons.Outlined.CollectionsBookmark,
                    selected = shelvesSelected,
                    animationLabel = "ShelvesRailIcon",
                    contentDescription = if (labelsEnabled) null else stringResource(com.vayana.core.resources.R.string.library_shelves_title),
                )
            },
            label = if (labelsEnabled) { { Text(stringResource(com.vayana.core.resources.R.string.library_shelves_title)) } } else null,
        )
        NavigationRailItem(
            selected = deletedSelected,
            onClick = { navController.navigate(RecentlyDeletedRoute) },
            icon = {
                TabletRailIcon(
                    imageVector = if (deletedSelected) Icons.Filled.RestoreFromTrash else Icons.Outlined.RestoreFromTrash,
                    selected = deletedSelected,
                    animationLabel = "RecentlyDeletedRailIcon",
                    contentDescription = if (labelsEnabled) null else stringResource(com.vayana.core.resources.R.string.library_recently_deleted_title),
                )
            },
            label = if (labelsEnabled) { { Text(stringResource(com.vayana.core.resources.R.string.library_recently_deleted_title)) } } else null,
        )
        Spacer(modifier = Modifier.weight(1f))
        NavigationRailItem(
            selected = settingsSelected,
            onClick = { navController.navigate(SettingsRoute) },
            icon = {
                TabletRailIcon(
                    imageVector = if (settingsSelected) Icons.Filled.Settings else Icons.Outlined.Settings,
                    selected = settingsSelected,
                    animationLabel = "SettingsRailIcon",
                    contentDescription = if (labelsEnabled) null else stringResource(com.vayana.core.resources.R.string.settings_title),
                )
            },
            label = if (labelsEnabled) { { Text(stringResource(com.vayana.core.resources.R.string.settings_title)) } } else null,
        )
    }
}

@Composable
private fun TabletRailIcon(
    imageVector: androidx.compose.ui.graphics.vector.ImageVector,
    selected: Boolean,
    animationLabel: String,
    contentDescription: String? = null,
) {
    val scale by animateFloatAsState(
        targetValue = if (selected) 1.12f else 1f,
        animationSpec = vayanaSpring(),
        label = animationLabel,
    )
    Icon(
        imageVector = imageVector,
        contentDescription = contentDescription,
        modifier = Modifier.graphicsLayer {
            scaleX = scale
            scaleY = scale
        },
    )
}
