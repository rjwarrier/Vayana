package com.vayana.core.kelvi

import org.json.JSONArray
import org.json.JSONObject

internal data class KelviSnapshot(
    val sourceId: String,
    val exportedAt: Long,
    val since: Long?,
    val books: List<JSONObject>,
    val sessions: List<JSONObject>,
    val json: String,
) {
    fun bookSyncId(id: String): String = "kelvi-$sourceId-$id"
    val sessionSyncIdPrefix: String get() = "kelvi-$sourceId-session-"
    fun sessionSyncId(id: Long): String = "$sessionSyncIdPrefix$id"

    companion object {
        fun parse(json: String): KelviSnapshot {
            val root = JSONObject(json)
            require(root.getInt("schemaVersion") == 1) { "Unsupported Kelvi schema" }
            val source = root.getString("sourceId")
            require(source.matches(Regex("[a-zA-Z0-9-]{1,80}")))
            val exportedAt = root.getLong("exportedAt")
            require(exportedAt > 0)
            val since = root.optLong("since", 0L).takeIf { it > 0 }
            val books = root.getJSONArray("books").objects()
            val sessions = root.getJSONArray("sessions").objects()
            root.getJSONArray("events")
            root.getJSONArray("tallies")
            require(books.map { it.getString("id") }.distinct().size == books.size)
            books.forEach {
                require(it.getString("id").matches(Regex("[a-f0-9]{64}")))
                require(it.getString("title").isNotBlank())
                require(it.getLong("positionMillis") >= 0 && it.getLong("durationMillis") >= 0)
            }
            require(sessions.map { it.getLong("id") }.distinct().size == sessions.size)
            sessions.forEach {
                require(it.getLong("id") > 0 && it.getLong("startedAtMillis") > 0)
                require(it.getLong("endedAtMillis") >= it.getLong("startedAtMillis"))
                require(it.getLong("listenedMillis") >= 0 && it.getLong("audioMillis") >= 0)
                require(it.getString("bookId").matches(Regex("[a-f0-9]{64}")))
            }
            return KelviSnapshot(source, exportedAt, since, books, sessions, json)
        }
    }
}

private fun JSONArray.objects(): List<JSONObject> = (0 until length()).map(::getJSONObject)
internal fun JSONObject.nullableString(name: String): String? = if (isNull(name)) null else getString(name)
internal fun JSONObject.nullableLong(name: String): Long? = if (isNull(name)) null else getLong(name)
