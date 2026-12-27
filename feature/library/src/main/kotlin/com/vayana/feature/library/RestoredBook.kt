package com.vayana.feature.library

import androidx.annotation.StringRes
import androidx.compose.material3.SnackbarDuration
import androidx.compose.material3.SnackbarHostState
import androidx.compose.runtime.Composable
import androidx.compose.ui.res.stringResource
import com.vayana.core.database.model.Book
import com.vayana.core.resources.R

/** A book back from Recently deleted, and the name of the screen that lists it now. */
data class RestoredBook(val id: Long, val title: String, @param:StringRes val screen: Int) {
    companion object {
        /** Audiobooks, paper books and the like never appear among Books, so they seem lost unless this says so. */
        fun of(book: Book) = RestoredBook(
            id = book.id,
            title = book.title,
            screen = if (book.format.isOffline) R.string.offline_books_title else R.string.nav_library,
        )
    }
}

/** Says where a restored book went and offers to open it. */
@Composable
internal fun RestoredBookEffect(
    restored: RestoredBook?,
    snackbarHostState: SnackbarHostState,
    onShown: (RestoredBook) -> Unit,
    onOpen: (Long) -> Unit,
) {
    val message = restored?.let { stringResource(R.string.library_restored_to, it.title, stringResource(it.screen)) }
    NoticeEffect(
        notice = restored,
        message = message,
        snackbarHostState = snackbarHostState,
        actionLabel = stringResource(R.string.gutenberg_open_in_library),
        duration = SnackbarDuration.Long,
        onAction = { onOpen(it.id) },
        onShown = onShown,
    )
}
