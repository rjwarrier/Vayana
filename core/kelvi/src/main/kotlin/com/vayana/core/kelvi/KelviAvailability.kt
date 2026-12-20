package com.vayana.core.kelvi

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.os.Build
import dagger.hilt.android.qualifiers.ApplicationContext
import javax.inject.Inject
import javax.inject.Singleton
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.flow.conflate
import kotlinx.coroutines.flow.distinctUntilChanged

internal const val KelviPackageName = "com.mj.kelvi"

/** Installation is independent of usage-sharing permission and whether the last sync succeeded. */
@Singleton
class KelviAvailability @Inject constructor(@param:ApplicationContext private val context: Context) {
    val installed = callbackFlow {
        val receiver = object : BroadcastReceiver() {
            override fun onReceive(context: Context, intent: Intent) {
                if (intent.data?.schemeSpecificPart == KelviPackageName) trySend(isKelviInstalled(context.packageManager))
            }
        }
        val filter = IntentFilter().apply {
            addAction(Intent.ACTION_PACKAGE_ADDED)
            addAction(Intent.ACTION_PACKAGE_REMOVED)
            addAction(Intent.ACTION_PACKAGE_REPLACED)
            addAction(Intent.ACTION_PACKAGE_CHANGED)
            addDataScheme("package")
        }
        if (Build.VERSION.SDK_INT >= 33) context.registerReceiver(receiver, filter, Context.RECEIVER_NOT_EXPORTED)
        else @Suppress("UnspecifiedRegisterReceiverFlag") context.registerReceiver(receiver, filter)
        // Check after registering, so an install/uninstall during startup cannot be missed.
        trySend(isKelviInstalled(context.packageManager))
        awaitClose { context.unregisterReceiver(receiver) }
    }.distinctUntilChanged().conflate()
}

@Suppress("DEPRECATION")
internal fun isKelviInstalled(packages: PackageManager): Boolean = try {
    packages.getApplicationInfo(KelviPackageName, 0).flags and ApplicationInfo.FLAG_INSTALLED != 0
} catch (_: PackageManager.NameNotFoundException) {
    false
}
