# Vayana Web: design notes

Status: proposal, no code yet. Written 26 December 2026 against `main` at `982e6d48` (app 0.97.2).
The work breakdown is in [PLAN.md](PLAN.md).

## 1. Summary

Vayana Web is a static web app that opens the same private GitHub repository the Android app syncs to. There is no Vayana server. The browser talks to `api.github.com` directly, decrypts books locally and renders them with the reader engine that already ships in the Android app.

It becomes a third client of the existing sync format, after Android and the Kindle plugin. It needs no change to the Android app or to the format.

Three choices shape everything else:

1. **Reuse the vendored reader unchanged.** Saved positions and highlights are EPUB CFIs produced by a patched Foliate. A different build could place them differently.
2. **Write like the Kindle plugin does, not like Android does.** Fetch the current files, patch only the records the user changed, keep every unknown field, commit atomically. The web app never exports its whole database over the cloud copy.
3. **Treat every book as hostile.** The page holds a token that can write to the user's repository, so book content must never run script.

### What was tested for this document

A throwaway page outside the repository loaded `reader/engine-web/src/main/assets` in desktop Chromium 156 behind a small stand-in for `AndroidBridge`.

| Check | Result |
| --- | --- |
| Shipped `bridge.js` opens an EPUB, paginates, reports positions and page counts | Works, no engine change |
| Selecting text yields a CFI, and a highlight drawn from that CFI appears in the right place | Works |
| PDF opens with its text layer | Works (one-page sample) |
| Decrypting the project's fake Java-made test data with WebCrypto, including a non-ASCII passphrase | Works; about 50 ms per key derivation |
| Unzipping a slice with the browser's own `DecompressionStream` | Works |
| GitHub API accepts cross-origin reads, and its preflight allows `POST` and `PATCH` with a token header | Works (public sample repository; no write attempted) |
| Scripts inside a book, with no protection | **They run** |
| Scripts inside a book, with only an app-wide `script-src 'self'` policy | Inline and third-party scripts blocked, but a book could still load **the app's own script files** |
| The same, plus a `script-src 'none'` tag added to each book section | All blocked |

The project's own tests now cover this in desktop browsers (`npm run test:browser`):

| Check | Chromium 156 | Firefox 162 | WebKit (Playwright 2413, on Windows) |
| --- | --- | --- | --- |
| Open an EPUB, turn pages, resume at a CFI | Works | Works | Works |
| Select text with the mouse, draw a highlight | Works | Works | Works |
| Open a 12-page PDF, turn pages | Works | Works | Works |
| Open a 300-page PDF of 30 MB in the middle | Reads 6 MB | Reads 6 MB | Reads 6 MB |
| PDF in theme colours, with a password | Works | Works | Works |
| Resume and highlights from Android's data | Works | Works | Works |
| Open a book with a 58 MB file in it | Works | Works | Works |
| Hostile book, protected | Nothing runs, no request leaves | Nothing runs, no request leaves | Nothing runs, no request leaves |
| Hostile book, unprotected control | All 12 probes run | 11 of 12 run; the `javascript:` link does not | All 12 probes run |

A chapter that is a bare SVG file stops the shared reader engine: it loads, but cannot be laid out or left. The Android app has the same engine code.

Not tested yet: Safari on a Mac or iPhone, Chrome on Android, a real private repository, any write.

## 2. Goals and limits

### Goals

- Read EPUB and PDF books from the synced library, online or offline.
- Resume where the phone, tablet or Kindle stopped, and hand the position back.
- Create, edit and delete highlights, notes and bookmarks that appear on every device.
- Manage the library: search, sort, filter, shelves, tags, metadata, ratings, status, Read next, delete and restore.
- Add new EPUB and PDF books from the computer.
- Never lose or damage data written by another client.
- Be of use without an account: start with books from the computer, and set up sync later (5.1).

### Not goals

- Accounts, a hosted backend, telemetry or analytics.
- Support for browsers without WebCrypto, IndexedDB, Web Locks and `DecompressionStream`.
- Matching the Android screens one for one.

### Feature coverage

| Area | Web | Notes | Phase |
| --- | --- | --- | --- |
| Connect with setup file or by typing details | Full | Same `.vayana-ghsync` file Android exports | 1 |
| Browse, search, sort, filter | Full | Works offline from the local copy | 1 |
| Read EPUB | Full | Same engine, fonts, themes, margins | 1 |
| Read PDF | Full | JPEG 2000 images do not render, as on Android | 1 |
| Position sync | Full | Pushed while reading; see the tab-closing limit in 6.7 | 2 |
| Reading time, goals, status, finish date | Full | | 2 |
| Highlights, underlines, notes, bookmarks | Full | Four colours plus read-only popular quotes | 3 |
| Ratings, Read next | Full | | 4 |
| Shelves, tags, metadata | Full | Home Library mirrored books keep a read-only catalogue | 4 |
| Move to Recently deleted, restore | Full | | 4 |
| Permanent deletion | Not planned | Leave it on Android at first; it also removes cloud files | – |
| Add EPUB and PDF, covers | Full | 60 MiB per book, the same cap as Android | 5 |
| Physical books and audiobooks | Partial | Add, show and edit, reading sessions by hand, a reading timer, passages typed in; no text from photos, no Home Library mirroring | 5 |
| Statistics, vocabulary review | Full | | 6 |
| In-book search | Full | Already in the engine | 1 |
| Read aloud | Partial | Browser voices only; stops when the tab sleeps on phones | 6 |
| Dictionary | Partial | Several at once, kept in the browser: Open English WordNet, English to seven Indian languages, StarDict files; Wiktionary and Wikipedia allow browser access | 6 |
| Text recognised from scanned PDFs | Read only | Uses text Android already recognised and synced | 6 |
| Project Gutenberg | Link out | Its downloads do not allow browser access; the user saves the file, then adds it | 5 |
| OPDS catalogues | Not planned | Depends on each server allowing browser access | – |
| Smart shelves, finish-by dates, reading presets | Read only | Made in the Android app, which syncs them as settings. The web app does not write settings | 6 |
| Search in books, notes and inside books | Partial | Inside EPUBs that are kept in the browser, not PDFs; the text is read for the search and not stored | 6 |
| Share a quote as a picture, translate a passage, Kindle clippings, series folders, app theme | Full | Translating opens Google Translate in a new tab | 6 |
| Goodreads, Kelvi, Home Library, Wear OS, widgets, folder scanning, volume keys, background sync while closed | No | Needs Android or a server | – |

