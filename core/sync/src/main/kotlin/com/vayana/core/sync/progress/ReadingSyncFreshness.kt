package com.vayana.core.sync.progress

import java.util.concurrent.atomic.AtomicLong
import javax.inject.Inject
import javax.inject.Singleton

/** Shared by launch checks, manual sync and Desk refreshes; checked inside the cloud-operation lock. */
@Singleton
class ReadingSyncFreshness @Inject constructor() {
    private val completedAt = AtomicLong(Long.MIN_VALUE)
    fun markRefreshed() { completedAt.set(System.nanoTime() / 1_000_000) }
    fun invalidate() { completedAt.set(Long.MIN_VALUE) }
    fun isFresh(): Boolean = isReadingSyncFresh(completedAt.get(), System.nanoTime() / 1_000_000)
}

internal fun isReadingSyncFresh(completedAt: Long, now: Long): Boolean =
    completedAt != Long.MIN_VALUE && now >= completedAt && now - completedAt < 20_000L

/** A missing counter is deliberately never cached, e.g. while upgrading an older database. */
internal class VersionedReadingSyncCache<T> {
    private var version: Long? = null
    private var value: T? = null
    suspend fun get(currentVersion: Long?, load: suspend () -> T): T {
        if (currentVersion != null && version == currentVersion) {
            @Suppress("UNCHECKED_CAST")
            return value as T
        }
        return load().also { value = it; version = currentVersion }
    }
}
