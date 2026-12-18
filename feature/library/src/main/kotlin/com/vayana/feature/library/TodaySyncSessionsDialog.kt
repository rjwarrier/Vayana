package com.vayana.feature.library

import android.text.format.DateFormat
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.DeleteOutline
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.DialogProperties
import com.vayana.core.database.model.ReadingSession
import com.vayana.core.database.model.isKelviSession
import com.vayana.core.resources.R
import java.text.NumberFormat
import java.time.LocalDate
import java.time.ZoneId
import java.util.Date
import java.util.TimeZone

internal data class TodaySessionsState(
    val rows: List<ReadingSession> = emptyList(),
    val loading: Boolean = false,
    val failed: Boolean = false,
    val zone: ZoneId = ZoneId.systemDefault(),
)

/** Session start dates, rather than arrival/sync dates, determine today's history. */
internal fun todaySessionRows(rows: List<ReadingSession>, date: LocalDate, zone: ZoneId): List<ReadingSession> {
    val start = date.atStartOfDay(zone).toInstant().toEpochMilli()
    val end = date.plusDays(1).atStartOfDay(zone).toInstant().toEpochMilli()
    return rows.filter { it.startedAt >= start && it.startedAt < end && it.durationSeconds > 0 }
        .sortedWith(compareBy<ReadingSession> { it.startedAt }.thenBy { it.syncId })
}

internal fun shouldConfirmSessionDeletion(savedDay: String, today: LocalDate): Boolean = savedDay != today.toString()

