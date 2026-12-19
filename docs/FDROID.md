# F-Droid

Vayana builds in two flavors. F-Droid builds **foss**; the GitHub release is **play**.

| | play (GitHub release) | foss (F-Droid) |
|---|---|---|
| Wear OS watch sync | Google Play services Wearable Data Layer | Not included |
| Photo highlights | ML Kit text recognition | Tesseract, English model downloaded on first use |
| Goodreads quote languages | ML Kit language identification | `ScriptLanguageIdentifier` (script, then common words) |
| Update check | GitHub releases, from About | Off; F-Droid updates the app |
| Release signing | Required (`verifyReleaseSigning`) | Unsigned; F-Droid signs it |

The seams are `PhotoTextRecognizer` (feature:notes), `QuoteLanguageIdentifier` (feature:library), `CompanionLink`
(core:wear) and `@ReleaseChecksAvailable` (core:common). Each flavor binds them in `app/src/play` or `app/src/foss`.
The Play services half of the watch link lives in `core:wear-gms`, which only the play flavor and the watch app use.

The F-Droid recipe removes `core/wear-gms`, `wear` and `app/src/play` from its build checkout before scanning.
Its `prebuild` commands remove the corresponding project includes and Play-only dependency declarations. This
keeps the source scanner free of the unused Google dependency without ignoring scanner findings. These changes
apply only to F-Droid's checkout; normal GitHub builds keep their watch support.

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

1. Tag a release that contains the foss flavor (for example `v0.97.2`, version code 10), and make sure
   `fdroid/com.vayana.app.yml` names that tag's full commit hash, version and version code.
2. Fork https://gitlab.com/fdroid/fdroiddata, copy `fdroid/com.vayana.app.yml` to `metadata/com.vayana.app.yml`, and
   check it with `fdroid lint com.vayana.app` and `fdroid build -v -l com.vayana.app` (fdroidserver).
3. Open a merge request with the "App inclusion" template.

After inclusion, `UpdateCheckMode: Tags` picks up each new `v*` tag automatically, provided `versionCode` and
`versionName` in `app/build.gradle.kts` are bumped for it.

Reviewers may ask that Tesseract4Android (from jitpack.io) be built from source rather than used as a prebuilt AAR,
and may adjust the anti-features.

F-Droid signs with its own key, so its APK can't update a GitHub install (or the other way round) without
uninstalling first. To ship your own signature on F-Droid instead, set up reproducible builds and add `Binaries:` and
`AllowedAPKSigningKeys:` to the recipe.
