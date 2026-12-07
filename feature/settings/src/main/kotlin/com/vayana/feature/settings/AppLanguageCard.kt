package com.vayana.feature.settings

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import com.vayana.core.common.AppLanguage
import com.vayana.core.designsystem.tokens.Sizes
import com.vayana.core.designsystem.tokens.Spacing
import com.vayana.core.resources.R

/** Native language names remain recognizable even when the current translation is unfamiliar. */
@Composable
internal fun AppLanguageCard(modifier: Modifier = Modifier) {
    val context = LocalContext.current
    val selected = AppLanguage.current(context)
    var expanded by rememberSaveable { mutableStateOf(false) }
    val systemLabel = stringResource(R.string.settings_app_language_system)
    val options = listOf<Pair<String?, String>>(null to systemLabel) + AppLanguage.SupportedDisplayNames
    val selectedLabel = options.firstOrNull { it.first == selected }?.second ?: systemLabel
    Column(modifier) {
        SettingsConnectedSurface(0, 1) {
            SettingsNavigationRow(stringResource(R.string.settings_app_language_title), selectedLabel) { expanded = true }
        }
    }
    if (expanded) {
        AlertDialog(
            onDismissRequest = { expanded = false },
            title = { Text(stringResource(R.string.settings_app_language_title)) },
            text = {
                Column(Modifier.verticalScroll(rememberScrollState()).selectableGroup()) {
                    options.forEach { (tag, label) ->
                        Row(
                            Modifier.fillMaxWidth().selectable(selected = tag == selected, role = Role.RadioButton, onClick = {
                                expanded = false
                                if (tag != selected) AppLanguage.set(context, tag)
                            }).heightIn(min = Sizes.touchTarget).padding(vertical = Spacing.sm),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(Spacing.md),
                        ) {
                            RadioButton(selected = tag == selected, onClick = null)
                            Text(label, style = MaterialTheme.typography.bodyLarge)
                        }
                    }
                }
            },
            confirmButton = { TextButton(onClick = { expanded = false }) { Text(stringResource(R.string.settings_reset_all_cancel)) } },
        )
    }
}
