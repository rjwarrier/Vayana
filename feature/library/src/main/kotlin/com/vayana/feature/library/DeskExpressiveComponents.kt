package com.vayana.feature.library

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.AutoStories
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material.icons.outlined.Settings
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.vayana.core.designsystem.theme.*
import com.vayana.core.designsystem.tokens.*
import com.vayana.core.resources.R

/** A single toolbar row: title, Sync, Library, and a shared utility capsule. */
@Composable
internal fun ReadingDeskTopBar(
    onLibrary: () -> Unit,
    onSearch: () -> Unit,
    onSettings: () -> Unit,
    syncAction: @Composable (Modifier) -> Unit,
) {
    val touchSize = if (LocalDisplayProfile.current == DisplayProfile.E_INK) Sizes.touchTargetEink else Sizes.touchTarget
    val outline = BorderStroke(Strokes.outline, MaterialTheme.colorScheme.outlineVariant)
    Surface(color = MaterialTheme.colorScheme.background) {
        BoxWithConstraints(Modifier.fillMaxWidth().padding(horizontal = Paddings.screenHorizontal, vertical = Spacing.sm)) {
            val compact = maxWidth < 380.dp
            Row(Modifier.fillMaxWidth().heightIn(min = touchSize), verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(if (compact) Spacing.xs else Spacing.sm)) {
                Text(stringResource(R.string.app_name),
                    style = if (compact) MaterialTheme.typography.titleLarge else MaterialTheme.typography.headlineSmall,
                    maxLines = 1, overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f).padding(end = Spacing.xs))
                syncAction(Modifier.heightIn(min = touchSize))
                OutlinedButton(onClick = onLibrary, shape = CircleShape, border = outline,
                    modifier = Modifier.heightIn(min = touchSize),
                    colors = ButtonDefaults.outlinedButtonColors(contentColor = MaterialTheme.colorScheme.onSurface),
                    contentPadding = PaddingValues(horizontal = Spacing.md, vertical = Spacing.xs)) {
                    Text(stringResource(R.string.desk_library), style = MaterialTheme.typography.labelLarge, maxLines = 1)
                }
                Surface(shape = CircleShape, color = MaterialTheme.colorScheme.surfaceContainerLow, border = outline) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        IconButton(onClick = onSearch, modifier = Modifier.size(touchSize)) {
                            Icon(Icons.Outlined.Search, stringResource(R.string.desk_search_books), Modifier.size(Sizes.icon))
                        }
                        IconButton(onClick = onSettings, modifier = Modifier.size(touchSize)) {
                            Icon(Icons.Outlined.Settings, stringResource(R.string.desk_settings), Modifier.size(Sizes.icon))
                        }
                    }
                }
            }
        }
    }
}

/** The same connected, shape-morphing selection treatment used by Statistics. */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun DeskFormatSelector(selected: Int, counts: List<Int>, onSelect: (Int) -> Unit) {
    val labels = listOf(R.string.desk_all, R.string.desk_ebooks, R.string.desk_audio, R.string.desk_physical)
    val eink = LocalDisplayProfile.current == DisplayProfile.E_INK
    Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
        horizontalArrangement = Arrangement.spacedBy(if (eink) Spacing.xs else ButtonGroupDefaults.ConnectedSpaceBetween)) {
        labels.forEachIndexed { index, label ->
            if (currentDeskMotion() != DeskMotion.FULL) {
                FilterChip(selected = selected == index, onClick = { onSelect(index) },
                    modifier = Modifier.heightIn(min = if (eink) Sizes.touchTargetEink else Sizes.touchTarget), shape = Radii.chipShape,
                    label = { Text(stringResource(label) + " " + counts[index]) })
            } else {
                ToggleButton(checked = selected == index, onCheckedChange = { onSelect(index) },
                    shapes = when (index) {
                        0 -> ButtonGroupDefaults.connectedLeadingButtonShapes()
                        labels.lastIndex -> ButtonGroupDefaults.connectedTrailingButtonShapes()
                        else -> ButtonGroupDefaults.connectedMiddleButtonShapes()
                    }, modifier = Modifier.heightIn(min = 48.dp).semantics { role = Role.RadioButton }) {
                    Text(stringResource(label), style = MaterialTheme.typography.labelLarge)
                    Spacer(Modifier.width(Spacing.sm))
                    Text(counts[index].toString(), style = MaterialTheme.typography.labelLarge, fontWeight = FontWeight.Bold)
                }
            }
        }
    }
}

@Composable
internal fun DeskDialogIcon(icon: ImageVector, destructive: Boolean = false) {
    Surface(shape = RoundedCornerShape(Radii.large),
        color = if (destructive) MaterialTheme.colorScheme.errorContainer else MaterialTheme.colorScheme.primaryContainer,
        contentColor = if (destructive) MaterialTheme.colorScheme.onErrorContainer else MaterialTheme.colorScheme.onPrimaryContainer) {
        Icon(icon, null, Modifier.padding(Spacing.md).size(Sizes.icon))
    }
}

@Composable
internal fun DeskEmptyCard(title: String, onLibrary: () -> Unit) {
    Surface(shape = RoundedCornerShape(Radii.extraLargeIncreased), color = MaterialTheme.colorScheme.surfaceContainerHigh,
        border = if (isMonochromeEink()) BorderStroke(Strokes.hairlineEink, MaterialTheme.colorScheme.outline) else null) {
        Column(Modifier.fillMaxWidth().padding(Spacing.xl), verticalArrangement = Arrangement.spacedBy(Spacing.md)) {
            Surface(shape = CircleShape, color = MaterialTheme.colorScheme.primaryContainer, contentColor = MaterialTheme.colorScheme.onPrimaryContainer) {
                Icon(Icons.Outlined.AutoStories, null, Modifier.padding(Spacing.md).size(Sizes.icon))
            }
            Text(title, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.SemiBold)
            Text(stringResource(R.string.desk_empty_hint), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            TextButton(onClick = onLibrary) { Text(stringResource(R.string.desk_library)) }
        }
    }
}
