package com.vayana.feature.library

import com.vayana.core.database.model.BookFormat
import com.vayana.format.pdf.PdfInfoReader
import java.io.File
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream
import kotlin.test.Test
import kotlin.test.assertEquals
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Rule
import org.junit.rules.TemporaryFolder
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/** The cases that hold the web app (web/src/library/details.ts) to what this app reads from a book file. */
@RunWith(RobolectricTestRunner::class)
class WebBookDetailsTest {
    @get:Rule
    val folder = TemporaryFolder()

    private val cases = File("../../web/tests/golden/details.json").takeIf { it.isFile }?.let { JSONObject(it.readText()) }

    @Test
    fun `EPUB details are what the web app expects`() = each("epub") { case ->
        val file = File(folder.newFolder(), case.getString("file"))
        ZipOutputStream(file.outputStream()).use { zip ->
            fun put(path: String, text: String) {
                zip.putNextEntry(ZipEntry(path))
                zip.write(text.toByteArray())
            }
            put(
                "META-INF/container.xml",
                """<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="${case.getString("path")}"/></rootfiles></container>""",
            )
            put(case.getString("path"), case.getString("opf"))
            case.getJSONArray("files").strings().forEach { put(it, it) }
        }
        val read = readBookFileMetadata(file, BookFormat.EPUB, file.name, "Untitled")
        val expected = case.getJSONObject("expected")
        assertEquals(
            listOf("title", "author", "series", "seriesNumber", "description", "cover").map { expected.text(it) },
            listOf(read.title, read.author, read.series, read.seriesNumber, read.description, read.coverBytes?.toString(Charsets.UTF_8)),
            case.getString("name"),
        )
        assertEquals(expected.getJSONArray("tags").strings(), read.tags, case.getString("name"))
    }

    @Test
    fun `PDF details are what the web app expects`() = each("pdf") { case ->
        val read = PdfInfoReader.parse(case.getString("text"))
        assertEquals(case.text("title") to case.text("author"), read.title to read.author, case.getString("name"))
    }

    private fun each(kind: String, check: (JSONObject) -> Unit) {
        val list = cases?.getJSONArray(kind) ?: return // A checkout without the web app.
        for (index in 0 until list.length()) check(list.getJSONObject(index))
    }

    private fun JSONObject.text(name: String) = if (isNull(name)) null else getString(name)
    private fun JSONArray.strings() = List(length()) { getString(it) }
}
