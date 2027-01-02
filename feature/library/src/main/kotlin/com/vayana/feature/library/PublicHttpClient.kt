package com.vayana.feature.library

import java.net.InetAddress
import java.net.UnknownHostException
import java.util.concurrent.TimeUnit
import okhttp3.Dns
import okhttp3.OkHttpClient

/**
 * OkHttp rather than HttpURLConnection for its fast fallback: on a network that hands out IPv6 addresses but doesn't
 * route them, HttpURLConnection waits out the connect timeout on each of a cover host's IPv6 addresses in turn
 * (minutes in all) before trying IPv4, while this races the two a fraction of a second apart.
 * Redirects are followed by the caller, which checks every hop's host.
 */
internal fun publicHttpClient(dns: Dns = PublicAddressDns): OkHttpClient = OkHttpClient.Builder()
    .fastFallback(true)
    .dns(dns)
    .followRedirects(false)
    .followSslRedirects(false)
    .connectTimeout(TimeoutMillis, TimeUnit.MILLISECONDS)
    .readTimeout(TimeoutMillis, TimeUnit.MILLISECONDS)
    .build()

/** Applies the public-address rule to the very addresses connected to, not just to an earlier lookup. */
private object PublicAddressDns : Dns {
    override fun lookup(hostname: String): List<InetAddress> =
        Dns.SYSTEM.lookup(hostname).filter(InetAddress::isPublicAddress)
            .ifEmpty { throw UnknownHostException("No public address for $hostname") }
}

private const val TimeoutMillis = 15_000L