## 3. Architecture

```
┌──────────────────────── one origin, static files ─────────────────────────┐
│                                                                           │
│  index.html  (app)                          reader.html  (iframe)         │
│  ├─ ui/        library, book, settings      ├─ shim.js     AndroidBridge  │
│  ├─ reader/    host for the iframe  ◄─────► ├─ bridge.js   ┐ copied       │
│  ├─ sync/      GitHub, merge, publish       └─ foliate/    ┘ unchanged    │
│  ├─ crypto/    envelope, key handling             └─ book sections (blob:)│
│  └─ store/     IndexedDB                             script-src 'none'    │
│                                                                           │
│  sw.js  (app shell only; never caches api.github.com)                     │
└──────────────────────────────────┬────────────────────────────────────────┘
                                   │ HTTPS, fine-grained token
                          api.github.com → user's private repository
```

### 3.1 Stack

| Concern | Choice | Why |
| --- | --- | --- |
| Language | TypeScript, strict | The sync rules are full of nullable timestamps |
| Build | Vite | Static output, hashed files, little configuration |
| UI | Preact | Small, and the library screens need components |
| Database | IndexedDB through one small wrapper | No library needed for about ten stores |
| Book files | IndexedDB too | See section 5 |
| Crypto, unzip, locks | WebCrypto, `DecompressionStream`, Web Locks | Built into the browser |
| EPUB unzip on import | `foliate/vendor/zip.js` | Already vendored |
| Unit tests | `node --test` | Same as the existing reader tests |
| Browser tests | Playwright | Chromium, Firefox and WebKit |

Runtime dependency: Preact only. Anything more needs a reason written down.

### 3.2 Folder layout

```
web/
  DESIGN.md  PLAN.md  README.md
  package.json  vite.config.ts  tsconfig.json
  index.html  reader.html
  public/      app-icons/  manifests/  fonts/  engine/
  scripts/     copy-reader.mjs        copies the engine from reader/engine-web
  csp.ts       the headers of 4.4
  src/
    crypto/    envelope.ts
    text.ts    every word on the app's own screens
    sync/      github.ts  connection.ts  pull.ts  library.ts  snapshot.ts  overlay.ts  patch.ts  publish.ts  outbox.ts
    store/     db.ts
    reader/    host.ts  style.ts  actions.ts                  in the app window
               frame.ts  shim.ts  isolate.ts  faces.ts  input.ts  recolor.ts  in the reader frame
               time.ts
    library/   books.ts  covers.ts  files.ts  notes.ts
               details.ts  add.ts  offline.ts                adding books
    ui/        router.ts and one file per screen
  tests/       unit, golden fixtures, browser tests
```

`copy-reader.mjs` copies `reader/engine-web/src/main/assets` into the build output, so there is one source of truth for the engine. A test compares the copied files with the originals. Nothing under `web/` joins the Gradle build.

### 3.3 Layers

- `sync/patch.ts` holds pure functions: current documents and one user action in, changed documents out. No network, no database. This is where nearly all the risk is, so it is the most heavily tested code.
- `sync/publish.ts` turns changed documents into one commit and handles races.
- `store/` is a cache plus an outbox. If it is wiped, everything except unsent changes comes back from GitHub.
- `ui/` never touches the network or the raw documents.

## 4. Connecting and security

### 4.1 What is secret

| Item | At risk if leaked |
| --- | --- |
| GitHub token | Read and write access to the sync repository, including deleting it from the branch |
| Sync passphrase | Opens encrypted books, covers and setup files |
| Snapshot data | Titles, highlights, notes and history. These are readable JSON in the private repository, not encrypted |

### 4.2 Sign-in

A GitHub "Sign in" button is not possible without a server. GitHub's OAuth token endpoint does not support cross-origin preflight, and its web flow still requires a client secret. So the web app uses the same fine-grained token as Android: one repository, **Contents: Read and write**, nothing else.

Two ways to connect:

1. **Setup file (recommended).** Choose the `.vayana-ghsync` file exported by Android and type the passphrase. The device name in the file is ignored.
2. **By hand.** Owner, repository, branch, token, passphrase.

Recommend a separate token for the browser, so it can be revoked without touching other devices. The setup file carries the phone's token, so the connect screen should say this and offer to replace it.

Both forms also ask for a device name, such as "Web on Windows". If `vayana/snapshots/<name>.json` already exists, the app asks for another. Two devices must never share a name. Only Android devices that have run a full sync have such a file, so a name used by a Kindle or another browser is not noticed.

A setup file proves the passphrase by opening with it. A passphrase typed by hand proves nothing, so before connecting the app decrypts the smallest book or cover in the library, trying up to three in case one is damaged. A library without any files cannot be checked this way.

Connecting is all or nothing: the connection and the library are stored in one transaction, after every check has passed and all of it has arrived. A failure leaves the storage as it was.

A public repository is refused until the user has read that strangers can see its titles, highlights, notes and reading history.

If the repository has no snapshot, the web app says to run the first full sync on Android. It never creates a library from nothing.

### 4.3 Storing the credentials

- The passphrase is imported once as a **non-extractable** PBKDF2 key. The typed text is dropped.
- The token is encrypted with the existing envelope (new AAD `vayana.web.token.v1`) and stored in IndexedDB.
- **Default:** the key is kept only in the page's memory, so opening another tab or reloading asks for the passphrase again.
- **"Keep this browser unlocked"** (off by default) stores the non-extractable key object in IndexedDB. Script on the page could still *use* it, but could not read the passphrase out of it.
- **Lock** drops the key, in every open tab.
- **Disconnect** empties the database, downloaded books included, and the app caches after warning about unsent changes. It also reminds the user to revoke the token on GitHub.

Nothing secret goes into a URL, a log, an error report or `localStorage`.

Locking protects the token and the book files. It does not hide the locally cached titles and highlights from someone using the same browser profile. The settings screen must say so.

### 4.4 Book content cannot run script

