package com.vayana.feature.library

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.LocalIndication
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.shape.CircleShape
import com.vayana.core.designsystem.component.*
import androidx.compose.foundation.layout.*
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.vayana.core.database.model.*
import com.vayana.core.designsystem.theme.*
import com.vayana.core.designsystem.tokens.*
import com.vayana.core.resources.R

/** One primary action; catalog and status actions live in the accessible overflow menu. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun ReadingDeskBookCard(book: Book, primaryLabel: String, busy: Boolean,
    onPrimary: () -> Unit, onDetails: () -> Unit, onPause: () -> Unit, onFinish: () -> Unit, onNotReading: () -> Unit,
    onHistory: (() -> Unit)?, onLog: (() -> Unit)?, modifier: Modifier = Modifier) {
    val touchSize = if (LocalDisplayProfile.current == DisplayProfile.E_INK) 56.dp else 48.dp
    val cardInteraction = remember(book.id) { MutableInteractionSource() }
    val cardShape = RoundedCornerShape(Radii.extraLargeIncreased)
    val (formatContainer, formatInk, accent) = when (book.format) {
        BookFormat.AUDIOBOOK -> Triple(MaterialTheme.colorScheme.tertiaryContainer, MaterialTheme.colorScheme.onTertiaryContainer, MaterialTheme.colorScheme.tertiary)
        BookFormat.PHYSICAL -> Triple(MaterialTheme.colorScheme.secondaryContainer, MaterialTheme.colorScheme.onSecondaryContainer, MaterialTheme.colorScheme.secondary)
        else -> Triple(MaterialTheme.colorScheme.primaryContainer, MaterialTheme.colorScheme.onPrimaryContainer, MaterialTheme.colorScheme.primary)
    }
    val formatIcon = if (book.format.isOffline) book.format.offlineIcon() else Icons.Outlined.AutoStories
    var menu by remember(book.id) { mutableStateOf(false) }
    val hasProgress = book.readingPercent > 0f || book.lastLocator != null ||
        (book.format.tracksPages && book.pageCount != null)
    val progress = book.shownReadingPercent
    Surface(shape = cardShape, color = MaterialTheme.colorScheme.surfaceContainerLow,
        border = if (isMonochromeEink()) BorderStroke(1.5.dp, MaterialTheme.colorScheme.outline) else null,
        modifier = modifier.fillMaxWidth().deskContentSize()
            .clip(cardShape)
            .clickable(
                enabled = !busy, role = Role.Button,
                interactionSource = cardInteraction, indication = LocalIndication.current,
                onClickLabel = primaryLabel, onClick = onPrimary,
            )) {
        Column(Modifier.padding(Paddings.card)) {
            Row(horizontalArrangement = Arrangement.spacedBy(Spacing.md), verticalAlignment = Alignment.Top) {
                BookCover(book, Modifier.width(Sizes.coverWidthMin)
                    .bookSharedElement(book.id, BookOpenTransitionSource.DESK_COVER), shape = RoundedCornerShape(Radii.medium))
                Column(
                    Modifier.weight(1f).heightIn(min = Sizes.coverWidthMin / Sizes.coverAspectRatio),
                    verticalArrangement = Arrangement.SpaceBetween,
                ) {
                    Row(verticalAlignment = Alignment.Top) {
                        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(Spacing.xs)) {
                            Text(book.title,
                                style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold,
                                maxLines = 3, overflow = TextOverflow.Ellipsis)
                            book.author?.takeIf { it.isNotBlank() }?.let {
                                Text(it, style = MaterialTheme.typography.bodyMedium,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    maxLines = 2, overflow = TextOverflow.Ellipsis)
                            }
                        }
                        Box {
                            Surface(
                                shape = CircleShape,
                                color = MaterialTheme.colorScheme.surfaceContainerHigh,
                                contentColor = MaterialTheme.colorScheme.onSurfaceVariant,
                                border = if (isMonochromeEink()) BorderStroke(Strokes.hairlineEink, MaterialTheme.colorScheme.outline) else null,
                            ) {
                                IconButton(onClick = { menu = true }, modifier = Modifier.size(touchSize)) {
                                    Icon(Icons.Outlined.MoreVert, stringResource(R.string.desk_more_for, book.title))
                                }
                            }
                            VayanaDropdownMenu(expanded = menu, onDismissRequest = { menu = false }, groups = listOf(
                                VayanaMenuGroup(buildList {
                                    add(VayanaMenuItem(stringResource(R.string.desk_details), onDetails, Icons.Outlined.Info))
                                    onHistory?.let { add(VayanaMenuItem(stringResource(R.string.desk_history), it, Icons.Outlined.History)) }
                                    onLog?.let { add(VayanaMenuItem(stringResource(R.string.desk_log), it, Icons.Outlined.Edit)) }
                                }),
                                VayanaMenuGroup(listOf(
                                    VayanaMenuItem(stringResource(R.string.desk_not_reading), onNotReading, Icons.Outlined.RemoveCircleOutline, enabled = !busy),
                                    VayanaMenuItem(stringResource(R.string.desk_pause), onPause, Icons.Outlined.Pause, enabled = !busy),
                                    VayanaMenuItem(stringResource(R.string.desk_finish), onFinish, Icons.Outlined.CheckCircle, enabled = !busy),
                                ), label = stringResource(R.string.reading_disposition)),
                            ))
                        }
                    }
                    FlowRow(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(Spacing.sm),
                        verticalArrangement = Arrangement.spacedBy(Spacing.xs)) {
                        Surface(shape = Radii.chipShape, color = formatContainer, contentColor = formatInk) {
                            Row(Modifier.padding(horizontal = Spacing.sm, vertical = Spacing.xs),
                                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Spacing.xs)) {
                                Icon(formatIcon, null, Modifier.size(14.dp))
                                Text(book.format.displayLabel(), style = MaterialTheme.typography.labelSmall)
                            }
                        }
                        if (hasProgress) Text(
                            if (book.format.tracksPages && book.pageCount != null)
                                stringResource(R.string.desk_pages_progress, (book.pageCount!! * progress).toInt(), book.pageCount!!)
                            else stringResource(R.string.desk_progress, (progress * 100).toInt()),
                            style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.SemiBold,
                            color = MaterialTheme.colorScheme.onSurface,
                            modifier = Modifier.align(Alignment.CenterVertically))
                    }
                    if (hasProgress) VayanaLinearProgressIndicator(
                        progress = { progress },
                        modifier = Modifier.fillMaxWidth().padding(top = Spacing.xs),
                        color = accent, trackColor = MaterialTheme.colorScheme.surfaceContainerHighest,
                    )
                }
            }
        }
    }
}
