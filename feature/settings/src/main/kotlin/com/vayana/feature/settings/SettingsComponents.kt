package com.vayana.feature.settings

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.HelpOutline
import androidx.compose.material.icons.outlined.AccountCircle
import androidx.compose.material.icons.outlined.AutoStories
import androidx.compose.material.icons.outlined.Backup
import androidx.compose.material.icons.outlined.BugReport
import androidx.compose.material.icons.outlined.DataUsage
import androidx.compose.material.icons.outlined.Flag
import androidx.compose.material.icons.outlined.FormatSize
import androidx.compose.material.icons.outlined.Info
import androidx.compose.material.icons.outlined.Language
import androidx.compose.material.icons.outlined.LocalLibrary
import androidx.compose.material.icons.outlined.Palette
import androidx.compose.material.icons.outlined.RecordVoiceOver
import androidx.compose.material.icons.outlined.Shield
import androidx.compose.material.icons.outlined.Sync
import androidx.compose.material.icons.outlined.TouchApp
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import com.vayana.core.designsystem.theme.DisplayProfile
import com.vayana.core.designsystem.theme.LocalDisplayProfile
import com.vayana.core.designsystem.theme.isMonochromeEink
import com.vayana.core.designsystem.tokens.Paddings
import com.vayana.core.designsystem.tokens.Radii
import com.vayana.core.designsystem.tokens.Sizes
import com.vayana.core.designsystem.tokens.Spacing
import com.vayana.core.designsystem.tokens.Strokes
import com.vayana.core.resources.R

@Composable
internal fun SettingsSectionTitle(title: String) {
    Text(
        text = title,
        modifier = Modifier.fillMaxWidth().padding(start = Spacing.xs, top = Spacing.xl, bottom = Spacing.md).semantics { heading() },
        style = MaterialTheme.typography.titleSmall,
        color = MaterialTheme.colorScheme.primary,
    )
}

/** Individual lazy rows form one connected group, while retaining their own scroll/search anchors. */
@Composable
internal fun SettingsConnectedSurface(
    index: Int,
    count: Int,
    highlighted: Boolean = false,
    content: @Composable () -> Unit,
) {
    val outer = Radii.largeIncreased
    val inner = Radii.extraSmall
    val shape = RoundedCornerShape(
        topStart = if (index == 0) outer else inner,
        topEnd = if (index == 0) outer else inner,
        bottomStart = if (index == count - 1) outer else inner,
        bottomEnd = if (index == count - 1) outer else inner,
    )
    Surface(
        modifier = Modifier.fillMaxWidth().padding(bottom = Spacing.xs / 2),
        shape = shape,
        color = if (highlighted) MaterialTheme.colorScheme.secondaryContainer else MaterialTheme.colorScheme.surfaceContainerLow,
        border = if (isMonochromeEink()) BorderStroke(Strokes.outline, MaterialTheme.colorScheme.outline) else null,
        content = content,
    )
}

@Composable
internal fun SettingsNavigationRow(
    title: String,
    summary: String,
    icon: ImageVector? = null,
    onClick: () -> Unit,
) {
    Row(
        modifier = Modifier.fillMaxWidth().clickable(onClick = onClick)
            .heightIn(min = if (LocalDisplayProfile.current == DisplayProfile.E_INK) Sizes.touchTargetEink else Sizes.touchTarget)
            .padding(Paddings.card),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(Spacing.lg),
    ) {
        icon?.let { Icon(it, contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.size(Sizes.icon)) }
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(Spacing.xs)) {
            Text(title, style = MaterialTheme.typography.bodyLarge)
            Text(summary, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}

internal fun SettingsPage.icon(): ImageVector = when (this) {
    SettingsPage.TEXT -> Icons.Outlined.FormatSize
    SettingsPage.PAGE -> Icons.Outlined.AutoStories
    SettingsPage.CONTROLS -> Icons.Outlined.TouchApp
    SettingsPage.TOOLS -> Icons.Outlined.RecordVoiceOver
    SettingsPage.LIBRARY -> Icons.Outlined.LocalLibrary
    SettingsPage.GOALS -> Icons.Outlined.Flag
    SettingsPage.APPEARANCE -> Icons.Outlined.Palette
    SettingsPage.LANGUAGE -> Icons.Outlined.Language
    SettingsPage.PROFILE -> Icons.Outlined.AccountCircle
    SettingsPage.SYNC -> Icons.Outlined.Sync
    SettingsPage.BACKUP -> Icons.Outlined.Backup
    SettingsPage.STORAGE -> Icons.Outlined.DataUsage
    SettingsPage.PRIVACY -> Icons.Outlined.Shield
    SettingsPage.HELP -> Icons.AutoMirrored.Outlined.HelpOutline
    SettingsPage.DIAGNOSTICS -> Icons.Outlined.BugReport
    SettingsPage.ABOUT -> Icons.Outlined.Info
}

internal data class SettingsCustomSearchEntry(
    val page: SettingsPage,
    val content: SettingsCustomContent,
    val title: Int,
    val keywords: Int,
)

internal val settingsCustomSearchEntries = listOf(
    SettingsCustomSearchEntry(SettingsPage.TEXT, SettingsCustomContent.FONTS, R.string.settings_reader_custom_fonts_title, R.string.settings_search_custom_fonts),
    SettingsCustomSearchEntry(SettingsPage.TOOLS, SettingsCustomContent.DICTIONARIES, R.string.settings_section_dictionaries, R.string.settings_search_dictionaries),
    SettingsCustomSearchEntry(SettingsPage.BACKUP, SettingsCustomContent.BACKUP, R.string.settings_group_backup, R.string.settings_search_backup),
    SettingsCustomSearchEntry(SettingsPage.LANGUAGE, SettingsCustomContent.LANGUAGE, R.string.settings_app_language_title, R.string.settings_search_language),
    SettingsCustomSearchEntry(SettingsPage.PROFILE, SettingsCustomContent.PROFILE, R.string.settings_page_profile, R.string.settings_search_profile),
    SettingsCustomSearchEntry(SettingsPage.LIBRARY, SettingsCustomContent.HOME_LIBRARY, R.string.settings_section_home_library, R.string.settings_search_home_library),
    SettingsCustomSearchEntry(SettingsPage.SYNC, SettingsCustomContent.SYNC_TEST, R.string.settings_section_connection_test, R.string.settings_section_connection_test),
    SettingsCustomSearchEntry(SettingsPage.SYNC, SettingsCustomContent.SYNC_TRANSFER, R.string.settings_section_transfer, R.string.settings_section_transfer),
    SettingsCustomSearchEntry(SettingsPage.SYNC, SettingsCustomContent.SYNC_HISTORY, R.string.settings_section_history, R.string.settings_section_history),
    SettingsCustomSearchEntry(SettingsPage.LIBRARY, SettingsCustomContent.IMPORT, R.string.settings_library_import_title, R.string.settings_library_import_subtitle),
)
