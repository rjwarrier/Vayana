package com.vayana.feature.library

import java.io.IOException
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.SocketAddress
import java.net.SocketTimeoutException
import javax.net.SocketFactory
import kotlin.concurrent.thread
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import okhttp3.Dns
import okhttp3.Request

class PublicHttpClientTest {
    /** A network that hands out IPv6 addresses it can't route: every IPv6 connect hangs until its timeout. */
    @Test
    fun `dead IPv6 addresses do not hold up a working IPv4 one`() {
        val loopback = InetAddress.getByName("127.0.0.1")
        ServerSocket(0, 50, loopback).use { server ->
            thread(isDaemon = true) {
                try {
                    while (true) server.accept().use { socket ->
                        val reader = socket.getInputStream().bufferedReader()
                        while (!reader.readLine().isNullOrEmpty()) Unit
                        socket.getOutputStream().write("HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\nok".toByteArray())
                    }
                } catch (_: IOException) {
                    // The test is over and closed the server.
                }
            }
            val deadIpv6 = (1..8).map { InetAddress.getByName("2001:db8::$it") }
            val client = publicHttpClient(dns = object : Dns {
                override fun lookup(hostname: String) = deadIpv6 + loopback
            }).newBuilder().socketFactory(Ipv6BlackHoleSocketFactory).build()

            val startedAt = System.nanoTime()
            val body = client.newCall(Request.Builder().url("http://covers.test:${server.localPort}/").build())
                .execute().use { it.body.string() }
            val elapsedMillis = (System.nanoTime() - startedAt) / 1_000_000

            assertEquals("ok", body)
            assertTrue(elapsedMillis < 5_000, "took $elapsedMillis ms")
        }
    }
}

private object Ipv6BlackHoleSocketFactory : SocketFactory() {
    override fun createSocket(): Socket = object : Socket() {
        private val closed = java.util.concurrent.CountDownLatch(1)

        override fun connect(endpoint: SocketAddress, timeout: Int) {
            if ((endpoint as InetSocketAddress).address is java.net.Inet6Address) {
                closed.await(timeout.toLong(), java.util.concurrent.TimeUnit.MILLISECONDS)
                throw SocketTimeoutException("black hole")
            }
            super.connect(endpoint, timeout)
        }

        override fun close() {
            closed.countDown()
            super.close()
        }
    }

    override fun createSocket(host: String, port: Int): Socket = throw UnsupportedOperationException()
    override fun createSocket(host: String, port: Int, localHost: InetAddress, localPort: Int): Socket = throw UnsupportedOperationException()
    override fun createSocket(host: InetAddress, port: Int): Socket = throw UnsupportedOperationException()
    override fun createSocket(address: InetAddress, port: Int, localAddress: InetAddress, localPort: Int): Socket =
        throw UnsupportedOperationException()
}
