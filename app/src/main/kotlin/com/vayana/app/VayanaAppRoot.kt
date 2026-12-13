package com.vayana.app

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.adaptive.currentWindowAdaptiveInfo
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.Lifecycle
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.Alignment
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.navigation.NavDestination.Companion.hasRoute
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import androidx.navigation.toRoute
import androidx.window.core.layout.WindowSizeClass
import com.vayana.app.navigation.GutenbergRoute
import com.vayana.app.navigation.NavigationPresentation
import com.vayana.app.navigation.ReaderRoute
import com.vayana.app.navigation.SearchRoute
import com.vayana.app.navigation.TopLevelRoute
import com.vayana.app.navigation.VayanaBottomBar
import com.vayana.app.navigation.VayanaFloatingBar
import com.vayana.app.navigation.VayanaNavHost
import com.vayana.app.navigation.VayanaNavigationRail
import com.vayana.app.navigation.navigateToTopLevel
import com.vayana.app.navigation.resolveNavigationPresentation
import com.vayana.app.widget.ShortcutDestination
import com.vayana.core.datastore.settings.StartScreen
import com.vayana.core.designsystem.theme.VayanaTheme
import com.vayana.core.designsystem.theme.LocalFloatingNavigationInset
import com.vayana.core.designsystem.theme.LocalSettingsInNavigation
import com.vayana.core.designsystem.tokens.Sizes
import com.vayana.core.designsystem.tokens.Spacing
import com.vayana.feature.onboarding.OnboardingRoute

