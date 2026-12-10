package com.vayana.feature.library

import android.content.Intent
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.core.net.toUri
import com.vayana.core.database.model.Book
import com.vayana.core.resources.R
import com.vayana.core.designsystem.tokens.Spacing
import org.json.JSONObject

internal fun Book.kelviBookId(): String? = if (source == "kelvi") runCatching {
    JSONObject(sourceMetadata.orEmpty()).getString("id").takeIf { it.matches(Regex("[a-f0-9]{64}")) }
}.getOrNull() else null

@Composable
internal fun KelviBookCard(book: Book) {
    val id = book.kelviBookId() ?: return
    val context = LocalContext.current
    val metadata = runCatching { JSONObject(book.sourceMetadata.orEmpty()) }.getOrNull()
    Surface(modifier = Modifier.fillMaxWidth(), shape = MaterialTheme.shapes.large,
        color = MaterialTheme.colorScheme.surfaceContainerLow) {
        Column(Modifier.padding(Spacing.lg), verticalArrangement = Arrangement.spacedBy(Spacing.sm)) {
            val duration = metadata?.optLong("durationMillis") ?: 0L
            val position = metadata?.optLong("positionMillis") ?: 0L
            Text(stringResource(R.string.kelvi_book_progress, position / 60_000L, duration / 60_000L),
                style = MaterialTheme.typography.bodyMedium)
            Button(onClick = {
                val intent = Intent(Intent.ACTION_VIEW, "kelvi://book/$id".toUri()).setPackage("com.mj.kelvi")
                if (runCatching { context.startActivity(intent) }.isFailure) {
                    val fallback = context.packageManager.getLaunchIntentForPackage("com.mj.kelvi")
                        ?: Intent(Intent.ACTION_VIEW, "https://github.com/rjwarrier/Kelvi/releases".toUri())
                    runCatching { context.startActivity(fallback) }
                }
            }) { Text(stringResource(R.string.kelvi_open)) }
        }
    }
}