Foliate puts each section in an iframe with `allow-same-origin allow-scripts`. Android makes this safe by serving sections with `script-src 'none'; object-src 'none'` (`BookResourceIsolation.kt`). On the web, sections are `blob:` documents, which carry no headers and inherit the app's policy. As tested in section 1, that is not enough by itself.

Three layers, all required:

1. **App policy**, sent as a header:

   ```
   default-src 'none';
   script-src 'self' 'sha256-…';
   worker-src 'self';
   style-src 'self' 'unsafe-inline' blob:;
   img-src 'self' blob: data:;
   font-src 'self' blob: data:;
   media-src blob:;
   frame-src 'self' blob:;
   connect-src 'self' blob: https://api.github.com https://en.wiktionary.org https://*.wikipedia.org;
   manifest-src 'self';
   base-uri 'none'; form-action 'none'; object-src 'none'; frame-ancestors 'self'
   ```

   The hash allows one inline script: the one in the engine's `pdf-page.html` that sets the size of a PDF page. A book could repeat that script but not change it. `csp.ts` computes the hash from the file.

   With an offline dictionary for the language of the book, its words never leave the browser, even with Wiktionary allowed; it is asked for one word when its button is pressed, which is offered while no dictionary explains the word in English. Every installed dictionary for that language is asked, and one that does not name its language always is. The meanings come in the user's order, and a word saved for review gets the first. The publishers' sites and GitHub's release files do not let web pages read them, so Vayana's site serves the files (`npm run dictionary` puts them in `public/dictionary/`) or the user picks one from the computer: StarDict as .zip, .tar.gz, .tar or loose files, or WordNet's ZIP. Browsers cannot open .tar.xz and .tar.bz2. Articles are only ever shown as text. The browser keeps each dictionary as compressed parts of about 40,000 characters and opens only the parts a word needs. The largest, Tamil with 276,232 words, took 4 seconds to install in Chromium on a desktop PC, and all seven of the first ones take 15 MB. Malayalam has two: E.K. Kurup, with the usual meaning first, and Olam, with more words. Without one, Wiktionary is only asked after the user has allowed it, and only gets the word. Wikipedia is only asked when its button is pressed.

   Inline styles are needed because books rely on them. Remote images, fonts and requests from a book are blocked, which also stops tracking pixels.
2. **Section policy.** The shim's `registerResource` adds `<meta http-equiv="Content-Security-Policy" content="script-src 'none'; object-src 'none'">` as the first child of `<head>` in every HTML and XHTML section. An XHTML section without `<head>` does not get one: it would become the first child of `<html>`, and every CFI in the section would point one element off.
3. **Removal** (`src/reader/isolate.ts`). Script elements are emptied and disarmed, and `on…` attributes, `srcdoc` and `javascript:` links are removed, in HTML, XHTML, SVG and other XML documents before they become blobs. Elements stay in place for the same CFI reason. This layer is what protects SVG and sections without `<head>`, and it holds without the other two.

These layers only cover EPUB. The engine reads other kinds of books, such as FB2, along other paths, so `files.ts` looks at the first bytes of a file and refuses anything but EPUB and PDF. Each other format needs its own check first.

A permanent browser test opens a hostile EPUB and fails if any script runs. It includes a control run without protection, to prove the probes work.

Links in a book open in a new tab with `noopener noreferrer`, after showing the address.

### 4.5 Hosting

The app is static, but the host matters:

- **It must have its own origin.** All project pages under one `name.github.io` address share an origin, so any other page there could read this app's storage.
- **It should send headers.** GitHub Pages cannot. A `<meta>` policy covers most of the policy above, but `frame-ancestors` only works as a header.
- **Every release is trusted code.** Whoever controls the host can ship code that reads the token. Publish the source commit in the About screen and keep the build reproducible.

Recommended: a dedicated domain on a static host that supports a `_headers` file, or on Apache or LiteSpeed, which read the `.htaccess` file of the build. The same build can be self-hosted. It needs HTTPS or `localhost`. Both files also tell browsers to use only HTTPS for this one address for a year (HSTS), so its certificate must not lapse.

## 5. Local storage

IndexedDB database `vayana`:

| Store | Key | Content |
| --- | --- | --- |
| `meta` | name | Repository identity, device name, encrypted token, the last commit with its ETag and library index, and recent edits to titles and the like |
| `documents` | repository path | Slice files as unzipped text. Paths are immutable, so a cached one is never stale |
| `files` | asset id | Downloaded books, **still encrypted**, exactly as fetched. Books and covers added without sync as they are |
| `outbox` | repository and what it changes | User actions not yet confirmed in a commit, reading time in progress among them. A newer change to the same thing replaces the older one |
| `covers` | asset id | Decrypted covers, as JPEGs of at most 480 pixels high |
| `dictionaries` | `list` | The offline dictionaries, in the user's order. They belong to no repository |
| `dictionaryParts` | name and first word | Their words, in compressed parts |
| `pageCounts` | file hash and layout | Saved for `bridge.js`, so page numbers appear at once |
| `prefs` | key | Settings for this browser only |

Built so far: `meta`, `documents`, `files`, `covers`, `outbox`, `dictionaries` and `dictionaryParts`. Each other store is added, with a new database version, by the task that first needs it.

Opening a downloaded book costs one key derivation and one decryption, and leaves no readable copy on disk.

**Why not OPFS for books.** Decryption needs the whole file in memory anyway, so OPFS saves nothing. Older Safari versions can write to it only from a worker. With one database, disconnecting removes everything in a single step.

**Why no stored list index.** The library is put together from `documents` each time the app starts. With 2,000 books and 20,000 highlights that took 0.04 to 0.6 seconds on a desktop PC in the three browser engines. Measure again on a phone (task 0.8).

Rules:

- The storage belongs to one repository. Every write names the repository it is for and is refused if that has changed, so a sync still running during a disconnect cannot bring data back.
- The new index and the removal of unused slices are saved in one transaction, after every slice has arrived. Until then the previous library stays complete.
- Changing repository empties the storage. It asks first if changes are waiting.
- What the UI shows is `documents` plus the pending `outbox`. The outbox is replayed over fresh documents after each pull, through the same patch functions used to publish.
- An outbox entry is removed only after the branch update succeeds, or after the merge finds the cloud already has something newer.
- Ask for persistent storage when the user first downloads a book for offline use, not on load.
- Safari can delete site data after about seven days of browser use without a visit, unless the app is added to the home screen or Dock. Books and lists come back from GitHub. **Unsent changes would be lost**, so show a clear "not synced yet" state and suggest installing the app on Safari.