@Composable
fun VayanaAppRoot() {
    val settingsViewModel: AppSettingsViewModel = hiltViewModel()
    // Null until DataStore's first read: drawing defaults first would flash onboarding and the wrong theme.
    val settings = settingsViewModel.settings.collectAsStateWithLifecycle().value ?: return

    VayanaTheme(
        themeMode = settings.themeMode,
        interfaceFont = settings.interfaceFont,
        displayProfile = settings.displayProfile,
        einkPalette = settings.einkPalette,
        darkVariant = settings.darkVariant,
        motionSetting = settings.motionSetting,
        dynamicColor = settings.dynamicColor,
        dateFormatStyle = settings.dateFormatStyle,
    ) {
        if (!settings.onboardingCompleted) {
            OnboardingRoute(modifier = Modifier.fillMaxSize())
            return@VayanaTheme
        }

        val availableRelease by settingsViewModel.availableRelease.collectAsStateWithLifecycle()
        LifecycleEventEffect(Lifecycle.Event.ON_START) { settingsViewModel.checkForReleaseUpdate() }
        if (settings.checkUpdatesOnLaunch) availableRelease?.let {
            com.vayana.app.updates.ReleaseUpdateDialog(it, settingsViewModel::dismissReleaseUpdate)
        }

        val navController = rememberNavController()
        // Read once per launch: changing "Open on" mid-session must not rebuild the nav graph.
        val startScreen = rememberSaveable { settings.startScreen }
        val startDestination = when (startScreen) {
            StartScreen.NOTES -> TopLevelRoute.Notes
            StartScreen.STATISTICS -> TopLevelRoute.Statistics
            StartScreen.LIBRARY -> TopLevelRoute.ReadingDesk
            StartScreen.READING_DESK, StartScreen.LAST_BOOK -> TopLevelRoute.ReadingDesk
        }
        var initialCatalogOpened by rememberSaveable { mutableStateOf(false) }
        LaunchedEffect(startScreen) {
            if (startScreen == StartScreen.LIBRARY && !initialCatalogOpened) {
                navController.navigate(TopLevelRoute.Library) { launchSingleTop = true }
                initialCatalogOpened = true
            }
        }
        var lastBookOpened by rememberSaveable { mutableStateOf(false) }
        LaunchedEffect(startScreen) {
            if (startScreen != StartScreen.LAST_BOOK || lastBookOpened) return@LaunchedEffect
            lastBookOpened = true
            if (settingsViewModel.openBookRequest.value?.readingWidgetTarget != null ||
                settingsViewModel.shortcutRequest.value != null
            ) return@LaunchedEffect
            settingsViewModel.lastReadBookId()?.let { bookId -> navController.navigate(ReaderRoute(bookId)) }
        }
        // A book opened or shared from another app is imported by the library, so show it.
        val hasIncomingBooks by settingsViewModel.hasIncomingBooks.collectAsStateWithLifecycle()
        LaunchedEffect(hasIncomingBooks) {
            if (hasIncomingBooks) navController.navigateToTopLevel(TopLevelRoute.Library)
        }
        // The home-screen widget's book, straight into the reader - and read aloud, from its play button.
        val openBookRequest by settingsViewModel.openBookRequest.collectAsStateWithLifecycle()
        LaunchedEffect(openBookRequest) {
            val pending = openBookRequest ?: return@LaunchedEffect
            val request = settingsViewModel.resolveOpenBookRequest(pending)
            if (request == null) {
                if (pending.readingWidgetTarget != null) navController.navigateToTopLevel(TopLevelRoute.Library)
                settingsViewModel.consumeOpenBookRequest(pending)
                return@LaunchedEffect
            }
            if (request.offline) {
                navController.navigate(com.vayana.app.navigation.BookDetailRoute(request.bookId)) { launchSingleTop = true }
                settingsViewModel.consumeOpenBookRequest(pending)
                return@LaunchedEffect
            }
            val top = navController.currentBackStackEntry
            val alreadyOpen = top?.destination?.hasRoute(ReaderRoute::class) == true && top.toRoute<ReaderRoute>().bookId == request.bookId
            // Already showing this book, with nowhere new in it to go: nothing to do.
            if (!alreadyOpen || request.locator != null) {
                navController.navigate(ReaderRoute(request.bookId, targetLocator = request.locator)) { launchSingleTop = true }
            }
            settingsViewModel.consumeOpenBookRequest(pending)
        }
        // A launcher shortcut's screen, over the library it belongs to.
        val shortcutRequest by settingsViewModel.shortcutRequest.collectAsStateWithLifecycle()
        LaunchedEffect(shortcutRequest) {
            val destination = shortcutRequest ?: return@LaunchedEffect
            when (destination) {
                ShortcutDestination.LIBRARY -> navController.navigateToTopLevel(TopLevelRoute.Library)
                ShortcutDestination.FREE_BOOKS -> {
                    navController.navigateToTopLevel(TopLevelRoute.Library)
                    navController.navigate(GutenbergRoute) { launchSingleTop = true }
                }
                ShortcutDestination.SEARCH -> {
                    navController.navigateToTopLevel(TopLevelRoute.Library)
                    navController.navigate(SearchRoute) { launchSingleTop = true }
                }
                ShortcutDestination.STATISTICS -> navController.navigateToTopLevel(TopLevelRoute.Statistics)
            }
            settingsViewModel.consumeShortcutRequest(destination)
        }
        val currentDestination = navController.currentBackStackEntryAsState().value?.destination
        val showNavigation = currentDestination?.hasRoute(ReaderRoute::class) != true

        val windowSizeClass = currentWindowAdaptiveInfo().windowSizeClass
        val useNavigationRail = windowSizeClass.isWidthAtLeastBreakpoint(WindowSizeClass.WIDTH_DP_MEDIUM_LOWER_BOUND)
        val navigationPresentation = resolveNavigationPresentation(
            showNavigation = showNavigation,
            useNavigationRail = useNavigationRail,
            navigationMode = settings.navigationMode,
        )

        // A tablet's floating bar is drawn larger: the same bar, scaled, with room left for it.
        val floatingBarScale = if (useNavigationRail) TABLET_FLOATING_BAR_SCALE else 1f
        // One layout for every style, so the NavHost (and its back stack) stays put when the style
        // or the window size changes.
        Scaffold(
            bottomBar = {
                if (navigationPresentation == NavigationPresentation.BottomBar) {
                    VayanaBottomBar(
                        navController = navController,
                        onBooksLongPress = settingsViewModel::toggleNavigationMode,
                        labelsEnabled = settings.navigationLabels,
                    )
                }
            },
            containerColor = MaterialTheme.colorScheme.background,
        ) { innerPadding ->
            Row(modifier = Modifier.fillMaxSize()) {
                if (navigationPresentation == NavigationPresentation.Rail) {
                    VayanaNavigationRail(navController = navController, labelsEnabled = settings.navigationLabels)
                }
                Box(modifier = Modifier.weight(1f).fillMaxSize()) {
                    CompositionLocalProvider(
                        LocalFloatingNavigationInset provides if (navigationPresentation == NavigationPresentation.FloatingBar) {
                            (Sizes.floatingNavItem + Spacing.xxl) * floatingBarScale
                        } else {
                            0.dp
                        },
                        LocalSettingsInNavigation provides (navigationPresentation == NavigationPresentation.Rail),
                    ) {
                        VayanaNavHost(
                            navController = navController,
                            startDestination = startDestination,
                            modifier = when (navigationPresentation) {
                                NavigationPresentation.FloatingBar ->
                                    Modifier.fillMaxSize().padding(top = innerPadding.calculateTopPadding())
                                NavigationPresentation.BottomBar ->
                                    Modifier.fillMaxSize().padding(innerPadding)
                                NavigationPresentation.Rail -> Modifier.fillMaxSize().safeDrawingPadding()
                                NavigationPresentation.Hidden -> Modifier.fillMaxSize()
                            },
                        )
                    }
                    if (navigationPresentation == NavigationPresentation.FloatingBar) {
                        val density = LocalDensity.current
                        CompositionLocalProvider(
                            LocalDensity provides Density(density.density * floatingBarScale, density.fontScale),
                        ) {
                            VayanaFloatingBar(
                                navController = navController,
                                onBooksLongPress = settingsViewModel::toggleNavigationMode,
                                modifier = Modifier.align(Alignment.BottomCenter),
                                labelsEnabled = settings.navigationLabels,
                            )
                        }
                    }
                }
            }
        }
    }
}

private const val TABLET_FLOATING_BAR_SCALE = 1.2f
