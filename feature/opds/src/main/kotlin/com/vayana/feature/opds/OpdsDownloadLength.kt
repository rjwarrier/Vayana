package com.vayana.feature.opds

import java.io.IOException

/** Feed sizes may be stale. Only the HTTP response length can establish a complete transfer. */
internal class OpdsDownloadLength(responseLength: Long, catalogueLength: Long?) {
    val expected = responseLength.takeIf { it >= 0 }
    val progressTotal = expected ?: catalogueLength?.takeIf { it > 0 }

    fun verify(actual: Long) {
        if (actual == 0L) throw IOException("Empty download")
        if (expected != null && actual != expected) throw IOException("Incomplete book download")
    }
}