@Composable
internal fun TodaySyncSessionsDialog(state: TodaySessionsState, confirmationDay: String, deletions: SessionDeletionState,
    kelviInstalled: Boolean,
    includeKelvi: Boolean, savingKelviTime: Boolean, kelviTimeSaveFailed: Boolean, onIncludeKelviChange: (Boolean) -> Unit,
    onDelete: (ReadingSession, Boolean) -> Unit, onDismiss: () -> Unit) {
    var pendingId by rememberSaveable { mutableStateOf<String?>(null) }
    var skipConfirmationToday by rememberSaveable { mutableStateOf(false) }
    val pending = pendingId?.let { id -> state.rows.find { it.syncId == id } }
    val context = LocalContext.current
    val configuration = LocalConfiguration.current
    val timeFormat = remember(configuration, state.zone) {
        DateFormat.getTimeFormat(context).apply { timeZone = TimeZone.getTimeZone(state.zone) }
    }
    val minutesFormat = remember(configuration) { NumberFormat.getNumberInstance().apply { maximumFractionDigits = 2 } }
    val numberFormat = remember(configuration) { NumberFormat.getIntegerInstance() }
    val scroll = rememberLazyListState()
    val track = MaterialTheme.colorScheme.outlineVariant
    val thumb = MaterialTheme.colorScheme.primary
    AlertDialog(
        // Deletions belong to the ViewModel and finish even after closing this dialog.
        onDismissRequest = onDismiss,
        properties = DialogProperties(usePlatformDefaultWidth = false),
        modifier = Modifier.widthIn(max = 680.dp).fillMaxWidth(.94f),
        title = { Text(stringResource(R.string.desk_today_sync_sessions)) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Text(stringResource(R.string.desk_today_sessions_hint), style = MaterialTheme.typography.bodySmall)
                if (kelviInstalled) {
                    Row(Modifier.fillMaxWidth().toggleable(value = includeKelvi, enabled = !savingKelviTime,
                        role = Role.Switch, onValueChange = onIncludeKelviChange), verticalAlignment = Alignment.CenterVertically) {
                        Text(stringResource(R.string.desk_sessions_include_kelvi), Modifier.weight(1f))
                        Switch(checked = includeKelvi, enabled = !savingKelviTime, onCheckedChange = null)
                    }
                    Text(stringResource(R.string.desk_sessions_include_kelvi_hint), style = MaterialTheme.typography.bodySmall)
                    if (kelviTimeSaveFailed) Text(stringResource(R.string.desk_sessions_kelvi_save_failed), color = MaterialTheme.colorScheme.error)
                }
                if (deletions.failed.isNotEmpty()) Text(stringResource(R.string.desk_sessions_delete_failed), color = MaterialTheme.colorScheme.error)
                when {
                    state.loading -> Text(stringResource(R.string.desk_today_sessions_loading))
                    state.failed -> Text(stringResource(R.string.desk_today_sessions_failed), color = MaterialTheme.colorScheme.error)
                    state.rows.isEmpty() -> Text(stringResource(R.string.desk_today_sessions_empty))
                    else -> {
                        SessionTableRow(stringResource(R.string.desk_sessions_number),
                            stringResource(R.string.desk_sessions_start), stringResource(R.string.desk_sessions_minutes),
                            stringResource(R.string.desk_sessions_device), header = true)
                        HorizontalDivider()
                        Box(Modifier.heightIn(max = 400.dp).fillMaxWidth().drawWithContent {
                            drawContent()
                            val info = scroll.layoutInfo
                            val visible = info.visibleItemsInfo
                            if (visible.isNotEmpty() && (scroll.canScrollBackward || scroll.canScrollForward)) {
                                val width = 4.dp.toPx()
                                val x = if (layoutDirection == LayoutDirection.Rtl) 0f else size.width - width
                                val visibleCount = visible.sumOf { item ->
                                    ((minOf(item.offset + item.size, info.viewportEndOffset) -
                                        maxOf(item.offset, info.viewportStartOffset)).coerceAtLeast(0).toDouble() / item.size.coerceAtLeast(1))
                                }.toFloat()
                                val height = (size.height * visibleCount / info.totalItemsCount)
                                    .coerceAtLeast(24.dp.toPx()).coerceAtMost(size.height)
                                val first = visible.first()
                                val position = first.index + (info.viewportStartOffset - first.offset).toFloat() / first.size.coerceAtLeast(1)
                                val fraction = when {
                                    !scroll.canScrollBackward -> 0f
                                    !scroll.canScrollForward -> 1f
                                    else -> (position / (info.totalItemsCount - visibleCount).coerceAtLeast(1f)).coerceIn(0f, 1f)
                                }
                                val y = (size.height - height) * fraction
                                drawRoundRect(track, Offset(x, 0f), Size(width, size.height), CornerRadius(width))
                                drawRoundRect(thumb, Offset(x, y), Size(width, height), CornerRadius(width))
                            }
                        }) {
                            LazyColumn(state = scroll, contentPadding = PaddingValues(end = 12.dp)) {
                                itemsIndexed(state.rows, key = { _, session -> session.syncId }) { index, session ->
                                    SessionTableRow(numberFormat.format(index + 1), timeFormat.format(Date(session.startedAt)),
                                        minutesFormat.format(session.durationSeconds / 60.0),
                                        sessionDeviceLabel(session),
                                        deleting = session.syncId in deletions.pending, onDelete = {
                                            if (shouldConfirmSessionDeletion(confirmationDay, LocalDate.now())) {
                                                skipConfirmationToday = false
                                                pendingId = session.syncId
                                            } else onDelete(session, false)
                                        })
                                    if (index < state.rows.lastIndex) HorizontalDivider()
                                }
                            }
                        }
                    }
                }
            }
        },
        confirmButton = { TextButton(onClick = onDismiss) { Text(stringResource(R.string.desk_sessions_close)) } },
    )
    if (pending != null) AlertDialog(
        onDismissRequest = { pendingId = null },
        title = { Text(stringResource(R.string.desk_sessions_delete_title)) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Text(stringResource(R.string.desk_sessions_delete_message,
                    timeFormat.format(Date(pending.startedAt)), minutesFormat.format(pending.durationSeconds / 60.0),
                    sessionDeviceLabel(pending)))
                Row(Modifier.fillMaxWidth().toggleable(value = skipConfirmationToday, role = Role.Switch,
                    onValueChange = { skipConfirmationToday = it }), verticalAlignment = Alignment.CenterVertically) {
                    Text(stringResource(R.string.desk_sessions_skip_confirmation_today), Modifier.weight(1f))
                    Switch(checked = skipConfirmationToday, onCheckedChange = null)
                }
            }
        },
        confirmButton = {
            TextButton(onClick = { pendingId = null; onDelete(pending, skipConfirmationToday) }) {
                Text(stringResource(R.string.desk_sessions_delete), color = MaterialTheme.colorScheme.error)
            }
        },
        dismissButton = { TextButton(onClick = { pendingId = null }) { Text(stringResource(R.string.desk_sessions_cancel)) } },
    )
}

@Composable
private fun sessionDeviceLabel(session: ReadingSession): String {
    val device = session.deviceName?.takeIf { it.isNotBlank() } ?: stringResource(R.string.desk_sessions_unknown_device)
    return if (session.isKelviSession) stringResource(R.string.desk_sessions_kelvi_device, device) else device
}

@Composable
private fun SessionTableRow(number: String, start: String, minutes: String, device: String, header: Boolean = false,
    deleting: Boolean = false, onDelete: (() -> Unit)? = null) {
    val style = if (header) MaterialTheme.typography.labelMedium.copy(fontWeight = FontWeight.Bold)
        else MaterialTheme.typography.bodyMedium
    Row(Modifier.fillMaxWidth().padding(vertical = 10.dp, horizontal = 0.dp).padding(end = if (header) 12.dp else 0.dp),
        horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(number, Modifier.weight(.55f), style = style)
        Text(start, Modifier.weight(1.25f), style = style)
        Text(minutes, Modifier.weight(1f), style = style)
        Text(device, Modifier.weight(1.5f), style = style)
        if (onDelete == null) Spacer(Modifier.width(48.dp))
        else IconButton(onClick = onDelete, enabled = !deleting, modifier = Modifier.size(48.dp)) {
            if (deleting) CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp)
            else Icon(Icons.Outlined.DeleteOutline, stringResource(R.string.desk_sessions_delete_row, number),
                tint = MaterialTheme.colorScheme.error)
        }
    }
}
