package com.vayana.core.common

import android.util.AtomicFile
import java.io.File
import org.json.JSONArray
import org.json.JSONObject

/** Persistent file-swap state, recovered before Room or DataStore opens. Backups are same-directory renames. */
class RestoreJournal(private val file: File) {
    fun begin(paths: List<File>, snapshots: List<File> = emptyList()) {
        check(!file.exists() && !File(file.path + ".bak").exists()) { "Unrecovered restore transaction" }
        val entries = JSONArray()
        (paths + snapshots).distinct().forEach { path ->
            check(!backup(path).exists()) { "Recovery copy already exists: $path" }
            entries.put(JSONObject().put("path", path.absolutePath).put("existed", path.exists()))
        }
        write(JSONObject().put("committed", false).put("entries", entries))
        snapshots.filter { it.exists() }.forEach { path ->
            val temp = File(backup(path).path + ".tmp")
            path.copyTo(temp, overwrite = true)
            check(temp.renameTo(backup(path)))
        }
    }
    fun commit() { val state = read(); state.put("committed", true); write(state) }
    fun recover() {
        if (!file.exists() && !File(file.path + ".bak").exists()) return
        val state = read()
        val entries = state.getJSONArray("entries")
        for (i in 0 until entries.length()) {
            val entry = entries.getJSONObject(i)
            val path = File(entry.getString("path"))
            val saved = backup(path)
            if (state.getBoolean("committed")) {
                check(!saved.exists() || saved.deleteRecursively())
            } else if (saved.exists()) {
                check(!path.exists() || path.deleteRecursively())
                check(saved.renameTo(path)) { "Could not recover $path" }
            } else if (!entry.getBoolean("existed")) {
                check(!path.exists() || path.deleteRecursively())
            }
        }
        check(file.delete())
    }
    private fun read() = JSONObject(AtomicFile(file).openRead().bufferedReader().use { it.readText() })
    private fun write(state: JSONObject) {
        file.parentFile!!.mkdirs()
        val atomic = AtomicFile(file)
        val stream = atomic.startWrite()
        try { stream.write(state.toString().toByteArray()); atomic.finishWrite(stream) }
        catch (failure: Throwable) { atomic.failWrite(stream); throw failure }
    }
    private fun backup(path: File) = File(path.parentFile, path.name + ".restore-bak")
}
