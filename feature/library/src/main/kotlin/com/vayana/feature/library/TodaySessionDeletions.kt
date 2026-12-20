package com.vayana.feature.library

import androidx.annotation.MainThread
import com.vayana.core.database.model.ReadingSession
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

internal data class SessionDeletionState(val pending: Set<String> = emptySet(), val failed: Set<String> = emptySet())

/** Independent rows stay usable while Room serializes their writes; repeated taps cannot double-submit a row. */
internal class TodaySessionDeletions(
    private val scope: CoroutineScope,
    private val remove: suspend (ReadingSession) -> Unit,
    private val publish: suspend () -> Unit,
    private val skipConfirmation: suspend () -> Unit,
) {
    private val mutableState = MutableStateFlow(SessionDeletionState())
    val state = mutableState.asStateFlow()

    @MainThread
    fun delete(session: ReadingSession, skipConfirmationToday: Boolean) {
        val id = session.syncId
        if (id in mutableState.value.pending) return
        mutableState.update { it.copy(pending = it.pending + id, failed = it.failed - id) }
        scope.launch {
            try {
                remove(session)
                publish()
                if (skipConfirmationToday) skipConfirmation()
            } catch (cancelled: CancellationException) { throw cancelled }
            catch (_: Exception) { mutableState.update { it.copy(failed = it.failed + id) } }
            finally { mutableState.update { it.copy(pending = it.pending - id) } }
        }
    }
}