### 5.1 Without sync

The first screen offers to start without a repository. The storage then belongs to `local` in place of a repository, and the library is an index and slices of the same form as on GitHub. Where a synced library publishes its outbox, this one applies it to its own slices (`saveLocally` in `local.ts`), with the same patches at the same pace, so a book is finished, joined or deleted by the same rules. Nothing asks the network for anything.

This is the only copy of these books. So a book and its file are stored in one transaction, a file is only removed in the transaction that saves a library without it, and the browser is asked to keep the storage. The settings say that clearing site data deletes everything, and in Safari that a week without a visit can.

**Setting up sync later** (`connect` in `connection.ts`):

1. All checks of 4.2 and the download happen first, in memory.
2. The library here is turned into changes to the one there (`carry`), and both are stored with the connection in one transaction. If another tab changed something meanwhile, it is done again.
3. The next sync publishes those changes. Files that the commit needs are encrypted and uploaded first, one by one, and each is stored as uploaded at once, so an interrupted upload goes on where it was.

A book whose file is there already is not added. Its reading time, notes and shelves go to the book that is there, and its place too if that is further on. Shelves with the same name become one. Books in Recently deleted stay behind, so nothing that was thrown away here is deleted or uploaded there.

A file that a waiting change names is never removed from the browser (`waitingFiles` in `db.ts`).

An empty repository still needs its first full sync from Android (4.2).

## 6. Sync protocol

The format is defined by the Android code. This section states how the web app takes part.

### 6.1 Repository

| Path | Use |
| --- | --- |
| `vayana/snapshot-latest.json` | Manifest: version, settings, and a pointer to each slice |
| `vayana/snapshot-slices/<exportedAt>/<file>.json` or `.zip` | Immutable slices. A zip holds one entry, `annotations.json`, whatever the slice |
| `vayana/snapshots/<device>.json` | Written only by a full Android publish. The web app reads names and never writes here |
| `vayana/assets/<aa>/<bb>/<id>.bin` | Encrypted books, covers and recognised text |
| `vayana/recognized-text/<sha256>.json` | Pointer to recognised text for a scanned PDF |

Slices: `books`, `readingProgress`, `annotations`, `communityQuotes.0`–`.f`, `shelves`, `shelfMemberships`, `readingSessions`, `vocabularyCards`, `wordLookupCounters`, `bookAliases`, `tombstones`. The older single `communityQuotes` slice is read but never written.

### 6.2 Encryption envelope

`VAYANAA1` · version `1` · salt (16) · nonce (12) · ciphertext with tag (16). AES-256-GCM, with the key from PBKDF2-HMAC-SHA256 at 210,000 rounds. AAD for a book or cover is `vayana.asset.v1:<id>:<sha256>:<sizeBytes>`. After decrypting, check both size and SHA-256.

Each file has its own salt, so each file needs its own key derivation. At about 50 ms each, 500 covers would take around 25 seconds. Covers are therefore decrypted only as they scroll into view, four at a time, and then cached. The browser does the decryption outside the page's own thread, so no worker is needed. They are shrunk on an ordinary canvas, because the WebKit used in the tests has no `OffscreenCanvas`. A cover that cannot be loaded leaves a plain one with the title.

WebCrypto cannot stream GCM, so a whole book sits in memory while it is decrypted. Keep the 60 MiB cap.

### 6.3 Pull

1. `GET /git/ref/heads/<branch>` with `If-None-Match`. A 304 does not count against the hourly limit, and means nothing changed.
2. Read the manifest **at that commit**, then every slice at the same commit. A concurrent publish or prune then cannot produce a mixture.
3. Refuse `sliceVersion` above 2 or `formatVersion` above 1: stay read-only and ask the user to update the web app.
4. Validate each slice path against `^vayana/snapshot-slices/[1-9][0-9]*/[a-z0-9-]+\.(json|zip)$`, and enforce the 16 MiB limit while unzipping.
5. Download only paths not already cached, a few at a time.
6. Lay `readingProgress` over `books` using the clocks in 6.5.
7. Do all of this while holding the Web Lock `vayana-sync`. A tab that waited finds the other tab's result in the storage, and its own check costs one request.
8. If any referenced slice fails, stop. Keep showing the previous state and block publishing. A missing slice must never be treated as empty.

GitHub marks these responses cacheable (60 seconds for a branch reference), so every API call uses `cache: 'no-store'` and manages ETags itself. Otherwise the browser could return an old head.

Pull on start, on returning to the tab (at most every 30 seconds), when coming online, every five minutes while visible, and just before publishing. While a book is open, the user chooses how often to sync, with the Kindle's intervals: 1, 5, 10 (the default) or 30 minutes, or not until the book is put down. Changes made meanwhile wait for that too. Closing the book or leaving the tab sends them at once. A sync that was asked for shows its steps in a window (`src/ui/syncing.tsx`); the others are silent. None of these run before the time GitHub gives when its limit is reached. Being offline is shown as a quiet line; other problems as an alert.

### 6.4 Publish

One user action becomes one outbox entry. One publish sends all waiting entries in a single commit:

1. Take the Web Lock `vayana-sync`, so only one tab syncs.
2. Pull. All patches start from the head commit just read.
3. Apply each entry with its patch function. Work on the parsed JSON as it came, not on typed copies, so unknown fields survive.
4. **Check before sending:** compare the texts read and the texts to be sent. Apart from the records named by the entries, every record must be deeply equal to the original. If not, stop and report a bug.
5. Put changed slices in a new folder named `max(now, newest referenced folder + 1)`.
6. Repoint those slices in the manifest. Set `exportedAt` and `deviceLabel`, and remove `appBuild` as the Kindle does, because no Android build wrote this snapshot. Leave everything else alone.
7. `POST /git/trees` with `base_tree` and inline content (uploaded books and covers by the name GitHub gave them), `POST /git/commits`, then `PATCH /git/refs/heads/<branch>` with `force: false`.
8. If the branch moved (409 or 422), start again from step 2, at most three times, then leave the entries in the outbox.
9. If the final `PATCH` times out, the result is unknown. Start again from step 2: if the branch did move, the patches find nothing left to change. Every patch must be safe to apply twice.

