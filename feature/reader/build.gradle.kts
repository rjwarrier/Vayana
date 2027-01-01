plugins {
    id("vayana.android.feature")
}

android {
    namespace = "com.vayana.feature.reader"
    defaultConfig.testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
}

dependencies {
    implementation(project(":core:common"))
    implementation(project(":reader:engine-api"))
    implementation(project(":reader:engine-web"))
    implementation(project(":format:ocr"))
    implementation(project(":core:database"))
    implementation(libs.room.ktx)
    implementation(project(":core:datastore"))
    implementation(project(":core:filesystem"))
    implementation(project(":core:sync"))
    implementation(project(":dictionary:api"))
    implementation(project(":dictionary:stardict"))
    implementation(project(":dictionary:online"))
    testImplementation(kotlin("test"))
    testImplementation("org.robolectric:robolectric:4.13")
    testImplementation(project(":core:diagnostics"))
    testImplementation(libs.kotlinx.coroutines.test)
    androidTestImplementation(libs.compose.ui.test.junit4)
    androidTestImplementation(libs.androidx.test.ext.junit)
    androidTestImplementation("androidx.test.espresso:espresso-core:3.7.0")
    debugImplementation(libs.compose.ui.test.manifest)
}
