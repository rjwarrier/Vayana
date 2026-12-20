package com.vayana.core.kelvi

import android.content.Intent
import android.content.pm.ApplicationInfo
import android.content.pm.PackageInfo
import android.net.Uri
import android.os.Looper
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.produceIn
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import kotlin.test.Test
import kotlin.test.assertFalse
import kotlin.test.assertTrue

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [28], manifest = Config.NONE)
@OptIn(ExperimentalCoroutinesApi::class)
class KelviAvailabilityTest {
    private val context = RuntimeEnvironment.getApplication()

    private fun installKelvi() {
        shadowOf(context.packageManager).installPackage(PackageInfo().apply {
            packageName = KelviPackageName
            applicationInfo = ApplicationInfo().apply {
                packageName = KelviPackageName
                flags = ApplicationInfo.FLAG_INSTALLED
            }
        })
    }

    @Test fun installationDoesNotRequireTheUsageProviderOrSharingPermission() {
        assertFalse(isKelviInstalled(context.packageManager))
        installKelvi()
        assertTrue(isKelviInstalled(context.packageManager))
        shadowOf(context.packageManager).removePackage(KelviPackageName)
        assertFalse(isKelviInstalled(context.packageManager))
    }

    @Test fun activeScreensReceiveInstallationAndRemovalChanges() = runBlocking {
        val channel = KelviAvailability(context).installed.produceIn(this)
        try {
            withTimeout(5000) {
                assertFalse(channel.receive())
                installKelvi()
                context.sendBroadcast(Intent(Intent.ACTION_PACKAGE_ADDED, Uri.parse("package:$KelviPackageName")))
                shadowOf(Looper.getMainLooper()).idle()
                assertTrue(channel.receive())
                shadowOf(context.packageManager).removePackage(KelviPackageName)
                context.sendBroadcast(Intent(Intent.ACTION_PACKAGE_REMOVED, Uri.parse("package:$KelviPackageName")))
                shadowOf(Looper.getMainLooper()).idle()
                assertFalse(channel.receive())
            }
        } finally { channel.cancel() }
    }
}
