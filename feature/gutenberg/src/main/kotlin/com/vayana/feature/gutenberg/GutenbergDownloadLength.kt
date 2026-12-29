package com.vayana.feature.gutenberg

import java.io.IOException

/** Retry an expired/complete partial file once from byte zero, never in an endless 416 loop. */
internal class GutenbergRangeRequest(start: Long?) {
    var start: Long? = start
        private set

    fun restartAfter(status: Int): Boolean {
        if (status != 416 || start == null) return false
        start = null
        return true
    }
}

/** Catalogue sizes are hints only: the HTTP response describes the bytes being downloaded now. */
internal data class GutenbergDownloadLength(val start: Long, val total: Long?) {
    companion object {
        fun fromResponse(offset: Long?, status: Int, contentLength: Long, contentRange: String?): GutenbergDownloadLength {
            if (status != 206) return GutenbergDownloadLength(0, contentLength.takeIf { it >= 0 })
            val range = Regex("bytes (\\d+)-(\\d+)/(\\d+)").matchEntire(contentRange.orEmpty())
                ?: throw IOException("Invalid partial download response")
            val start = range.groupValues[1].toLongOrNull()
            val end = range.groupValues[2].toLongOrNull()
            val total = range.groupValues[3].toLongOrNull()
            if (start == null || end == null || total == null || start != (offset ?: 0L) || end < start ||
                end >= total || end != total - 1 || (contentLength >= 0 && contentLength != end - start + 1)) {
                throw IOException("Invalid partial download range")
            }
            return GutenbergDownloadLength(start, total)
        }
    }
}
