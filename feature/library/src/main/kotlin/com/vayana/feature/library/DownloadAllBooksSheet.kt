package com.vayana.feature.library

import android.text.format.Formatter
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.CloudDownload
import androidx.compose.material.icons.outlined.CloudDone
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material.icons.outlined.Wifi
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialShapes
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.material3.toShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.vayana.core.database.model.Book
import com.vayana.core.designsystem.component.VayanaLoadingIndicator
import com.vayana.core.designsystem.component.morphingButtonShapes
import com.vayana.core.designsystem.theme.VayanaLinearWavyProgressIndicator
import com.vayana.core.designsystem.tokens.Paddings
import com.vayana.core.designsystem.tokens.Radii
import com.vayana.core.designsystem.tokens.Sizes
import com.vayana.core.designsystem.tokens.Spacing
import com.vayana.core.resources.R

/**
 * Download all books: every ebook that is only in cloud sync, queued at once (setting up a tablet).
 *
 * Before: what it costs (books, size, free space) and the Wi-Fi choice. After: one progress figure,
 * then what is downloading now and what has arrived, newest first. Waiting books are only a count,
 * so a large library is not a long list to scroll through.
 */
@OptIn(ExperimentalMaterial3Api::class, ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun DownloadAllBooksSheet(allBooks: List<Book>, onDismiss: () -> Unit, onOpen: (Book) -> Unit) {
    val viewModel: OfflinePreparationViewModel = hiltViewModel()
    val rows by viewModel.rows.collectAsStateWithLifecycle()
    val busy by viewModel.busy.collectAsStateWithLifecycle()
    val error by viewModel.error.collectAsStateWithLifecycle()
    val context = LocalContext.current
    // Fixed when the sheet opens: books stop being cloud-only as they arrive, and still count here.
    val ids = remember { allBooks.cloudOnlyReadableIds() }
    val byId = remember(allBooks) { allBooks.associateBy { it.id } }
    val books = remember(byId, ids) { ids.mapNotNull { byId[it] } }
    val pending = books.filter { it.isCloudOnlyReadable() }
    val progress = downloadAllProgress(books, rows)

    // Arrival order, newest first; books already here when the sheet opened go after them.
    val arrived = remember { mutableStateListOf<Long>() }
    LaunchedEffect(books) {
        val local = books.filterNot { it.isCloudOnlyReadable() }.map { it.id }
        val fresh = local.filterNot { it in arrived }
        if (arrived.isEmpty()) arrived.addAll(fresh) else fresh.forEach { arrived.add(0, it) }
    }
    val downloaded = arrived.mapNotNull { byId[it] }
    // Jobs left waiting out an old retry delay start again now.
    LaunchedEffect(Unit) { viewModel.resume(books.filter { it.isCloudOnlyReadable() }) }

    val downloadBytes = offlineDownloadBytes(pending)
    val freeBytes = remember(pending.size) { context.filesDir.usableSpace }
    val fits = offlineDownloadFits(downloadBytes, freeBytes)
    var wifiOnly by rememberSaveable { mutableStateOf(true) }
    // Nothing to download: go straight to the finished state.
    val started = progress.started || books.isEmpty()

    ModalBottomSheet(onDismissRequest = onDismiss, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)) {
        LazyColumn(
            // Once running, the sheet keeps one height: books arriving fill the list, not the sheet.
            modifier = Modifier.fillMaxWidth().then(if (started && books.isNotEmpty()) Modifier.fillMaxHeight(RunningSheetHeight) else Modifier),
            contentPadding = androidx.compose.foundation.layout.PaddingValues(
                start = Paddings.screenHorizontal, end = Paddings.screenHorizontal, bottom = Spacing.xl),
            verticalArrangement = Arrangement.spacedBy(Spacing.md),
        ) {
            item(key = "header") {
                DownloadAllHeader(
                    done = progress.complete,
                    subtitle = stringResource(
                        if (progress.complete) R.string.download_all_complete_body else R.string.download_all_subtitle),
                )
            }
            if (!started) {
                item(key = "stats") {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(Spacing.sm)) {
                        StatTile(books.size.toString(), stringResource(R.string.download_all_stat_books))
                        StatTile(Formatter.formatShortFileSize(context, downloadBytes), stringResource(R.string.download_all_stat_size))
                        StatTile(Formatter.formatShortFileSize(context, freeBytes), stringResource(R.string.download_all_stat_free))
                    }
                }
                item(key = "storage") { StorageMeter(downloadBytes, freeBytes, fits) }
                item(key = "wifi") {
                    Surface(
                        onClick = { wifiOnly = !wifiOnly },
                        shape = RoundedCornerShape(Radii.largeIncreased),
                        color = MaterialTheme.colorScheme.surfaceContainerHigh,
                    ) {
                        Row(Modifier.fillMaxWidth().padding(Spacing.md), verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(Spacing.md)) {
                            Icon(Icons.Outlined.Wifi, null, tint = MaterialTheme.colorScheme.primary)
                            Column(Modifier.weight(1f)) {
                                Text(stringResource(R.string.download_all_wifi_title), style = MaterialTheme.typography.titleSmall)
                                Text(stringResource(R.string.download_all_wifi_body), style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                            Switch(checked = wifiOnly, onCheckedChange = null)
                        }
                    }
                }
                if (error) item(key = "error") { Text(stringResource(R.string.tools_failed), color = MaterialTheme.colorScheme.error) }
                item(key = "start") {
                    Button(
                        onClick = { viewModel.enqueue(downloadAllOrder(pending), null, wifiOnly) },
                        enabled = !busy && pending.isNotEmpty() && fits,
                        shapes = morphingButtonShapes(),
                        modifier = Modifier.fillMaxWidth().heightIn(min = DownloadAllButtonHeight),
                    ) {
                        if (busy) VayanaLoadingIndicator(Modifier.size(Sizes.iconSmall))
                        else Icon(Icons.Outlined.CloudDownload, null)
                        Spacer(Modifier.width(Spacing.sm))
                        Text(pluralStringResource(R.plurals.download_all_start, pending.size, pending.size),
                            style = MaterialTheme.typography.titleMedium)
                    }
                }
            } else {
                if (books.isEmpty()) item(key = "nothing-left") {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                        Button(onClick = onDismiss, shapes = morphingButtonShapes()) { Text(stringResource(R.string.library_import_done)) }
                    }
                } else item(key = "progress") {
                    ProgressCard(progress, onRetry = { progress.failedRows.forEach(viewModel::retry) }, onHide = onDismiss)
                }
                if (progress.failed.isNotEmpty()) {
                    item(key = "failed-heading") { SectionTitle(stringResource(R.string.download_all_failed_section), Modifier.animateItem()) }
                    items(progress.failed, key = { "failed-${it.id}" }) { book ->
                        BookLine(book, BookLineState.FAILED, Modifier.animateItem()) {}
                    }
                }
                if (downloaded.isNotEmpty()) {
                    item(key = "done-heading") { SectionTitle(stringResource(R.string.download_all_downloaded_section), Modifier.animateItem()) }
                    items(downloaded, key = { "done-${it.id}" }) { book ->
                        BookLine(book, BookLineState.DOWNLOADED, Modifier.animateItem()) { onOpen(book) }
                    }
                }
            }
        }
    }
}

