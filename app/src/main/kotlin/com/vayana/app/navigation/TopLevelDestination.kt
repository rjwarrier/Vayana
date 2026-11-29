package com.vayana.app.navigation

import androidx.annotation.StringRes
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.AutoStories
import androidx.compose.material.icons.filled.BarChart
import androidx.compose.material.icons.filled.EditNote
import androidx.compose.material.icons.outlined.AutoStories
import androidx.compose.material.icons.outlined.BarChart
import androidx.compose.material.icons.outlined.EditNote
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.navigation.NavDestination
import androidx.navigation.NavDestination.Companion.hasRoute
import com.vayana.core.resources.R
import kotlin.reflect.KClass
import kotlinx.serialization.Serializable

/**
 * Bottom nav is 3 tabs (Desk / Notes / Statistics), matching every bottom-nav mock in
 * `Design/ui_reference/` — see docs/DECISIONS.md ("Bottom nav is 3 tabs, not 4").
 * Search and Settings are reached from within a screen, not from the bar.
 */
@Serializable
sealed interface TopLevelRoute {
    @Serializable data object ReadingDesk : TopLevelRoute
    @Serializable data object Library : TopLevelRoute
    @Serializable data object Notes : TopLevelRoute
    @Serializable data object Statistics : TopLevelRoute
}

@Serializable
data object SettingsRoute

@Serializable
data object HelpRoute

@Serializable
data object DiagnosticsRoute

@Serializable
data object DataUsageRoute

@Serializable
data object PrivacyRoute

@Serializable
data object SearchRoute

@Serializable
data object RecentlyDeletedRoute

@Serializable
data object VocabularyReviewRoute

@Serializable
data object LearnWordsRoute

@Serializable
data object HighlightReviewRoute

@Serializable
data object ShelvesRoute

@Serializable
data object OfflineBooksRoute

@Serializable
data object GutenbergRoute

@Serializable
data object OpdsCatalogsRoute

@Serializable
data class OpdsBrowseRoute(val catalogId: String)

@Serializable
data class ShelfDetailRoute(val shelfId: Long)

@Serializable
data class SeriesFolderRoute(val seriesKey: String)

@Serializable
data class BookDetailRoute(
    val bookId: Long,
    val transitionSource: String? = null,
    /** Opens straight into the Goodreads picker, e.g. for a book just added without a file. */
    val openGoodreads: Boolean = false,
)

/** The Notes screen opened straight on one book's notes, from that book's details. */
@Serializable
data class BookNotesRoute(val bookId: Long)

enum class TopLevelDestination(
    val route: TopLevelRoute,
    val routeClass: KClass<out TopLevelRoute>,
    val selectedIcon: ImageVector,
    val unselectedIcon: ImageVector,
    @param:StringRes val labelRes: Int,
) {
    LIBRARY(
        route = TopLevelRoute.ReadingDesk,
        routeClass = TopLevelRoute.ReadingDesk::class,
        selectedIcon = Icons.Filled.AutoStories,
        unselectedIcon = Icons.Outlined.AutoStories,
        labelRes = R.string.nav_reading_desk,
    ),
    NOTES(
        route = TopLevelRoute.Notes,
        routeClass = TopLevelRoute.Notes::class,
        selectedIcon = Icons.Filled.EditNote,
        unselectedIcon = Icons.Outlined.EditNote,
        labelRes = R.string.nav_notes,
    ),
    STATISTICS(
        route = TopLevelRoute.Statistics,
        routeClass = TopLevelRoute.Statistics::class,
        selectedIcon = Icons.Filled.BarChart,
        unselectedIcon = Icons.Outlined.BarChart,
        labelRes = R.string.nav_statistics,
    ),
}

/** Keeps the owning tab selected while the user is within one of its secondary screens. */
internal fun NavDestination.isSelectedFor(destination: TopLevelDestination): Boolean = when (destination) {
    TopLevelDestination.LIBRARY ->
        hasRoute(TopLevelRoute.ReadingDesk::class) ||
            hasRoute(TopLevelRoute.Library::class) ||
            hasRoute(SettingsRoute::class) ||
            hasRoute(HelpRoute::class) ||
            hasRoute(DiagnosticsRoute::class) ||
            hasRoute(DataUsageRoute::class) ||
            hasRoute(PrivacyRoute::class) ||
            hasRoute(SearchRoute::class) ||
            hasRoute(RecentlyDeletedRoute::class) ||
            hasRoute(ShelvesRoute::class) ||
            hasRoute(OfflineBooksRoute::class) ||
            hasRoute(GutenbergRoute::class) ||
            hasRoute(OpdsCatalogsRoute::class) ||
            hasRoute(OpdsBrowseRoute::class) ||
            hasRoute(ShelfDetailRoute::class) ||
            hasRoute(SeriesFolderRoute::class) ||
            hasRoute(BookDetailRoute::class)
    TopLevelDestination.NOTES -> hasRoute(TopLevelRoute.Notes::class)
    TopLevelDestination.STATISTICS ->
        hasRoute(TopLevelRoute.Statistics::class) ||
            hasRoute(VocabularyReviewRoute::class) ||
            hasRoute(LearnWordsRoute::class) ||
            hasRoute(HighlightReviewRoute::class)
}
