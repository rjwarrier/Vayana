package com.vayana.feature.library

import android.graphics.BitmapFactory
import com.vayana.core.common.DispatcherProvider
import com.vayana.core.common.runCatchingCancellable
import java.net.HttpURLConnection
import java.net.Inet4Address
import java.net.Inet6Address
import java.net.InetAddress
import java.net.URI
import java.util.Base64
import javax.inject.Inject
import javax.inject.Singleton
import kotlinx.coroutines.withContext
import okhttp3.Request

internal data class CoverImageRequest(
    val url: String,
    val userAgent: String? = null,
    val cookie: String? = null,
    val referer: String? = null,
)

internal data class DownloadedCoverImage(val bytes: ByteArray, val extension: String)

@Singleton
class CoverImageFetcher @Inject constructor(
    private val dispatchers: DispatcherProvider,
) {
    private val httpClient by lazy(::publicHttpClient)

    internal suspend fun fetch(request: CoverImageRequest): DownloadedCoverImage? = withContext(dispatchers.io) {
        runCatchingCancellable {
            val image = if (request.url.startsWith("data:image/", ignoreCase = true)) {
                decodeDataImage(request.url)
            } else {
                downloadHttpsImage(request)
            } ?: return@runCatchingCancellable null
            image.bytes.coverImageExtensionOrNull()?.let { extension -> image.copy(extension = extension) }
        }.getOrNull()
    }

    private fun downloadHttpsImage(request: CoverImageRequest): DownloadedCoverImage? {
        var uri = request.url.toSafeHttpsUri() ?: return null
        val credentialHost = uri.host.lowercase()
        repeat(MaxRedirects + 1) { redirectCount ->
            val httpRequest = Request.Builder().url(uri.toASCIIString()).header("Accept", "image/*").apply {
                request.userAgent.safeHeaderValue(MaxUserAgentChars)?.let { header("User-Agent", it) }
                if (uri.host.equals(credentialHost, ignoreCase = true)) {
                    request.cookie.safeHeaderValue(MaxCookieChars)?.let { header("Cookie", it) }
                }
                request.referer.safeHttpsReferer()?.let { header("Referer", it) }
            }.build()
            httpClient.newCall(httpRequest).execute().use { response ->
                when (response.code) {
                    HttpURLConnection.HTTP_OK -> {
                        val mime = response.header("Content-Type")?.substringBefore(';')?.trim()?.lowercase() ?: return null
                        val declaredExtension = SupportedImageMimeTypes[mime] ?: return null
                        val declaredLength = response.body.contentLength()
                        if (declaredLength > MaxCoverBytes) return null
                        val bytes = response.body.byteStream().readAtMost(MaxCoverBytes, declaredLength) ?: return null
                        return DownloadedCoverImage(bytes, declaredExtension)
                    }
                    in 300..399 -> {
                        if (redirectCount == MaxRedirects) return null
                        val location = response.header("Location") ?: return null
                        uri = uri.resolve(location).toString().toSafeHttpsUri() ?: return null
                    }
                    else -> return null
                }
            }
        }
        return null
    }
}

internal fun decodeDataImage(value: String): DownloadedCoverImage? {
    if (value.length > MaxDataImageChars) return null
    val comma = value.indexOf(',')
    if (comma <= 0 || comma > MaxDataImageMetadataChars) return null
    val metadata = value.substring(5, comma)
    val parts = metadata.split(';')
    val extension = SupportedImageMimeTypes[parts.first().lowercase()] ?: return null
    if (parts.none { it.equals("base64", ignoreCase = true) }) return null
    val encoded = value.substring(comma + 1)
    if (encoded.length > MaxEncodedCoverChars) return null
    val bytes = runCatching { Base64.getDecoder().decode(encoded) }.getOrNull() ?: return null
    return bytes.takeIf { it.size <= MaxCoverBytes }?.let { DownloadedCoverImage(it, extension) }
}

private fun ByteArray.coverImageExtensionOrNull(): String? {
    val options = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeByteArray(this, 0, size, options)
    val validDimensions = options.outWidth > 0 && options.outHeight > 0 &&
        options.outWidth.toLong() * options.outHeight.toLong() <= MaxCoverPixels
    return if (validDimensions) SupportedImageMimeTypes[options.outMimeType?.lowercase()] else null
}

internal fun String.toSafeHttpsUri(
    resolveHost: (String) -> Array<InetAddress> = InetAddress::getAllByName,
): URI? = runCatching { URI(this) }.getOrNull()?.takeIf { uri ->
    val host = uri.host?.lowercase()?.takeIf { it.length <= MaxHostChars } ?: return@takeIf false
    uri.scheme.equals("https", ignoreCase = true) &&
        uri.userInfo == null &&
        (uri.port == -1 || uri.port == 443) &&
        runCatching { resolveHost(host).takeIf(Array<InetAddress>::isNotEmpty)?.all(InetAddress::isPublicAddress) }
            .getOrNull() == true
}

internal fun InetAddress.isPublicAddress(): Boolean {
    if (isAnyLocalAddress || isLoopbackAddress || isLinkLocalAddress || isSiteLocalAddress || isMulticastAddress) return false
    val octets = address.map(Byte::toInt).map { it and 0xff }
    return when (this) {
        is Inet4Address -> when {
            octets[0] == 0 || octets[0] >= 224 -> false
            octets[0] == 100 && octets[1] in 64..127 -> false
            octets[0] == 192 && octets[1] == 0 -> false
            octets[0] == 192 && octets[1] == 2 -> false
            octets[0] == 198 && octets[1] in 18..19 -> false
            octets[0] == 198 && octets[1] == 51 && octets[2] == 100 -> false
            octets[0] == 203 && octets[1] == 0 && octets[2] == 113 -> false
            else -> true
        }
        is Inet6Address -> {
            val uniqueLocal = octets[0] and 0xfe == 0xfc
            val documentation = octets.take(4) == listOf(0x20, 0x01, 0x0d, 0xb8)
            !uniqueLocal && !documentation
        }
        else -> false
    }
}

private fun String?.safeHeaderValue(maxChars: Int): String? =
    this?.takeIf { it.isNotBlank() && it.length <= maxChars && '\r' !in it && '\n' !in it }

private fun String?.safeHttpsReferer(): String? = safeHeaderValue(MaxRefererChars)
    ?.takeIf { runCatching { URI(it) }.getOrNull()?.scheme.equals("https", ignoreCase = true) }

private val SupportedImageMimeTypes = mapOf(
    "image/jpeg" to "jpg",
    "image/png" to "png",
    "image/webp" to "webp",
)
private const val MaxCoverBytes = 10 * 1024 * 1024
private const val MaxEncodedCoverChars = 14 * 1024 * 1024
private const val MaxDataImageChars = MaxEncodedCoverChars + 128
private const val MaxDataImageMetadataChars = 128
private const val MaxCoverPixels = 80_000_000L
private const val MaxRedirects = 3
private const val MaxHostChars = 253
private const val MaxUserAgentChars = 512
private const val MaxCookieChars = 8 * 1024
private const val MaxRefererChars = 2 * 1024
