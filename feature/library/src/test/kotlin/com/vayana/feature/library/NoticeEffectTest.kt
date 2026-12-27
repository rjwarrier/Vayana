package com.vayana.feature.library

import androidx.compose.material3.SnackbarHostState
import androidx.compose.runtime.AbstractApplier
import androidx.compose.runtime.BroadcastFrameClock
import androidx.compose.runtime.Composition
import androidx.compose.runtime.Recomposer
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshots.Snapshot
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [28], manifest = Config.NONE)
@OptIn(ExperimentalCoroutinesApi::class)
class NoticeEffectTest {
    private var notice by mutableStateOf<String?>(null)
    private val host = SnackbarHostState()
    private val shown = mutableListOf<String>()
    private val opened = mutableListOf<String>()

    @Test
    fun aMessageStaysUntilItIsDismissedAndIsShownOnce() = effectTest { settle ->
        notice = "one"
        settle()
        assertEquals("one!", host.currentSnackbarData?.visuals?.message)
        assertEquals(emptyList(), shown)

        host.currentSnackbarData?.dismiss()
        settle()
        assertNull(host.currentSnackbarData)
        assertEquals(listOf("one"), shown)
        assertEquals(emptyList(), opened)
    }

    @Test
    fun aNewNoticeReplacesTheOneOnScreenAndItsActionIsAboutTheNewOne() = effectTest { settle ->
        notice = "one"
        settle()
        notice = "two"
        settle()
        assertEquals("two!", host.currentSnackbarData?.visuals?.message)

        host.currentSnackbarData?.performAction()
        settle()
        assertEquals(listOf("two"), opened)
        assertNull(host.currentSnackbarData)
    }

    private fun effectTest(body: TestScope.(settle: () -> Unit) -> Unit) = runTest {
        val clock = BroadcastFrameClock()
        val recomposer = Recomposer(backgroundScope.coroutineContext + clock)
        backgroundScope.launch(clock, CoroutineStart.UNDISPATCHED) { recomposer.runRecomposeAndApplyChanges() }
        val composition = Composition(NoNodes, recomposer)
        composition.setContent {
            NoticeEffect(notice, notice?.let { "$it!" }, host, actionLabel = "Open", onAction = { opened += it }) { done ->
                shown += done
                if (notice == done) notice = null
            }
        }
        body {
            // Enough frames for a restarted effect to have shown up.
            repeat(5) { frame ->
                Snapshot.sendApplyNotifications()
                runCurrent()
                clock.sendFrame(frame.toLong())
                runCurrent()
            }
        }
        composition.dispose()
        recomposer.close()
    }

    private object NoNodes : AbstractApplier<Unit>(Unit) {
        override fun insertBottomUp(index: Int, instance: Unit) = Unit
        override fun insertTopDown(index: Int, instance: Unit) = Unit
        override fun move(from: Int, to: Int, count: Int) = Unit
        override fun remove(index: Int, count: Int) = Unit
        override fun onClear() = Unit
    }
}
