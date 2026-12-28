# Vayana Web

A reader for the library that Vayana syncs to your own private GitHub repository. You can also start without one, with books from your computer, and set up sync later. In progress: you can connect to a repository, look through your books, shelves and notes, and read EPUB and PDF books, also without a network. It shows reading statistics, reads aloud, and looks words up in offline dictionaries (English, seven Indian languages, or StarDict files of your own), or in Wiktionary if you allow it, and in Wikipedia when you ask. A build that may send changes can also highlight, take notes, manage the library and add books. See [PLAN.md](PLAN.md) for what is done. The design is in [DESIGN.md](DESIGN.md).

Needs Node 24 or newer.

| Command | What it does |
| --- | --- |
| `npm ci` | Installs the tools |
| `npm test` | Type check and unit tests |
| `npm run test:browser` | Reader, PDF, hostile-book, storage, connection and library tests in Chromium, Firefox and WebKit. First run `npx playwright install` |
| `npm run dictionary` | Downloads the offline dictionaries from GitHub into `public/dictionary/` and checks them: Open English WordNet (9.6 MB), and English to Bengali, Hindi, Kannada, Malayalam (E.K. Kurup and Olam), Tamil, Telugu and Urdu (together 18 MB). The next build includes those that are there and offers them in Settings. `npm run dictionary en ml` gets only some. Without them, a reader can still choose a file from the computer |
| `npm run build` | Builds the site into `dist/`, with the security headers in `dist/_headers` and `dist/.htaccess`. Upload all of it to the root of its own domain or subdomain, with HTTPS |

The browser tests finish sooner with one run per browser at the same time: after `npx vite build --mode test`, start `npx playwright test --project=<browser> --workers=1 --output=<own folder>` for each, with a different `PORT`.

## Sending changes

A normal build only reads: your place in a book stays in the browser. To send changes to GitHub, name their kinds when building. In PowerShell:

```powershell
$env:VITE_SEND = 'position,session,status'; npm run build
```

The kinds are `position`, `session`, `status`, `annotation`, `readNext`, `rating`, `detail`, `deletion`, `shelf`, `shelfBook`, `book`, `cover`, `offline` and `word`; `all` stands for every one. None has been tried with real devices yet (the exit checks in PLAN.md), so use such a build only with a separate private repository of made-up books.

## The reader engine

The reader engine is not kept here. `scripts/copy-reader.mjs` copies it from `reader/engine-web` into `public/engine`, which Git ignores.

## Sample files shared with Android

`tests/golden/library` is a small made-up library written by the Android code, and `tests/golden/from-web` holds files written by the web code. `WebGoldenLibraryTest.kt` in `core/sync` checks both, so a format change on one side fails a test on the other. `tests/golden/details.json` holds book files with the title, author and cover that both sides must find in them; `WebBookDetailsTest.kt` in `feature/library` is the Android side.

`src/translations` is made from the Android app's texts. After changing a text or a translation, run `node scripts/import-translations.ts`.

After an intended format change:

- Library: set `VAYANA_WRITE_WEB_GOLDEN=1` and run `./gradlew :core:sync:testDebugUnitTest --tests '*WebGoldenLibraryTest'`.
- Files from the web: `node scripts/write-golden.ts`.

## If Firefox does not start in the browser tests

On some Windows preview builds, Playwright's Firefox fails with "side-by-side configuration is incorrect" because Windows does not find the `mozglue` component. Copy the Firefox folder elsewhere, save the manifest embedded in `mozglue.dll` beside it as `mozglue.manifest`, and set `FIREFOX_EXE` to the copied `firefox.exe`.