The web app never deletes slice files, rewrites history, writes device snapshots or force-pushes. Android continues to prune old folders.

**Pace.** A publish makes three writing requests. GitHub's guidance is at most 80 content-creating requests a minute and 500 an hour, so automatic publishes are at least 60 seconds apart. Honour `Retry-After` and the rate-limit headers.

### 6.5 Clocks: which change wins

Every group of fields has its own timestamp. Comparing only `updatedAt` would undo other devices' work, because reading a book also raises it.

| Data | Clock | Written to | Rule |
| --- | --- | --- | --- |
| Position, percent, dates, total time | `lastReadAt`, or `dispositionUpdatedAt` if later and status is `READING` | `readingProgress` | Newer wins; stamp with the time of the page turn, not of the upload |
| Status and reason | `dispositionUpdatedAt` | `readingProgress` | Newer wins |
| Read next | `readNextUpdatedAt` | `readingProgress` | Newer wins; removal keeps the stamp and clears `readNextAddedAt` |
| Rating | `ratingUpdatedAt` | `books` | Newer wins; not in `readingProgress`, see below |
| Title, author, series, description, tags | `updatedAt` | `books` | Newer wins; see the risk below |
| Book file | `fileAsset.uploadedAt` | `books` | Newer wins |
| Delete and restore | `deletionUpdatedAt` and the tombstone's `deletedAt` | `books`, `tombstones` | Newer wins |
| Highlight or note | `updatedAt` | `annotations` | Newer wins; an existing deletion is never undone |
| Shelf name | `updatedAt` | `shelves` | Newer wins |
| Shelf membership | `createdAt` against its tombstone | `shelfMemberships`, `tombstones` | Later one wins |
| Reading session | `syncId` | `readingSessions` | Same id only ever grows |
| Vocabulary card | `lastReviewedAt`, else `createdAt` | `vocabularyCards` | Newer wins |
| Word lookups | per device | `wordLookupCounters` | Highest count per device; this device writes only its own. Removing a word removes all, with a `word_lookup` tombstone |

Details that are easy to miss:

- `readingProgress` entries match by `fileHash`, not `syncId`. When writing one entry, keep all the others.
- **Ratings go into the `books` record, not `readingProgress`.** The Kindle writes them to `readingProgress`. Android versions up to 0.97.2 do not copy a rating from there, so a phone that has not been updated would never see it. Read ratings from both places, as `protocol.lua` does. Set `rating` and `ratingUpdatedAt`, and leave `updatedAt` alone so a rating does not also claim a newer title.
- When the web app rewrites `books`, it **keeps** the `readingProgress` pointer. Laying progress over books again changes nothing, so this is safe and simpler than folding the two together.
- A new stamp is `max(now, previous stamp + 1)`. If the cloud stamp is more than five minutes ahead of this computer's clock, stop and say that a clock is wrong.
- If a book's `fileHash` changed, positions made in the old file no longer apply. Do not send them.
- A reading-stats reset is a `reading_progress_reset` tombstone. Ignore progress and sessions from before it.
- A `book_purge` tombstone is final. That `syncId` never returns.
- `bookAliases` maps a duplicate import's id to the main book. Resolve ids through it before attaching highlights, sessions or shelf entries.
- Tombstone types the web app does not know are kept untouched.

**Known weakness in the existing format.** Catalogue edits share `updatedAt` with reading. If a title is edited on the web, and a phone that has that book downloaded keeps reading before it syncs, the phone's `updatedAt` is later. Its old title then wins. The web app cannot prevent this. It notices: the last 500 edits that were sent are kept in `meta`, and when a pull shows the old value back, the app offers to apply the edit again. A proper fix needs a separate catalogue timestamp in the Android app.

### 6.6 New records

Ids follow Android: `book-<uuid>`, `annotation-<uuid>`, `shelf-<uuid>`, `session-<uuid>`, `vocabulary-<uuid>`. Asset ids are a UUID without hyphens. A membership tombstone id is `shelf_membership:<bookSyncId>:<shelfSyncId>`.

Deleting a highlight does two things: sets `isDeleted` and a new `updatedAt` on the record, and adds an `annotation` tombstone. This matches `highlights.lua`.

### 6.7 When progress is sent

- A position goes to the outbox on every settled page turn, so a crash loses at most one page.
- It is published 60 seconds after the first unsent turn, on closing the book, and when the tab becomes hidden.
- **Closing the tab cannot be relied on.** A publish needs several requests in order, and browsers do not keep a closing page alive for that. The last minute of reading may reach GitHub only when the web app is next opened. The reader shows a small "synced" or "waiting" mark so this is visible.

If a pull finds a newer position for the open book, do not jump. Offer "Go to page 212, read on Kindle at 21:40".

## 7. Reader

### 7.1 Shim

`bridge.js` expects a global `AndroidBridge`. The web version supplies:

| Method | Web behaviour |
| --- | --- |
| `onEvent(type, json)` | Passes the event to the app |
| `bookInfo()` | An empty object. The engine then keeps the file as a Blob and reads PDFs in slices of 1 MB |
| `registerResource(type, base64)` | Cleans the section (4.4) and returns a `blob:` URL |
| `unregisterResource(id)` | Releases the URL |
| `entryUrl`, `savePageImage` | Left out. The engine checks for both and falls back |

`epub.js` calls `registerResource` whenever `AndroidBridge` exists, so it cannot be omitted.

`pdf.js` also requests `/page-cache/…` and `/ocr/…` from the site root. The first may return 404. `src/reader/frame.ts` answers `/ocr/` from the decrypted text in memory (`src/library/recognized.ts`), so those requests never reach the network. The host must not answer unknown paths with `index.html`, or these requests would appear to succeed.

The reader runs in its own same-origin iframe. The engine assumes it owns the window (`100vw`, `resize`, one open book), and removing the iframe is a reliable way to free a book's memory.

### 7.2 Calls and events

