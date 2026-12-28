package com.vayana.feature.settings

import androidx.annotation.StringRes
import com.vayana.core.datastore.settings.ImportedFont
import com.vayana.core.resources.R
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

private const val GoogleFonts = "https://raw.githubusercontent.com/google/fonts/4e5f06dbb274a27ebe71ed54ea706b3ee40eabd9/ofl"
private const val SmcFonts = "https://gitlab.com/smc/fonts"
/** For each address of a host in turn, dead IPv6 ones included, so a long wait would add up to minutes. */
private const val ConnectTimeoutMillis = 4_000
private const val ReadTimeoutMillis = 30_000

/**
 * Malayalam typefaces for books, all under the SIL Open Font License 1.1. One is downloaded only when asked for, and
 * from then on is an imported font like any other: the reader, the font chips and backups need to know nothing about it.
 *
 * Each [url] names one fixed revision, so the bytes behind it never change; [gitBlobId] is the file's Git object id there.
 */
internal enum class MalayalamFont(
    val displayName: String,
    @param:StringRes val about: Int,
    val url: String,
    val sizeBytes: Int,
    val gitBlobId: String,
) {
    RACHANA(
        "Rachana", R.string.settings_malayalam_font_rachana,
        "$SmcFonts/rachana/-/raw/1eb2feae74a9245afc16e43799be8c8e9a98e609/ttf/Rachana-Regular.ttf",
        296_904, "f15a1eeaf2cf5b923c9315cc827574ff1e1f7f20",
    ),
    MEERA(
        "Meera", R.string.settings_malayalam_font_meera,
        "$SmcFonts/meera/-/raw/aebe37081332d93e02a83a8649120401967fc379/ttf/Meera.ttf",
        301_880, "4e8c06cf6a1380a337a50a657beeaeb23ffbc2a3",
    ),
    MANJARI(
        "Manjari", R.string.settings_malayalam_font_manjari,
        "$GoogleFonts/manjari/Manjari-Regular.ttf",
        151_056, "f91af96ce1928cee89c07f28017a7978bdd7cb20",
    ),
    NOTO_SERIF(
        "Noto Serif Malayalam", R.string.settings_malayalam_font_noto_serif,
        "$GoogleFonts/notoserifmalayalam/NotoSerifMalayalam%5Bwght%5D.ttf",
        242_048, "c189b5c6250fd15444b775bca2e6bb37dc93461c",
    ),
    GAYATHRI(
        "Gayathri", R.string.settings_malayalam_font_gayathri,
        "$GoogleFonts/gayathri/Gayathri-Regular.ttf",
        162_884, "6db5416b794aca8b8835ea06dc0fc2bc3fe2b192",
    );

    /** The imported font's id; stored in settings and backups, so never rename one. */
    val id: String = "malayalam-" + name.lowercase().replace('_', '-')

    fun download(fontsDir: File): ImportedFont {
        val connection = URL(url).openConnection() as HttpURLConnection
        try {
            connection.connectTimeout = ConnectTimeoutMillis
            connection.readTimeout = ReadTimeoutMillis
            connection.instanceFollowRedirects = false
            connection.setRequestProperty("User-Agent", "Vayana")
            if (connection.responseCode != HttpURLConnection.HTTP_OK) throw IOException("HTTP ${connection.responseCode}")
            val bytes = connection.inputStream.use { readVerified(it, sizeBytes, gitBlobId) }
            return store(bytes, fontsDir)
        } finally {
            connection.disconnect()
        }
    }

    fun store(bytes: ByteArray, fontsDir: File): ImportedFont {
        val font = ImportedFont(id = id, displayName = displayName, fileName = "$id.ttf")
        val destination = File(fontsDir, font.fileName)
        try {
            destination.writeBytes(bytes)
        } catch (error: IOException) {
            destination.delete()
            throw error
        }
        return font
    }

    companion object {
        /** Exactly [size] bytes whose Git object id is [blobId], or an [IOException]. */
        fun readVerified(input: InputStream, size: Int, blobId: String): ByteArray {
            val bytes = ByteArray(size)
            var read = 0
            while (read < size) {
                val count = input.read(bytes, read, size - read)
                if (count < 0) throw IOException("Font download ended early")
                read += count
            }
            val digest = MessageDigest.getInstance("SHA-1")
            digest.update("blob $size\u0000".toByteArray())
            val actual = digest.digest(bytes).joinToString("") { "%02x".format(it) }
            if (input.read() != -1 || actual != blobId) throw IOException("Font download does not match")
            return bytes
        }
    }
}
