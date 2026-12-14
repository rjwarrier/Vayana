package com.vayana.core.common.updates

import android.content.Context
import com.vayana.core.common.appBuild
import dagger.hilt.android.qualifiers.ApplicationContext
import javax.inject.Inject
import javax.inject.Qualifier
import javax.inject.Singleton
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject

data class AppRelease(val version: String, val url: String)

/**
 * Whether this build looks for newer releases on GitHub: true for the GitHub (play) build, false for the foss build,
 * which a store such as F-Droid keeps up to date. Provided by the app.
 */
@Qualifier
@Retention(AnnotationRetention.BINARY)
annotation class ReleaseChecksAvailable

@Singleton
class ReleaseUpdateChecker @Inject constructor(
    @ApplicationContext private val context: Context,
    /** When false, nothing is ever fetched: [newerRelease] is null and the settings hide the update controls. */
    @param:ReleaseChecksAvailable val available: Boolean,
) {
    private val engine by lazy {
        val preferences = context.getSharedPreferences("release_updates", Context.MODE_PRIVATE)
        val installedVersion = context.appBuild().versionName
        ReleaseCheckEngine(
            scope = CoroutineScope(SupervisorJob() + Dispatchers.IO),
            installedVersion = installedVersion,
            clock = System::currentTimeMillis,
            store = object : ReleaseCheckStore {
                override fun read() = ReleaseCheckCache(
                    checkedAt = preferences.getLong("checked_at", 0),
                    attemptedAt = preferences.getLong("attempted_at", 0),
                    installedVersion = preferences.getString("checked_version", "").orEmpty(),
                )
                override fun write(cache: ReleaseCheckCache) {
                    preferences.edit().putLong("checked_at", cache.checkedAt)
                        .putLong("attempted_at", cache.attemptedAt)
                        .putString("checked_version", cache.installedVersion).apply()
                }
            },
            fetch = { fetchLatestReleaseJson("Vayana/$installedVersion") },
        )
    }

    /** Quiet automatic checks share active requests and honor successful/failed retry limits. */
    suspend fun newerRelease(): AppRelease? = if (!available) null else withContext(Dispatchers.IO) { engine.checkAutomatic() }

    /** Each explicit check is fresh unless a network request is already in progress. */
    suspend fun checkNow(): Result<AppRelease?> =
        if (!available) Result.success(null) else withContext(Dispatchers.IO) { engine.checkManual() }
}

internal fun shouldCheckRelease(now: Long, lastChecked: Long): Boolean =
    lastChecked <= 0 || now < lastChecked || now - lastChecked >= CheckIntervalMillis

internal fun newerStableRelease(json: String, installedVersion: String): AppRelease? {
    val release = JSONObject(json)
    if (release.optBoolean("draft") || release.optBoolean("prerelease")) return null
    val tag = release.getString("tag_name")
    val comparison = requireNotNull(compareVersions(tag, installedVersion))
    if (comparison <= 0) return null
    // Construct the destination from a validated numeric tag, rather than trusting a response URL.
    return AppRelease(tag.removePrefix("v").removePrefix("V"), "https://github.com/rjwarrier/Vayana/releases/tag/$tag")
}

internal fun isNewerVersion(candidate: String, installed: String): Boolean =
    (compareVersions(candidate, installed) ?: 0) > 0

private fun compareVersions(candidate: String, installed: String): Int? {
    fun parts(version: String): List<Long>? {
        if (version.length > 80 || !NumericVersion.matches(version)) return null
        return version.removePrefix("v").removePrefix("V").split('.').map { it.toLongOrNull() ?: return null }
    }
    val next = parts(candidate) ?: return null
    val current = parts(installed) ?: return null
    for (index in 0 until maxOf(next.size, current.size)) {
        val comparison = (next.getOrElse(index) { 0L }).compareTo(current.getOrElse(index) { 0L })
        if (comparison != 0) return comparison
    }
    return 0
}

private val NumericVersion = Regex("[vV]?\\d+(?:\\.\\d+)*")
private const val CheckIntervalMillis = 24L * 60 * 60 * 1000
