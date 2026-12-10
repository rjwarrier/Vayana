plugins {
    id("vayana.android.feature")
}

android {
    namespace = "com.vayana.feature.settings"
    defaultConfig.testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
}

tasks.withType<Test>().configureEach {
    val schemas = rootProject.file("core/database/schemas/com.vayana.core.database.VayanaDatabase")
    inputs.dir(schemas)
    systemProperty("vayana.test.schemas", schemas.absolutePath)
}

dependencies {
    implementation(project(":core:common"))
    implementation(project(":core:kelvi"))
    implementation(project(":core:database"))
    implementation(project(":core:datastore"))
    implementation(project(":core:diagnostics"))
    implementation(project(":core:filesystem"))
    implementation(project(":core:homelibrary"))
    implementation(project(":core:sync"))
    implementation(project(":format:ocr"))
    implementation(project(":dictionary:api"))
    implementation(libs.room.runtime)
    implementation(libs.androidx.work.runtime.ktx)
    implementation(libs.androidx.documentfile)
    testImplementation(kotlin("test"))
    testImplementation("org.robolectric:robolectric:4.13")
    androidTestImplementation(libs.compose.ui.test.junit4)
    androidTestImplementation(libs.androidx.test.ext.junit)
    androidTestImplementation("androidx.test.espresso:espresso-core:3.7.0")
}
