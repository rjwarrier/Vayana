# Vayana Web

A reader for the library that Vayana syncs to your own private GitHub repository. In progress: the reader, encryption, sync reading and local storage are built and tested, but there is no library screen yet. See [PLAN.md](PLAN.md) for what is done. The design is in [DESIGN.md](DESIGN.md).

Needs Node 24 or newer.

| Command | What it does |
| --- | --- |
| `npm ci` | Installs the tools |
| `npm test` | Type check and unit tests |
| `npm run test:browser` | Reader, hostile-book and storage tests in Chromium, Firefox and WebKit. First run `npx playwright install` |
| `npm run build` | Builds the site into `dist/`, with the security headers in `dist/_headers` |

The reader engine is not kept here. `scripts/copy-reader.mjs` copies it from `reader/engine-web` into `public/engine`, which Git ignores.

## Sample files shared with Android

`tests/golden/library` is a small made-up library written by the Android code, and `tests/golden/from-web` holds files written by the web code. `WebGoldenLibraryTest.kt` in `core/sync` checks both, so a format change on one side fails a test on the other.

After an intended format change:

- Library: set `VAYANA_WRITE_WEB_GOLDEN=1` and run `./gradlew :core:sync:testDebugUnitTest --tests '*WebGoldenLibraryTest'`.
- Files from the web: `node scripts/write-golden.ts`.

## If Firefox does not start in the browser tests

On some Windows preview builds, Playwright's Firefox fails with "side-by-side configuration is incorrect" because Windows does not find the `mozglue` component. Copy the Firefox folder elsewhere, save the manifest embedded in `mozglue.dll` beside it as `mozglue.manifest`, and set `FIREFOX_EXE` to the copied `firefox.exe`.
