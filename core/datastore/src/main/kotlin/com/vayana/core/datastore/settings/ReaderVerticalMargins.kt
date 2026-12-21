package com.vayana.core.datastore.settings

/** The page margins above and below the text, in dp, and whether they move together. */
data class ReaderVerticalMargins(val topDp: Int, val bottomDp: Int, val linked: Boolean) {
    /** The margins after one of them is set: linked, the other follows. */
    fun withTop(dp: Int): ReaderVerticalMargins {
        val top = SettingsRegistry.ReaderTopMargin.clamp(dp)
        return copy(topDp = top, bottomDp = if (linked) SettingsRegistry.ReaderBottomMargin.clamp(top) else bottomDp)
    }

    fun withBottom(dp: Int): ReaderVerticalMargins {
        val bottom = SettingsRegistry.ReaderBottomMargin.clamp(dp)
        return copy(bottomDp = bottom, topDp = if (linked) SettingsRegistry.ReaderTopMargin.clamp(bottom) else topDp)
    }

    /** Linking makes the bottom margin match the top; unlinking keeps both as they are. */
    fun withLinked(link: Boolean): ReaderVerticalMargins =
        if (link) copy(linked = true, bottomDp = SettingsRegistry.ReaderBottomMargin.clamp(topDp)) else copy(linked = false)

    /**
     * The margins after a Settings-screen control writes [value] to [setting]; null for any other setting,
     * which saves as usual.
     */
    fun after(setting: Setting<out Any>, value: Any): ReaderVerticalMargins? = when {
        setting == SettingsRegistry.ReaderTopMargin && value is Int -> withTop(value)
        setting == SettingsRegistry.ReaderBottomMargin && value is Int -> withBottom(value)
        setting == SettingsRegistry.ReaderLinkVerticalMargins && value is Boolean -> withLinked(value)
        else -> null
    }

    companion object {
        /** The settings that go through [after] rather than being written alone. */
        val Settings: Set<Setting<out Any>> = setOf(
            SettingsRegistry.ReaderTopMargin,
            SettingsRegistry.ReaderBottomMargin,
            SettingsRegistry.ReaderLinkVerticalMargins,
        )
    }
}

val SettingsSnapshot.readerVerticalMargins: ReaderVerticalMargins
    get() = ReaderVerticalMargins(readerTopMarginDp, readerBottomMarginDp, readerLinkVerticalMargins)

private fun IntSetting.clamp(value: Int): Int = value.coerceIn(range)
