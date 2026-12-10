package com.vayana.app.updates

import com.vayana.core.common.updates.AppRelease

import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.res.stringResource
import com.vayana.core.resources.R

@Composable
internal fun ReleaseUpdateDialog(release: AppRelease, onDismiss: () -> Unit) {
    val uriHandler = LocalUriHandler.current
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(stringResource(R.string.update_available_title)) },
        text = { Text(stringResource(R.string.update_available_message, release.version)) },
        confirmButton = {
            TextButton(onClick = { onDismiss(); uriHandler.openUri(release.url) }) {
                Text(stringResource(R.string.update_view_release))
            }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text(stringResource(R.string.update_later)) } },
    )
}
