plugins {
    id("vayana.android.library")
    id("vayana.android.hilt")
}

android { namespace = "com.vayana.core.kelvi" }

dependencies {
    implementation(project(":core:common"))
    implementation(project(":core:database"))
    implementation(project(":core:filesystem"))
    implementation(libs.room.runtime)
    implementation(libs.room.ktx)
    implementation(libs.androidx.work.runtime.ktx)
    implementation(libs.kotlinx.coroutines.android)
    testImplementation(kotlin("test"))
    testImplementation(libs.org.json)
    testImplementation("org.robolectric:robolectric:4.13")
}