The app calls `window.VayanaReader`: `open(url, cfi, pageCounts)`, `next`, `prev`, `goLeft`, `goRight`, `goToFraction`, `goToSavedLocation`, `goToPage`, `goToHref`, `applyStyle`, `setPageColors`, `setPdfLayout`, `setBionicReading`, `renderAnnotations`, `clearSelection`, `search`, `clearSearch`, `providePdfPassword`, and the speech functions.

It listens for: `ready`, `opened`, `relocate`, `selection`, `annotationTapped`, `searchResults`, `footnote`, `pageCounts`, `storyEnd`, `controlsRequested`, `readingInfoRequested`, `fontSizeStep`, `pageText`, `pageScrollable`, `pdfPasswordRequired`, `reply`, `log`, `error`.

As on Android, the book is opened first, then styled, and only then moved to the saved place: an EPUB with `goToSavedLocation`, a PDF or a place from another reader with `goToFraction`.

### 7.3 Appearance

`style.ts` ports the CSS built by `FoliateBookEngine.applyStyle`. Themes: Light, Paper, Sepia, Mint, Sky, Rose, Dark, OLED, or follow the system. The colours come from `Palette.kt`. The bundled Libron font is reused.

The files of the built-in fonts do not come with that CSS. In Chromium no service worker answers the requests of a `blob:` document, so without a network a section could not get them. The reader's frame can: `faces.ts` gets the files when a book opens, and `shim.ts` puts their addresses in memory into the head of every section. They are kept out of the CSS because the engine keys page counts on it, and these addresses are new each time.

Besides Android's Serif, Sans and Mono a book can have Literata, Inter, Manrope or JetBrains Mono (`public/fonts`, made from the app's own files by `scripts/fonts.py`, together 350 kB), or a font of the user's own. Those files are checked by the browser's font loader, kept in the `fonts` store of IndexedDB and never sent anywhere. The name of a file says which face it is (`fonts.ts`), so regular, bold and italic files become one font. The book gets them as `blob:` addresses under a fixed name. Disconnecting removes them; changing the repository does not. A font that this browser does not have falls back to Serif.

"Reading" in the settings has the same controls for all books, with a sample (`ReadingSettings`). Presets can be saved here too; those of Android are only shown. Brightness is a dark layer, as a page cannot reach the light of the screen. How many taps open the tools is not taken over: a double click selects a word in browsers.

Synced reader settings (`reader.font_size_percent`, `reader.line_height`, `reader.theme` and the rest of the portable list) are the starting values. Changes made on the web stay in this browser. A large monitor and a phone rarely want the same margins, and this avoids writing `settings`.

On wide windows the engine shows two columns. The user can choose always one. A book can have a style of its own (size, line height, font, side margins), which like the rest stays in this browser.

The left and right margins are in pixels, like the top and bottom ones, and can go down to nothing. Android has a percentage, and its page leaves at least 7% free beside that. The web app keeps to it until a margin is chosen here; `side-margins` of the paginator then has the exact space. Neither takes more than a quarter of the page, and two columns keep at least 24 pixels between them.

PDF pages take the colours of the theme too. pdf.js does that with a canvas filter, which WebKit does not have, so `recolor.ts` gets the same colours there by blending. Shades between black and white come out a little lighter than in other browsers.

The screen follows `ReaderScreen.kt`. The page fills the window. Small signs lie in its top and bottom margins, whose heights are Android's settings: session minutes, clock with the sync state and time left above; page, tools and percent below. They come with a tap in the middle and go after seven seconds, so showing them never moves the text. The keyboard and screen readers find them at any time.

The tools are a panel at the bottom: contents, search, bookmarks, style, read aloud, and under "More" notes, progress, sync and full screen. The page stays in sight above it, so a change of style shows at once. On wide landscape windows the notes are beside the book. After twelve hours away, a card says where the reader was.

All of these use the colours of the page. Not taken over from Android: words of the chapter, translation, quote cards, page thumbnails, the reading journal (only shown), volume keys and the measured reading pace. The time left is the engine's fixed estimate.

### 7.4 Input

| Action | Keyboard | Mouse and touch |
| --- | --- | --- |
| Next, previous page | → ← ↓ ↑ Space Shift+Space PageDown PageUp | Click the left or right third, swipe, wheel |
| Show the signs, then the tools | `S` | Click the middle, and once more |
| Contents, search | `T`, `/` or Ctrl+F | Tools |
| Bookmark | `B` | Tools |
| Highlight selection | `H`, or `1`–`4` for a colour | Popup by the selection |
| Add note | `N` | Popup |
| Full screen, close | `F`, Esc | Tools |

Key presses inside a book section do not reach the app window. `input.ts` attaches listeners to each section document as it loads. The single-character keys can be turned off. `B` sets a bookmark. With text selected, `H` highlights it in the last colour, `1` to `4` in a certain one, and `N` adds a note.

### 7.5 Highlights

| Vayana type | Drawn as | Colours |
| --- | --- | --- |
| `HIGHLIGHT`, `NOTE`, `BOOKMARK` | highlight | yellow `#F6C453`, green `#7BAE7F`, blue `#5B8DEF`, pink `#D77FA1` |
| `UNDERLINE` | underline | same |
| `UNDERLINE` with colour `popular` | popular quote | `#6366F1`, read-only |

- Saved fields: `locator` (CFI), `selectedText`, `chapterTitle`, `chapterHref`, `readerNote`, `reviewQuestion`.
- Overlapping highlights of one kind join into one, with the rules of Android's `createAnnotation`. `host.ts` works out the joined range, because the engine's `mergeRanges` never finds an overlap.
- The engine stops drawing at a mark whose place does not exist in this copy, and leaves out all that follow. `host.ts` keeps such marks from it.
- PDF highlights point into pdf.js's text layer. They match only while both clients use the same pdf.js, which the shared copy guarantees.
- If a highlight cannot be placed, the reader's list of notes says "not found in this copy". Never delete it.
- A deletion waits in the outbox for twelve seconds and can be undone for ten. After that it is final, as on the other devices.
- The notebook shows highlights by book, with search, colour filter, and copy or export as Markdown.

### 7.6 Reading time

A session has `startedAt`, `endedAt`, `durationSeconds`, `activeIntervals`, `bookFileHash`, `deviceName` and optional pages.

