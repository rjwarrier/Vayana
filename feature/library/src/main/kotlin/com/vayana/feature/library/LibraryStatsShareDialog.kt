package com.vayana.feature.library

import android.graphics.Typeface
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ShortText
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.Fullscreen
import androidx.compose.material.icons.outlined.Image
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalLocale
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.core.content.res.ResourcesCompat
import com.vayana.core.common.ShareImageFormat
import com.vayana.core.common.shareBitmap
import com.vayana.core.common.shareText
import com.vayana.core.database.model.Book
import com.vayana.core.designsystem.theme.VayanaCircularProgressIndicator
import com.vayana.core.designsystem.tokens.Paddings
import com.vayana.core.designsystem.tokens.Radii
import com.vayana.core.designsystem.tokens.Sizes
import com.vayana.core.designsystem.tokens.Spacing
import com.vayana.core.resources.R
import java.text.NumberFormat
import java.time.Month
import java.time.format.TextStyle
import java.util.Locale
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * The full-screen "Year in books" share editor, laid out like the quote and book share editors: the card large
 * at the top, a strip of layout thumbnails beneath it, and Share text / Share image along the bottom. Tapping the
 * preview opens the exact 1080px image that will be shared.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun LibraryStatsShareDialog(
    books: List<Book>,
    yearlyBooksGoal: Int,
    onDismiss: () -> Unit,
    finishedFraction: Float = DefaultFinishedFraction,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val density = LocalDensity.current
    val snapshot = remember(books, yearlyBooksGoal, finishedFraction) {
        yearInBooksSnapshot(books, yearlyBooksGoal, finishedFraction = finishedFraction)
    }
    var layoutName by rememberSaveable { mutableStateOf(LibraryShareLayout.WALL.name) }
    val layout = LibraryShareLayout.valueOf(layoutName)
    var sharing by remember { mutableStateOf(false) }
    var failed by remember { mutableStateOf(false) }
    var viewingFullImage by remember { mutableStateOf(false) }
    val imageChooser = stringResource(R.string.library_stats_share_chooser)
    val textChooser = stringResource(R.string.share_card_share_text)
    val fonts = remember(context) {
        LibraryShareFonts(
            serif = runCatching { ResourcesCompat.getFont(context, com.vayana.feature.library.R.font.literata_share) }.getOrNull()
                ?: Typeface.create("serif", Typeface.BOLD),
            sans = runCatching { ResourcesCompat.getFont(context, com.vayana.feature.library.R.font.manrope_share) }.getOrNull()
                ?: Typeface.create("sans-serif", Typeface.NORMAL),
        )
    }
    val copy = yearInBooksShareCopy(snapshot)
    var showCovers by rememberSaveable { mutableStateOf(true) }
    // Every finished book's cover, decoded small once; null until loaded, so the first preview already has them.
    val loadedCovers by produceState<Map<Long, YearCover>?>(null, snapshot) {
        value = withContext(Dispatchers.IO) { loadYearCovers(snapshot.books) }
    }
    val covers = if (showCovers) loadedCovers else emptyMap()

    // Previews are drawn at about the pixel size they're shown at and kept per layout, so flipping between
    // layouts is instant after the first look. The full-size image is only rendered to view or share it.
    val previews = remember(snapshot, copy, fonts, covers) { mutableStateMapOf<LibraryShareLayout, ImageBitmap>() }
    val thumbnails = remember(snapshot, copy, fonts, covers) { mutableStateMapOf<LibraryShareLayout, ImageBitmap>() }
    val thumbnailScale = with(density) { ThumbnailWidth.toPx() } / LibraryShareFormat.SQUARE.width
    LaunchedEffect(thumbnails) {
        val drawn = covers ?: return@LaunchedEffect
        for (choice in LibraryShareLayout.entries) {
            if (choice in thumbnails) continue
            thumbnails[choice] = withContext(Dispatchers.Default) {
                renderYearInBooksCard(context, choice, snapshot, copy, fonts, scale = thumbnailScale, covers = drawn).asImageBitmap()
            }
        }
    }

    fun shareImage() {
        val shared = layout
        val drawn = covers.orEmpty()
        sharing = true
        failed = false
        scope.launch {
            try {
                val image = withContext(Dispatchers.Default) { renderYearInBooksCard(context, shared, snapshot, copy, fonts, covers = drawn) }
                try {
                    context.shareBitmap(image, imageChooser,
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
    }

    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false),
    ) {
        Scaffold(
            topBar = {
                TopAppBar(
                    navigationIcon = {
                        IconButton(onClick = onDismiss) {
                            Icon(Icons.Outlined.Close, contentDescription = stringResource(R.string.share_quote_close))
                        }
                    },
                    title = { Text(stringResource(R.string.library_stats_share_title), maxLines = 1, overflow = TextOverflow.Ellipsis) },
                )
            },
            bottomBar = {
                Surface(color = MaterialTheme.colorScheme.surfaceContainer) {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .navigationBarsPadding()
                            .padding(horizontal = Paddings.screenHorizontal, vertical = Spacing.md),
                        verticalArrangement = Arrangement.spacedBy(Spacing.sm),
                    ) {
                        if (failed) {
                            Text(stringResource(R.string.library_stats_share_failed), color = MaterialTheme.colorScheme.error,
                                style = MaterialTheme.typography.bodySmall)
                        }
                        Row(horizontalArrangement = Arrangement.spacedBy(Spacing.sm)) {
                            OutlinedButton(
                                onClick = { context.shareText(yearInBooksShareText(snapshot, copy), textChooser); onDismiss() },
                                modifier = Modifier.weight(1f),
                            ) {
                                Icon(Icons.AutoMirrored.Outlined.ShortText, null, Modifier.size(ButtonDefaults.IconSize))
                                Spacer(Modifier.width(ButtonDefaults.IconSpacing))
                                Text(textChooser, maxLines = 1)
                            }
                            Button(onClick = ::shareImage, enabled = !sharing, modifier = Modifier.weight(1f)) {
                                if (sharing) {
                                    VayanaCircularProgressIndicator(
                                        modifier = Modifier.size(Sizes.iconSmall),
                                        color = MaterialTheme.colorScheme.onPrimary,
                                    )
                                } else {
                                    Icon(Icons.Outlined.Image, null, Modifier.size(ButtonDefaults.IconSize))
                                    Spacer(Modifier.width(ButtonDefaults.IconSpacing))
                                    Text(stringResource(R.string.share_card_share_image), maxLines = 1)
                                }
                            }
                        }
                    }
                }
            },
        ) { padding ->
            Column(Modifier.fillMaxSize().padding(padding)) {
                BoxWithConstraints(
                    modifier = Modifier
                        .weight(1f)
                        .fillMaxWidth()
                        .padding(horizontal = Paddings.screenHorizontal, vertical = Spacing.md),
                    contentAlignment = Alignment.Center,
                ) {
                    val ratio = layout.format.width.toFloat() / layout.format.height
                    val previewWidth = minOf(maxWidth, maxHeight * ratio)
                    val previewScale = with(density) { previewWidth.toPx() } / layout.format.width
                    LaunchedEffect(layout, previews) {
                        val drawn = covers ?: return@LaunchedEffect
                        if (layout in previews) return@LaunchedEffect
                        previews[layout] = withContext(Dispatchers.Default) {
                            renderYearInBooksCard(context, layout, snapshot, copy, fonts, scale = previewScale, covers = drawn)
                        }.asImageBitmap()
                    }
                    val preview = previews[layout]
                    val description = stringResource(R.string.library_stats_share_preview_description, snapshot.bookCount, snapshot.year)
                    Box(
                        modifier = Modifier
                            .size(previewWidth, previewWidth / ratio)
                            .clip(RoundedCornerShape(Radii.large))
                            .background(Color(layout.palette.background))
                            .clickable(enabled = preview != null) { viewingFullImage = true },
                        contentAlignment = Alignment.Center,
                    ) {
                        if (preview == null) {
                            VayanaCircularProgressIndicator()
                        } else {
                            Image(preview, description, Modifier.fillMaxSize(), contentScale = ContentScale.Fit)
                            Surface(
                                shape = RoundedCornerShape(Radii.large),
                                color = Color.Black.copy(alpha = 0.45f),
                                contentColor = Color.White,
                                modifier = Modifier.align(Alignment.BottomEnd).padding(Spacing.sm),
                            ) {
                                Icon(Icons.Outlined.Fullscreen, stringResource(R.string.library_stats_share_view_full),
                                    Modifier.padding(Spacing.xs).size(Sizes.iconSmall))
                            }
                        }
                    }
                }
                Text(
                    stringResource(R.string.library_stats_share_layout),
                    style = MaterialTheme.typography.labelLarge,
                    modifier = Modifier.padding(horizontal = Paddings.screenHorizontal),
                )
                LazyRow(
                    contentPadding = PaddingValues(horizontal = Paddings.screenHorizontal, vertical = Spacing.sm),
                    horizontalArrangement = Arrangement.spacedBy(Spacing.sm),
                ) {
                    items(LibraryShareLayout.entries) { choice ->
                        LayoutThumbnail(
                            label = stringResource(choice.label),
                            thumbnail = thumbnails[choice],
                            ratio = choice.format.width.toFloat() / choice.format.height,
                            background = Color(choice.palette.background),
                            selected = choice == layout,
                            onClick = { layoutName = choice.name; failed = false },
                        )
                    }
                }
                // Only where the layout has covers to show, and only if any finished book has one.
                if (layout.usesCovers && !loadedCovers.isNullOrEmpty()) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .toggleable(value = showCovers, role = Role.Switch, onValueChange = { showCovers = it })
                            .padding(horizontal = Paddings.screenHorizontal, vertical = Spacing.sm),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(Modifier.weight(1f)) {
                            Text(stringResource(R.string.library_stats_share_covers), style = MaterialTheme.typography.bodyLarge)
                            Text(
                                stringResource(R.string.library_stats_share_covers_subtitle),
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                        Switch(checked = showCovers, onCheckedChange = null)
                    }
                }
            }
        }
        if (viewingFullImage) {
            FullYearImage(
                layout = layout,
                render = { renderYearInBooksCard(context, layout, snapshot, copy, fonts, covers = covers.orEmpty()) },
                description = stringResource(R.string.library_stats_share_preview_description, snapshot.bookCount, snapshot.year),
                onClose = { viewingFullImage = false },
            )
        }
    }
}

/** A layout choice: its real card in miniature with the name beneath, outlined when picked. */
@Composable
private fun LayoutThumbnail(
    label: String,
    thumbnail: ImageBitmap?,
    ratio: Float,
    background: Color,
    selected: Boolean,
    onClick: () -> Unit,
) {
    val outline = if (selected) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outlineVariant
    Column(
        modifier = Modifier.width(ThumbnailWidth).clip(RoundedCornerShape(Radii.medium)).clickable(onClick = onClick),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Box(Modifier.height(ThumbnailWidth / (9f / 16f)).fillMaxWidth(), contentAlignment = Alignment.Center) {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .aspectRatio(ratio)
                    .clip(RoundedCornerShape(Radii.small))
                    .background(background)
                    .border(BorderStroke(if (selected) 3.dp else 1.dp, outline), RoundedCornerShape(Radii.small)),
            ) {
                if (thumbnail != null) Image(thumbnail, null, Modifier.fillMaxSize(), contentScale = ContentScale.Fit)
            }
        }
        Text(
            label,
            style = MaterialTheme.typography.labelMedium,
            color = if (selected) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.padding(top = Spacing.xs),
        )
    }
}

