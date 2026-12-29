package com.vayana.reader.web

/** Older engines cannot parse the reader modules; explain the update instead of leaving a blank book. */
internal fun supportsReaderWebView(versionName: String?): Boolean =
    versionName?.substringBefore('.')?.toIntOrNull()?.let { it >= 113 } ?: true
