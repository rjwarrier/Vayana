package com.vayana.feature.settings

import java.io.File
import javax.xml.parsers.DocumentBuilderFactory
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class SettingsLocalizationTest {
    @Test
    fun redesignedSettingsAreTranslatedWithMatchingFormatArgumentsInEverySupportedLocale() {
        val project = generateSequence(File(System.getProperty("user.dir"))) { it.parentFile }
            .first { it.resolve("core/resources/src/main/res").isDirectory }
        val resources = project.resolve("core/resources/src/main/res")
        val defaults = readStrings(resources.resolve("values/strings.xml"))
        val source = resources.resolve("values/strings.xml").readText()
        val newKeys = Regex("""<string name="([^"]+)"""").findAll(source.substringAfter("<!-- Grouped settings navigation"))
            .map { it.groupValues[1] }.toSet()
        val placeholders = Regex("""%\d+\$[ds]""")
        assertTrue(newKeys.isNotEmpty())
        listOf("de", "es", "fr", "it", "pt", "ru", "ml", "ta").forEach { locale ->
            val folder = resources.resolve("values-$locale")
            val newStrings = readStrings(folder.resolve("settings_redesign.xml"))
            val localized = defaults + folder.listFiles { file -> file.extension == "xml" }!!.flatMap { readStrings(it).entries }.associate { it.toPair() }
            assertEquals(newKeys, newStrings.keys, "Missing or extra settings labels in $locale")
            newKeys.forEach { key ->
                val actual = resolve(key, localized)
                assertTrue(actual.isNotBlank(), "$locale: $key")
                assertEquals(
                    placeholders.findAll(resolve(key, defaults)).map { it.value }.sorted().toList(),
                    placeholders.findAll(actual).map { it.value }.sorted().toList(),
                    "Format arguments differ in $locale: $key",
                )
            }
        }
    }

    private fun resolve(key: String, strings: Map<String, String>): String {
        val value = strings.getValue(key)
        return if (value.startsWith("@string/")) resolve(value.removePrefix("@string/"), strings) else value
    }

    private fun readStrings(file: File): Map<String, String> {
        val nodes = DocumentBuilderFactory.newInstance().newDocumentBuilder().parse(file).getElementsByTagName("string")
        return (0 until nodes.length).associate { index ->
            val node = nodes.item(index)
            node.attributes.getNamedItem("name").nodeValue to node.textContent
        }
    }
}