- The rules are those of the Kindle companion (`readingtime.lua`). Only page turns count: a book that is opened and left adds nothing.
- A gap of more than two minutes between turns counts as one typical page: the median of the last eight page times, or 30 seconds before there are any. A turn within two seconds of opening is only the page settling.
- Time stops when the book is closed, the tab is hidden, the window loses the focus or the sync window is open. Each adds at most one typical page. It starts again on coming back, and counts from there to the next turn.
- Reading aloud, which the Kindle does not have, counts all the time it speaks.
- `activeIntervals` is `start:end,start:end` in milliseconds: ordered, not overlapping, inside the session.
- `durationSeconds` must equal the sum of the intervals in whole seconds, with a minimum of 1. Android rejects the session otherwise.
- A session keeps its id while it grows. Start a new one after a break of 30 minutes. (The Kindle starts one after every pause.)
- Two tabs never count the same moment, because only one can have the focus. No lock is needed.
- A clock that was set back ends the session.
- A book counts as started after five minutes of reading. The finish threshold comes from `library.finished_percent` (98 by default).

## 8. Library

### 8.1 Screens

1. **Desk:** like the app's: today's reading with the last seven days, the books being read with one main action each, Read next or suggestions, recently added.
2. **Books:** cover grid or list; search over title, author, series and tags; filters for status, shelf, tag and format; sorting. Books are added to the page 100 at a time as the user nears the end. `content-visibility` was tried and removed: in WebKit it made scrolling two to four times slower and covers did not load.
3. **Book:** cover, details, progress, status, rating, shelves, sessions, highlights, Read, Keep offline.
4. **Notes:** the books with notes, and the notes of one of them. **Statistics**, **Shelves**, **Words**, **Recently deleted**.
5. **Settings:** a list of groups: connection, language, dictionary, storage, sync log, about (the maker, links, and the commit of the build).

The layout follows the window as the app's follows the screen (`Sizes` in `library.tsx`):

| Window | Menu | Pages |
|---|---|---|
| under 600 px wide | bar at the bottom: Desk, Books, Notes, Stats. Settings is at the top, Shelves and Recently deleted are with the books | one at a time, with Back |
| from 600 px | rail at the side with all seven | Settings beside its list from 776 px, notes from 840 px, the Desk in two columns from 936 px when wider than high |
| from 1024 px, wider than high | the same rail | a book beside the list of books, at first the one read last, unless `appearance.landscape_two_column_layout` is off |

The app puts a book beside the list from 840 dp. Here that would leave too little for either. Of two pages side by side, the one in the address has the `h1` and the focus.

At the top of every page are the time of the last sync, which `localStorage` keeps, and a button to sync now.

The parts are Material 3's, in the colours of the app's scheme, all in `style.css` and `parts.tsx`: filled and tonal buttons that square off while pressed, chips with a tick, connected buttons (`Chips joined`) for a few short choices, switches for what takes effect at once and checkboxes for what belongs to a form or a list, outlined fields with the label in the line, a search bar, thick sliders, wavy progress for the few numbers that matter most (`Progress wavy`), and a floating button for adding books. The colour themes (`data-color` in `style.css`, chosen in the settings) are only on the web, since the app takes the colours of the phone's wallpaper; each keeps the lightness of the teal scheme, in light and in dark. State layers replace ripples, and nothing moves with reduced motion.

The icon of the installed app comes in the same seven colours (`vayana.icon`, chosen apart from the colour of the screens). Each has its own manifest in `public/manifests/` and pictures in `public/app-icons/` (many Apache hosts keep `/icons/` for themselves), drawn by `scripts/icons.mjs`, all with one `id`, so they are one app. `theme.ts` points `index.html` at the chosen one. Chrome 144 and later offer the new icon to an app that is already installed when its address changes; iOS keeps the one it was added with.

The letters of the app (`vayana.font`), their size, the words of the menu and the form of dates are chosen under "Appearance" and stay in this browser. Dates start as they are on Android; the letters start as those of the device.

Cards and rows are only drawn near the screen (`content-visibility` in `style.css`), as a library can have thousands. That cuts them off at their edges, so whatever has to reach over them, such as a cover on its way in, takes it off for that long.

Motion follows Material 3 and Android's `MotionExtensions.kt`. `ui/motion.css` has the timing and all that styles can do; `ui/motion.ts` moves the new screen in (to the side of its tab, deeper, or back out), lets the cover of a book travel between a list and its page, and shows a picture of a closed dialog leaving: the dialog itself is gone at once. The new screen can be used at once: nothing waits for a movement. Animations are Full, Reduced (fades only) or Off, kept in this browser (`vayana.motion`); until one is chosen, `prefers-reduced-motion` decides.

Selecting several books allows bulk shelf, tag, status and delete. A bulk action is one commit.

The address holds the page, such as `#/books`, `#/book/<syncId>` or `#/read/<syncId>`, but never a title or a search. Going back from a book returns to it in the list. The sort order and the choice of list or grid are kept in `localStorage`, and removed on disconnect. Descriptions are shown as plain text, without their HTML.

Status labels follow `Book.kt` (`hasStartedReading`, `isFinishedNow`, `isBeingReread`, `isCurrentlyReading`). Port them with the same tests, so a book is not "Reading" on one device and "Unread" on another.

### 8.2 Adding a book

1. Accept EPUB and PDF up to 60 MiB, by file picker or drop.
2. Hash the file with SHA-256. If a live book has that `fileHash`, it is a duplicate; open it instead.
3. Read title, author, series, description, tags and cover, following `EpubParser.kt`. The user can correct them.
4. Encrypt the file and cover with new asset ids, and upload them with `POST /git/blobs`. No commit names them yet, so no device sees them, and stopping here leaves nothing behind.
5. Put the new book in the outbox with the names GitHub gave the files. Then in **one commit**: both assets, the new `books` record, and the manifest. Either the book is there with its file, or nothing changed.

GitHub clears away uploaded files that no commit names, and does not say when. A book or cover that was uploaded more than seven days ago is therefore uploaded once more if its files are still in the browser, or else given up, and the user is told to add it again. Otherwise it could make every later sync fail.

If another device added the same file in the meantime, the web app adds nothing, and what was done with the book counts for the one that is there. If a phone adds it before it syncs, Android joins the two under the record it has (`mergeCloudBookLocked`).

