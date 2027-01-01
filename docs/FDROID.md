# F-Droid

Vayana builds in two flavors. F-Droid builds **foss**; the GitHub release is **play**.

| | play (GitHub release) | foss (F-Droid) |
|---|---|---|
| Wear OS watch sync | Google Play services Wearable Data Layer | Not included |
| Goodreads quote languages | ML Kit language identification | `ScriptLanguageIdentifier` (script, then common words) |
| Update check | GitHub releases, from About | Off; F-Droid updates the app |
| Release signing | Required (`verifyReleaseSigning`) | Unsigned; F-Droid signs it |

The seams are `PhotoTextRecognizer` (feature:notes), `QuoteLanguageIdentifier` (feature:library), `CompanionLink`
(core:wear) and `@ReleaseChecksAvailable` (core:common). Each flavor binds them in `app/src/play` or `app/src/foss`.
The Play services half of the watch link lives in `core:wear-gms`, which only the play flavor and the watch app use.

## Building

```
./gradlew :app:assemblePlayRelease      # GitHub release, ABI split APKs plus a universal APK
./gradlew :app:assembleFossRelease -Pvayana.abiSplits=false   # what F-Droid runs: one universal APK
```

Check that foss stays free of proprietary code after dependency changes:

```
./gradlew :app:dependencies --configuration fossReleaseRuntimeClasspath | grep -E "gms|mlkit|firebase"
```

This should print nothing.

## Store listing

F-Droid reads the title, descriptions, icon, screenshots and changelogs from `fastlane/metadata/android/en-US/`.
Add `changelogs/<versionCode>.txt` for each release (500 characters at most).

## Submitting

1. Tag a release that contains the foss flavor, and make sure `fdroid/com.vayana.app.yml` names its version and
   version code. Set the build's `commit` to the full source commit hash, never a tag or branch name
   (`git rev-parse 'v0.97.4^{commit}'`, for example). Any source fixes required by the recipe must be present in
   that pinned commit.
2. Fork https://gitlab.com/fdroid/fdroiddata, copy `fdroid/com.vayana.app.yml` to `metadata/com.vayana.app.yml`, and
   check it with `fdroid lint com.vayana.app` and `fdroid build -v -l com.vayana.app` (fdroidserver).
3. Open a merge request with the "App inclusion" template.

After inclusion, `UpdateCheckMode: Tags` picks up each new `v*` tag automatically, provided `versionCode` and
`versionName` in `app/build.gradle.kts` are bumped for it.

The recipe removes the Play-only modules and source, then drops their project includes and the fixed Java 17
toolchains. Kotlin's JVM 17 bytecode target is configured in the source build logic, so the runner can compile
with Java 21 without a recipe patch. The shared app build script tolerates the absent Play-only project; its
Play dependency declarations remain intact.

Reviewers may ask that Tesseract4Android (from jitpack.io) be built from source rather than used as a prebuilt AAR,
and may adjust the anti-features.

F-Droid signs with its own key, so its APK can't update a GitHub install (or the other way round) without
uninstalling first. To ship your own signature on F-Droid instead, set up reproducible builds and add `Binaries:` and
`AllowedAPKSigningKeys:` to the recipe.