/** The exact image that will be shared, full size on black; tap or Back to return. */
@Composable
private fun FullYearImage(layout: LibraryShareLayout, render: () -> android.graphics.Bitmap, description: String, onClose: () -> Unit) {
    BackHandler(onBack = onClose)
    val image by produceState<ImageBitmap?>(null, layout) {
        value = withContext(Dispatchers.Default) { render().asImageBitmap() }
    }
    Box(
        modifier = Modifier.fillMaxSize().background(Color.Black).clickable(onClick = onClose),
        contentAlignment = Alignment.Center,
    ) {
        val current = image
        if (current == null) {
            VayanaCircularProgressIndicator(color = Color.White)
        } else {
            Image(current, description, Modifier.fillMaxSize().statusBarsPadding().navigationBarsPadding().padding(Spacing.md),
                contentScale = ContentScale.Fit)
        }
        IconButton(onClick = onClose, modifier = Modifier.align(Alignment.TopEnd).statusBarsPadding().padding(Spacing.sm)) {
            Icon(Icons.Outlined.Close, stringResource(R.string.share_quote_close), tint = Color.White)
        }
    }
}

@Composable
private fun yearInBooksShareCopy(snapshot: YearInBooksSnapshot): YearInBooksShareCopy {
    val locale = LocalLocale.current.platformLocale
    val monthAbbreviations = remember(locale) { (1..12).map { Month.of(it).getDisplayName(TextStyle.SHORT, locale) } }
    return YearInBooksShareCopy(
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
}

/** The plain-text version: headline, totals, then every book in the order it was finished. */
internal fun yearInBooksShareText(snapshot: YearInBooksSnapshot, copy: YearInBooksShareCopy): String = buildString {
    val number = NumberFormat.getIntegerInstance()
    appendLine(copy.eyebrowWall)
    append("${number.format(snapshot.bookCount)} ${copy.booksHeadline}")
    if (snapshot.pagesKnown) append(" · ${number.format(snapshot.totalPages)} ${copy.pagesLabel}")
    appendLine(" · ${number.format(snapshot.totalHours)} ${copy.hoursLabel}")
    if (snapshot.books.isNotEmpty()) appendLine()
    snapshot.books.forEach { book ->
        append("${book.order}. ${book.title}")
        book.author?.trim()?.takeIf(String::isNotEmpty)?.let { append(" — $it") }
        appendLine()
    }
    appendLine()
    append("Vayana · ${copy.tagline}")
}

private val ThumbnailWidth = 72.dp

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
