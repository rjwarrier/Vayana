pluginManagement {
    includeBuild("build-logic")
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}

dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
        // Tesseract4Android (text recognition for scanned PDFs) is published only here; nothing else may come from it.
        maven("https://jitpack.io") {
            content { includeGroup("cz.adaptech.tesseract4android") }
        }
    }
}

rootProject.name = "vayana"

include(":app")
include(":baselineprofile")

include(":core:designsystem")
include(":core:resources")
include(":core:common")
include(":core:backup")
include(":core:database")
include(":core:datastore")
include(":core:filesystem")
include(":core:sync")
include(":core:diagnostics")
include(":core:homelibrary")
include(":core:kelvi")

include(":feature:library")
include(":feature:reader")
include(":feature:notes")
include(":feature:statistics")
include(":feature:search")
include(":feature:settings")
include(":feature:help")
include(":feature:reminders")
include(":feature:gutenberg")
include(":feature:opds")
include(":feature:onboarding")

include(":reader:engine-api")
include(":reader:engine-web")

include(":format:epub")
include(":format:pdf")
include(":format:ocr")
include(":format:convert")

include(":dictionary:api")
include(":dictionary:stardict")
include(":dictionary:online")

include(":core:wear")
include(":core:wear-gms")
include(":wear")
