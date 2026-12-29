plugins { id("vayana.android.library") }

android { namespace = "com.vayana.core.wear" }

dependencies {
    api(project(":core:common"))
    api(libs.androidx.work.runtime.ktx)
    implementation(libs.kotlinx.coroutines.android)
    testImplementation(kotlin("test"))
    testImplementation(libs.org.json)
}