/** The queue order: Read Next first (as queued), then the most recently read, then by title. */
internal fun downloadAllOrder(books: List<Book>): List<Book> = books.sortedWith(
    compareBy<Book> { it.readNextAddedAt ?: Long.MAX_VALUE }
        .thenByDescending { it.lastReadAt ?: 0L }
        .thenBy { it.title.lowercase() },
)

/** Where a Download all run stands, from the books it covers and their background jobs. */
internal data class DownloadAllProgress(
    val total: Int,
    val downloaded: Int,
    val active: List<Book>,
    val failed: List<Book>,
    val failedRows: List<PreparationRow>,
    val waiting: Int,
    val started: Boolean,
) {
    /** Everything is here, including a library with nothing in the cloud to begin with. */
    val complete: Boolean get() = downloaded == total
    val fraction: Float get() = if (total == 0) 1f else downloaded.toFloat() / total
}

internal fun downloadAllProgress(books: List<Book>, rows: List<PreparationRow>): DownloadAllProgress {
    val ids = books.mapTo(HashSet()) { it.id }
    val pending = books.filter { it.isCloudOnlyReadable() }
    val pendingIds = pending.mapTo(HashSet()) { it.id }
    val jobs = rows.filter { it.book.id in ids }
    val active = jobs.filter { it.state == PreparationState.DOWNLOADING && it.book.id in pendingIds }
    val failedRows = jobs.filter { it.state == PreparationState.FAILED && it.book.id in pendingIds }
    val activeIds = active.mapTo(HashSet()) { it.book.id }
    val failedIds = failedRows.mapTo(HashSet()) { it.book.id }
    return DownloadAllProgress(
        total = books.size,
        downloaded = books.size - pending.size,
        active = pending.filter { it.id in activeIds },
        failed = pending.filter { it.id in failedIds },
        failedRows = failedRows,
        waiting = pending.count { it.id !in activeIds && it.id !in failedIds },
        started = jobs.isNotEmpty(),
    )
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun DownloadAllHeader(done: Boolean, subtitle: String) {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Spacing.md)) {
        Surface(
            shape = MaterialShapes.Cookie9Sided.toShape(),
            color = if (done) MaterialTheme.colorScheme.tertiaryContainer else MaterialTheme.colorScheme.primaryContainer,
            contentColor = if (done) MaterialTheme.colorScheme.onTertiaryContainer else MaterialTheme.colorScheme.onPrimaryContainer,
            modifier = Modifier.size(DownloadAllBadgeSize),
        ) {
            Box(contentAlignment = Alignment.Center) {
                Icon(if (done) Icons.Outlined.CloudDone else Icons.Outlined.CloudDownload, null, Modifier.size(Sizes.iconLarge))
            }
        }
        Column(Modifier.weight(1f)) {
            Text(stringResource(if (done) R.string.download_all_complete_title else R.string.tools_download_all),
                style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.SemiBold)
            Text(subtitle, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}

@Composable
private fun RowScope.StatTile(value: String, label: String) {
    Surface(Modifier.weight(1f), shape = RoundedCornerShape(Radii.largeIncreased), color = MaterialTheme.colorScheme.surfaceContainerHigh) {
        Column(Modifier.padding(Spacing.md)) {
            Text(value, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold, maxLines = 1)
            Text(label, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1)
        }
    }
}

/** The download's share of the free space, as one bar; red when it does not fit. */
@Composable
private fun StorageMeter(downloadBytes: Long, freeBytes: Long, fits: Boolean) {
    val context = LocalContext.current
    val share = if (freeBytes <= 0) 1f else (downloadBytes.toFloat() / freeBytes).coerceIn(0f, 1f)
    val fill = if (fits) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.error
    Column(verticalArrangement = Arrangement.spacedBy(Spacing.xs)) {
        Box(Modifier.fillMaxWidth().height(StorageBarHeight).background(MaterialTheme.colorScheme.surfaceContainerHighest, CircleShape)) {
            // At least a sliver, so a small download still shows on a large free space.
            Box(Modifier.fillMaxHeight().fillMaxWidth(maxOf(share, MinimumStorageShare)).background(fill, CircleShape))
        }
        Text(
            if (fits) stringResource(R.string.download_all_storage,
                Formatter.formatShortFileSize(context, downloadBytes), Formatter.formatShortFileSize(context, freeBytes))
            else stringResource(R.string.offline_prepare_no_space),
            style = MaterialTheme.typography.bodySmall,
            color = if (fits) MaterialTheme.colorScheme.onSurfaceVariant else MaterialTheme.colorScheme.error,
        )
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun ProgressCard(progress: DownloadAllProgress, onRetry: () -> Unit, onHide: () -> Unit) {
    Surface(shape = RoundedCornerShape(Radii.extraLarge), color = MaterialTheme.colorScheme.surfaceContainerHigh) {
        Column(Modifier.fillMaxWidth().padding(Spacing.lg), verticalArrangement = Arrangement.spacedBy(Spacing.sm)) {
            Row(verticalAlignment = Alignment.Bottom) {
                Text("${progress.downloaded}", style = MaterialTheme.typography.displaySmall, fontWeight = FontWeight.Bold,
                    color = MaterialTheme.colorScheme.primary)
                Text(" / ${progress.total}", style = MaterialTheme.typography.headlineSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(bottom = Spacing.xs))
                Spacer(Modifier.weight(1f))
                Text(stringResource(R.string.download_all_downloaded_label), style = MaterialTheme.typography.labelLarge,
                    color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(bottom = Spacing.xs))
            }
            VayanaLinearWavyProgressIndicator(progress = { progress.fraction }, modifier = Modifier.fillMaxWidth())
            if (!progress.complete) {
                // A fixed number of slots, filled or not, so the card never changes height as books start.
                Text(stringResource(R.string.download_all_now), style = MaterialTheme.typography.labelLarge,
                    color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(top = Spacing.xs))
                repeat(DownloadSlots) { index -> NowSlot(progress.active.getOrNull(index)) }
            }
            val status = buildList {
                if (progress.waiting > 0) add(pluralStringResource(R.plurals.download_all_waiting, progress.waiting, progress.waiting))
                if (progress.failed.isNotEmpty()) add(pluralStringResource(R.plurals.download_all_failed, progress.failed.size, progress.failed.size))
            }
            if (status.isNotEmpty()) Text(status.joinToString(" · "), style = MaterialTheme.typography.bodyMedium)
            if (!progress.complete) Text(stringResource(R.string.download_all_background), style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant)
            Row(Modifier.fillMaxWidth().padding(top = Spacing.xs), horizontalArrangement = Arrangement.spacedBy(Spacing.sm, Alignment.End)) {
                if (progress.failed.isNotEmpty()) FilledTonalButton(onClick = onRetry, shapes = morphingButtonShapes()) {
                    Text(stringResource(R.string.download_all_retry))
                }
                Button(onClick = onHide, shapes = morphingButtonShapes()) {
                    Text(stringResource(if (progress.complete) R.string.library_import_done else R.string.download_all_hide))
                }
            }
        }
    }
}

@Composable
private fun SectionTitle(text: String, modifier: Modifier = Modifier) {
    Text(text, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold, modifier = modifier.padding(top = Spacing.xs))
}

/** One line of the "Downloading now" slots: the book, or a quiet placeholder of the same height. */
@Composable
private fun NowSlot(book: Book?) {
    Row(Modifier.fillMaxWidth().height(NowSlotHeight), verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(Spacing.md)) {
        if (book != null) {
            VayanaLoadingIndicator(Modifier.size(Sizes.iconLarge))
            Text(book.title, style = MaterialTheme.typography.titleSmall, maxLines = 1, overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f))
        } else {
            Box(Modifier.size(Sizes.iconLarge).background(MaterialTheme.colorScheme.surfaceContainerHighest, CircleShape))
            Box(Modifier.weight(1f).height(Spacing.sm).background(MaterialTheme.colorScheme.surfaceContainerHighest, CircleShape))
        }
    }
}

private enum class BookLineState { DOWNLOADING, DOWNLOADED, FAILED }

@Composable
private fun BookLine(book: Book, state: BookLineState, modifier: Modifier = Modifier, onClick: () -> Unit) {
    val container = when (state) {
        BookLineState.DOWNLOADING -> MaterialTheme.colorScheme.primaryContainer
        BookLineState.FAILED -> MaterialTheme.colorScheme.errorContainer
        BookLineState.DOWNLOADED -> MaterialTheme.colorScheme.surfaceContainerLow
    }
    Surface(shape = RoundedCornerShape(Radii.largeIncreased), color = container,
        modifier = modifier.fillMaxWidth().then(if (state == BookLineState.DOWNLOADED) Modifier.clickable(onClick = onClick) else Modifier)) {
        Row(Modifier.padding(horizontal = Spacing.md, vertical = Spacing.sm), verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(Spacing.md)) {
            BookCover(book, Modifier.width(BookLineCoverWidth))
            Column(Modifier.weight(1f)) {
                Text(book.title, style = MaterialTheme.typography.titleSmall, maxLines = 2, overflow = TextOverflow.Ellipsis)
                book.author?.let {
                    Text(it, style = MaterialTheme.typography.bodySmall, maxLines = 1, overflow = TextOverflow.Ellipsis,
                        color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
            when (state) {
                BookLineState.DOWNLOADING -> VayanaLoadingIndicator(Modifier.size(Sizes.iconLarge))
                BookLineState.DOWNLOADED -> StateIcon(Icons.Outlined.CheckCircle, MaterialTheme.colorScheme.primary)
                BookLineState.FAILED -> StateIcon(Icons.Outlined.ErrorOutline, MaterialTheme.colorScheme.error)
            }
        }
    }
}

@Composable
private fun StateIcon(icon: ImageVector, tint: androidx.compose.ui.graphics.Color) = Icon(icon, null, tint = tint)

private val DownloadAllBadgeSize = 64.dp
private val NowSlotHeight = 40.dp
private const val DownloadSlots = 3
private const val RunningSheetHeight = 0.9f
private val DownloadAllButtonHeight = 56.dp
private val StorageBarHeight = 12.dp
private val BookLineCoverWidth = 36.dp
private const val MinimumStorageShare = 0.02f
