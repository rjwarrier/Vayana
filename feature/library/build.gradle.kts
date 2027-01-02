plugins {
    id("vayana.android.feature")
}

android {
    namespace = "com.vayana.feature.library"
    defaultConfig.testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
}

tasks.withType<Test>().configureEach {
    val schemas = rootProject.file("core/database/schemas/com.vayana.core.database.VayanaDatabase")
    inputs.dir(schemas)
    systemProperty("vayana.test.schemas", schemas.absolutePath)
}

dependencies {
    implementation(project(":core:wear"))
    implementation(project(":core:kelvi"))
    implementation(project(":core:backup"))
    implementation(project(":core:database"))
    implementation(project(":core:datastore"))
    implementation(project(":core:diagnostics"))
    implementation(project(":core:filesystem"))
    implementation(project(":core:homelibrary"))
    implementation(project(":core:sync"))
    implementation(project(":format:epub"))
    implementation(project(":format:pdf"))
    implementation(project(":format:ocr"))
    implementation(libs.androidx.work.runtime.ktx)
    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.documentfile)
    implementation(libs.coil.compose)
    implementation(libs.coil.core)
    implementation(libs.okhttp)
    testImplementation(kotlin("test"))
    testImplementation(libs.org.json)
    testImplementation(libs.room.runtime)
    testImplementation("org.robolectric:robolectric:4.13")
    testImplementation(libs.androidx.work.testing)
    testImplementation(libs.kotlinx.coroutines.test)
    androidTestImplementation(libs.compose.ui.test.junit4)
    androidTestImplementation(libs.androidx.test.ext.junit)
    androidTestImplementation("androidx.test.espresso:espresso-core:3.7.0")
    debugImplementation(libs.compose.ui.test.manifest)
}