The new record needs `fileHash` equal to `fileAsset.sha256`, and positive `createdAt` and `updatedAt`. Fields without a value are left out, which every client reads as null. A test checks that it has no field that Android's own exporter does not write, and `WebGoldenLibraryTest.kt` that Android reads it as meant.

A password-protected PDF is added without a cover and named after its file, as on Android. The reader asks for the password.

Uploads must be base64. It is made in small pieces, so that the browser can keep them outside the memory of the page, but the file and its encrypted copy are both in memory: about 120 MB for the largest book. Test this on phones and lower the limit there if needed.

A book read outside the app has no file: its `fileHash` is its format and a random id, such as `physical:<uuid>`. Pages, dates and the loan are one change, because they depend on each other: the last page finishes the book, and taking the finish date away puts it back at the start. The later change wins, as on Android.

### 8.3 Deleting and restoring

- **Delete:** a `book` tombstone, plus `isDeleted` and `deletionUpdatedAt` on the record. The file stays in the repository.
- A deletion that was not sent yet and is taken back never reaches GitHub.
- **Recently deleted** lists books with `isDeleted` and no `book_purge` tombstone. The days left come from the shared setting `library.recently_deleted_retention`; without one, Android keeps them.
- **Restore:** remove that tombstone, clear `isDeleted`, and set a newer `deletionUpdatedAt`. Other devices compare the deletion times.
- Books mirrored from Home Library (`source: home_library`) have a read-only catalogue. Edit them in Home Library.

## 9. Offline, performance, accessibility, language

**Offline.** The service worker caches only the app's own files. Library data and kept books come from local storage. All edits work offline and wait in the outbox. A new version activates after the user closes the book or accepts "Update".

**Targets**, to be measured in phase 1 on a library of 2,000 books:

| Measure | Target |
| --- | --- |
| Library visible from local data | under 1 s |
| Check for changes when there are none | one request |
| Open a kept 5 MB EPUB | under 2 s |
| App code without the reader | under 150 KB compressed |

pdf.js, its worker, character maps and fonts are about 5 MB before compression. Load them only when a PDF is opened.

**Accessibility.** WCAG 2.2 AA: full keyboard use, visible focus, labelled controls, highlight colours also named in text, and reduced motion respected. Book text stays in the page for screen readers.

**Language.** English first, with the text of all screens in `src/text.ts` from the start. Errors from GitHub, decryption and snapshots keep their text with the error, in English. `scripts/import-translations.ts` takes the texts that Android has in the same words from `core/resources`, in eight languages. `src/language.ts` puts them over the English ones when the user chooses a language.

## 10. Testing

| Level | What it proves |
| --- | --- |
| Unit | Envelope, zip, overlay, each patch function, session arithmetic, status rules |
| Property | Applying a patch twice equals applying it once; unrelated records never change; unknown fields survive |
| Cross-client | Files written by the web app are accepted by the Kotlin parsers and by the Kindle Lua modules, and the reverse |
| Fake GitHub | A local server with races, 401, 403, 409, 422, 429, timeouts after success, missing slices |
| Browser | Open, turn, select, highlight, search, resume, hostile book, on three engines |
| Real devices | A throwaway repository with the web app, an Android phone and, if available, a Kindle |

The Kindle tests already run Lua inside Node (`node kindle/tests/run.cjs`), so they can check web output without an Android SDK. The Kotlin side needs a small JVM test in `core/backup` that reads fixtures from `web/tests/golden`.

Never develop against a real library. Use a separate private repository with made-up books.

## 11. Risks

| Risk | Effect | Response |
| --- | --- | --- |
| A bug publishes damaged data | Every device takes it in | Patch-only writes, the unchanged-records check, one write type enabled at a time. Every publish is a commit, so the repository can be put back; devices that already synced may still need care |
| Script in a book reaches the token | Repository exposed | Three layers in 4.4, a permanent hostile-book test, single-repository token |
| A compromised host or dependency | Same | Own origin, one runtime dependency, locked versions, visible build commit |
| Safari iframe and selection behaviour | Reader or highlights unreliable | Test in phase 0, before building on it |
| Site data cleared before sync | Unsent changes lost | Visible state, prompt publishing, persistent storage, install advice |
| Catalogue edit lost to a phone that kept reading | Title or tags revert | Detect and offer again; later, a separate timestamp in Android |
| Android format changes | Web app misreads data | Version check, unknown fields kept, golden fixtures in the same repository |
| Large books on phones | Tab runs out of memory | Size limits per device class |
| Repository grows with each progress commit | Slower clones, nearer GitHub's 10 GB guidance | 60-second pacing; Android already prunes current files, but not history |

## 12. Decisions

Proposed here, and open to change:

| # | Decision | Alternative |
| --- | --- | --- |
| 1 | No server | A small service for GitHub sign-in; adds cost and a party to trust |
| 2 | Token locked again on every reload, by default | Stay unlocked; more convenient, weaker |
| 3 | Reader settings stay local to the browser | Sync them; needs per-device settings to avoid fights |
| 4 | No permanent deletion on the web | Add it after the rest has proved stable |
| 5 | Preact and Vite | Plain modules without a build; harder to keep tidy at this size |

Needed from the owner before the first public release, but not before work starts:

- Which domain and host to use.
- Whether to release publicly or keep it for self-hosting at first.
- Whether the Android app should gain a separate catalogue timestamp.

## 13. Sources

Code: `core/backup` (snapshot format), `core/sync` (GitHub and encryption), `core/database/.../repository` (merge rules), `feature/library/.../LibraryViewModel.kt` (full sync), `reader/engine-web` (reader), `kindle/vayana.koplugin` (`protocol.lua`, `github.lua`, `highlights.lua`, `readingtime.lua`).

External:

- [GitHub REST rate limits](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api) and [best practices](https://docs.github.com/en/rest/using-the-rest-api/best-practices-for-using-the-rest-api)
- [GitHub blobs](https://docs.github.com/en/rest/git/blobs) and [repository limits](https://docs.github.com/en/repositories/creating-and-managing-repositories/repository-limits)
- [GitHub OAuth flows](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps)
- [Browser storage limits](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria)
- [`frame-ancestors` and meta tags](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/frame-ancestors)
