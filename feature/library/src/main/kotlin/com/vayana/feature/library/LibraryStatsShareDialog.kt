package com.vayana.feature.library

import android.graphics.Typeface
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalLocale
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.core.content.res.ResourcesCompat
import com.vayana.core.common.ShareImageFormat
import com.vayana.core.common.shareBitmap
import com.vayana.core.database.model.Book
import com.vayana.core.designsystem.sharecard.ShareCardOptionChip
import com.vayana.core.designsystem.tokens.Spacing
import com.vayana.core.resources.R
import java.time.Month
import java.time.format.TextStyle
import java.util.Locale
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

@Composable
internal fun LibraryStatsShareDialog(books: List<Book>, yearlyBooksGoal: Int, onDismiss: () -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val snapshot = remember(books, yearlyBooksGoal) { yearInBooksSnapshot(books, yearlyBooksGoal) }
    var layout by remember { mutableStateOf(LibraryShareLayout.WALL) }
    var sharing by remember { mutableStateOf(false) }
    var failed by remember { mutableStateOf(false) }
    val shareChooser = stringResource(R.string.library_stats_share_chooser)
    val fonts = remember(context) {
        LibraryShareFonts(
            serif = runCatching { ResourcesCompat.getFont(context, com.vayana.feature.library.R.font.literata_share) }.getOrNull()
                ?: Typeface.create("serif", Typeface.BOLD),
            sans = runCatching { ResourcesCompat.getFont(context, com.vayana.feature.library.R.font.manrope_share) }.getOrNull()
                ?: Typeface.create("sans-serif", Typeface.NORMAL),
        )
    }
    val locale = LocalLocale.current.platformLocale
    val monthAbbreviations = remember(locale) { (1..12).map { Month.of(it).getDisplayName(TextStyle.SHORT, locale) } }
    val copy = YearInBooksShareCopy(
        eyebrowWall = stringResource(R.string.year_in_books_share_eyebrow_wall, snapshot.year),
        eyebrowStats = stringResource(R.string.year_in_books_share_eyebrow_stats, snapshot.year),
        eyebrowShelf = stringResource(R.string.year_in_books_share_eyebrow_shelf, snapshot.year),
        eyebrowMosaic = stringResource(R.string.year_in_books_share_eyebrow_wall, snapshot.year),
        eyebrowTimeline = stringResource(R.string.year_in_books_share_eyebrow_timeline, snapshot.year),
        booksHeadline = stringResource(R.string.year_in_books_share_books),
        shelvedHeadlinePrefix = stringResource(R.string.year_in_books_share_shelved_prefix),
        shelvedHeadlineWord = stringResource(R.string.year_in_books_share_shelved_word),
        booksReadThisYear = stringResource(R.string.year_in_books_share_books_read_this_year),
        booksReadLabel = stringResource(R.string.year_in_books_share_books_read),
        toGoal = stringResource(R.string.year_in_books_share_to_goal),
        ofGoal = stringResource(R.string.year_in_books_share_of_goal),
        pagesLabel = stringResource(R.string.year_in_books_share_pages),
        hoursLabel = stringResource(R.string.year_in_books_share_hours),
        longestLabel = stringResource(R.string.year_in_books_share_longest),
        mostReadLabel = stringResource(R.string.year_in_books_share_most_read),
        booksByMonthLabel = stringResource(R.string.year_in_books_share_books_by_month),
        aboutAPageAverage = snapshot.averagePagesPerBook?.let { stringResource(R.string.year_in_books_share_about_a_book, it) }.orEmpty(),
        aboutAnHourAverage = stringResource(R.string.year_in_books_share_a_day, snapshot.averageMinutesPerDay),
        readInYear = stringResource(R.string.year_in_books_share_read_in_year, snapshot.year),
        booksStartToFinish = stringResource(R.string.year_in_books_share_start_to_finish),
        tagline = stringResource(R.string.year_in_books_share_tagline),
        unknownAuthor = stringResource(R.string.year_in_books_share_unknown_author),
        monthAbbreviations = monthAbbreviations,
    )
    val density = LocalDensity.current
    // Previews are drawn at roughly the pixel size they're shown at (about a third of the 1080px share
    // image on most phones) and cached per layout, so flipping between layouts is instant after the first
    // look. The full-size image is only rendered when the reader actually shares.
    val previews = remember(snapshot, copy, fonts) { mutableStateMapOf<LibraryShareLayout, ImageBitmap>() }
    LaunchedEffect(layout, previews) {
        if (layout in previews) return@LaunchedEffect
        val scale = with(density) { layout.previewMaxWidth.toPx() } / layout.format.width
        val rendered = withContext(Dispatchers.Default) {
            renderYearInBooksCard(context, layout, snapshot, copy, fonts, scale = scale)
        }
        // Compose's ImageBitmap and recorded draw commands share this bitmap. Let GC release it
        // once all references are gone; leaving the cache does not mean drawing has finished.
        previews[layout] = rendered.asImageBitmap()
    }
    val preview = previews[layout]
    val heightLimit = LocalConfiguration.current.screenHeightDp.dp * 0.9f
    Dialog(onDismissRequest = onDismiss, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Surface(
            modifier = Modifier.fillMaxWidth(0.94f).heightIn(max = heightLimit),
            shape = MaterialTheme.shapes.extraLarge,
            color = MaterialTheme.colorScheme.surfaceContainerHigh,
        ) {
            Column(
                modifier = Modifier.verticalScroll(rememberScrollState()).padding(Spacing.lg),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(Spacing.md),
            ) {
                Text(stringResource(R.string.library_stats_share_title), style = MaterialTheme.typography.titleLarge,
                    modifier = Modifier.fillMaxWidth())
                // A fixed-size frame for the preview, so the dialog doesn't jump while a layout first renders.
                Box(
                    modifier = Modifier.widthIn(max = layout.previewMaxWidth)
                        .fillMaxWidth()
                        .aspectRatio(layout.format.width.toFloat() / layout.format.height),
                    contentAlignment = Alignment.Center,
                ) {
                    if (preview == null) {
                        CircularProgressIndicator()
                    } else {
                        Image(
                            bitmap = preview,
                            contentDescription = stringResource(R.string.library_stats_share_preview_description,
                                snapshot.bookCount, snapshot.year),
                            contentScale = ContentScale.Fit,
                            modifier = Modifier.fillMaxSize(),
                        )
                    }
                }
                Column(modifier = Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(Spacing.md)) {
                    Text(stringResource(R.string.library_stats_share_layout), style = MaterialTheme.typography.labelLarge)
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(Spacing.sm)) {
                        LibraryShareLayout.entries.forEach { choice ->
                            ShareCardOptionChip(selected = layout == choice, label = stringResource(choice.label),
                                onClick = { layout = choice })
                        }
                    }
                }
                if (failed) Text(stringResource(R.string.library_stats_share_failed), color = MaterialTheme.colorScheme.error,
                    style = MaterialTheme.typography.bodySmall)
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(Spacing.sm)) {
                    OutlinedButton(onClick = onDismiss, modifier = Modifier.weight(1f)) {
                        Text(stringResource(R.string.settings_reset_all_cancel))
                    }
                    Button(
                        onClick = {
                            val shared = layout
                            sharing = true
                            failed = false
                            scope.launch {
                                try {
                                    val image = withContext(Dispatchers.Default) {
                                        renderYearInBooksCard(context, shared, snapshot, copy, fonts)
                                    }
                                    try {
                                        context.shareBitmap(image, shareChooser,
                                            "vayana_year_in_books_${shared.name.lowercase(Locale.ROOT)}", ShareImageFormat.PNG)
                                    } finally {
                                        // Never handed to Compose; the PNG is already written, so free the ~8 MB now.
                                        image.recycle()
                                    }
                                    onDismiss()
                                } catch (cancelled: CancellationException) {
                                    throw cancelled
                                } catch (_: Exception) {
                                    failed = true
                                } finally {
                                    sharing = false
                                }
                            }
                        },
                        enabled = !sharing,
                        modifier = Modifier.weight(1f),
                    ) { Text(stringResource(R.string.share_card_share_image)) }
                }
            }
        }
    }
}

internal val LibraryShareLayout.label: Int get() = when (this) {
    LibraryShareLayout.WALL -> R.string.library_stats_share_layout_wall
    LibraryShareLayout.STATS -> R.string.library_stats_share_layout_stats
    LibraryShareLayout.SHELF -> R.string.library_stats_share_layout_shelf
    LibraryShareLayout.MOSAIC -> R.string.library_stats_share_layout_mosaic
    LibraryShareLayout.LIST -> R.string.library_stats_share_layout_list
    LibraryShareLayout.TIMELINE -> R.string.library_stats_share_layout_timeline
}

/** The widest the preview is drawn in the dialog; also sets the preview's render resolution. */
private val LibraryShareLayout.previewMaxWidth: Dp
    get() = if (format == LibraryShareFormat.STORY) 218.dp else 280.dp

internal data class LibraryShareFonts(val serif: Typeface, val sans: Typeface)
