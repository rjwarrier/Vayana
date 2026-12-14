package com.vayana.core.wear

import kotlinx.coroutines.flow.Flow

/**
 * Whether a paired device with [capability] (a watch, from the phone) can be reached right now. Foreground observation
 * only. The play build watches the Wearable Data Layer; the foss build has no watch link and always says no.
 */
fun interface CompanionLink {
    fun connection(capability: String): Flow<Boolean>
}
