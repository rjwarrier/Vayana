plugins { id("vayana.android.library") }

// The Google Play services half of the watch link (Wearable Data Layer). Only the play flavor of the phone app and
// the watch app use it; the foss flavor leaves it out, so F-Droid builds carry no proprietary code.
android { namespace = "com.vayana.core.wear.gms" }

dependencies {
    api(project(":core:wear"))
    api("com.google.android.gms:play-services-wearable:20.0.1")
    implementation(libs.kotlinx.coroutines.android)
}
