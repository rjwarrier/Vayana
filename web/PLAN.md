# Vayana Web: implementation plan

Read [DESIGN.md](DESIGN.md) first. Section numbers below refer to it.

## Where things stand

*Updated 27 December 2026, at commit `f37786ac` on the branch `web-version`.*

Phases 0 to 5 are built, except the browser survey (0.8) and the memory limits on phones (5.5). With a phone and a real GitHub repository, only reading the library and syncing the position, reading time and status have been tried (see the exit check of phase 2), so a normal build only reads. Phase 6 is built too; it came after the commit named above, and was tested in Chromium only.

**Tests at that commit.** All 88 unit tests, the Kindle tests and the 73 browser tests in Chromium pass. A full run in Firefox and WebKit has not finished: an earlier one was cut off partway. Run both again before relying on this commit (`npm run test:browser`).

**Next: the first check on real devices.** It covers the exit checks of phases 1 and 2. Work can stop after any step; tick each one when it is done.

Set up:

- [x] **A1.** A new private GitHub repository, only for testing.
- [x] **A2.** A fine-grained token for that repository only, with Contents set to Read and write.
- [ ] **A3.** A spare phone or an emulator with a fresh Vayana install. Not an everyday phone: its real library would be synced into the test repository.
- [ ] **A4.** On it, set up sync with that repository, add two EPUBs and a PDF that are not private, make one highlight, and run a full sync.
- [ ] **A5.** Export the setup file (Settings › GitHub sync › Transfer sync setup) and copy it to the computer, outside this repository.

Reading only:

- [ ] **B1.** In `web/`, run `npm run build` and `npm run preview`, open the address it prints, and connect with the setup file.
- [ ] **B2.** A book opens at the phone's page, with the highlight on the same words.
- [ ] **B3.** The commit list on GitHub shows nothing from the web app.

Sending the position, reading time and status:

- [ ] **C1.** Build again with `VITE_SEND` set to `position,session,status` ([README.md](README.md) has the command), restart the preview and reload the page.
- [ ] **C2.** Read on the web, then sync the phone. It opens at that page.
- [ ] **C3.** Read on the phone and sync. The web app offers that page.
- [ ] **C4.** Read on both while offline, then reconnect. The later place wins, and each session counts once.
- [ ] **C5.** Run a full sync on the phone. No book, highlight, shelf or session is missing.

After that come the exit checks of phases 3, 4 and 5, in that order.

**Waiting on another branch.** `claude/great-spence-cdf27c` (commit `07962d21`) fixes two reader engine faults for Android: overlapping highlights that never join, and one misplaced highlight that hides those after it. It is not reviewed, not tried on a device and not merged.

**On another computer.** Clone the repository, switch to `web-version`, and run `npm ci` and `npm test` in `web/`. The browser tests also need `npx playwright install`. The token, the passphrase and the setup file are not in this repository, and must never be: bring them over privately.

## How the work is ordered

The app can only read until phase 2. Each later phase enables one more kind of write, and only after the previous kind has passed on real devices. Each phase ends with something usable, so work can stop after any of them.

| Phase | Result | Writes to GitHub | Size |
| --- | --- | --- | --- |
| 0 | Reader and formats proven in three browsers | None | M |
| 1 | Connect, browse, read, offline | None | L |
| 2 | Position, status and reading time sync | `readingProgress`, `readingSessions` | L |
| 3 | Highlights, notes, bookmarks | `annotations`, `tombstones` | M |
| 4 | Library management | `books`, `shelves`, `shelfMemberships` | L |
| 5 | Add books | `assets`, `books` | M |
| 6 | Statistics, words, read aloud, languages | `vocabularyCards`, `wordLookupCounters` | M each |

Sizes compare the phases with each other. They are not time estimates.

**Smallest useful version:** phases 0 to 2. Read any synced book in a browser and carry the position between devices.

## Rules for every phase

- Use a throwaway private repository with made-up books. Never a real library.
- No token, passphrase or real setup file in the repository, tests, logs or screenshots.
- Each new write type sits behind a build flag until its device check passes.
- Do not edit `reader/engine-web` for the web. If a change is unavoidable, record it in `VENDORED.md` and run the existing reader tests.
- Run `npm test` in `web/` and `node kindle/tests/run.cjs` before finishing a task.

---

## Phase 0: foundation and proof

Goal: remove the largest unknowns before building screens.

- [x] **0.1 Project skeleton.** Vite, TypeScript strict, Preact, `node --test`, Playwright. `web/.gitignore` covers `node_modules` and `dist`.
  *Done when* `npm run build` and `npm test` pass on a clean checkout.
- [x] **0.2 Engine copy.** `scripts/copy-reader.mjs` copies the engine assets into the build.
  *Done when* a test confirms the copies are identical to the originals.
- [x] **0.3 Shim and `reader.html`.** `AndroidBridge` stand-in (7.1), typed calls and events (7.2).
  *Done when* the repository's sample EPUB (`baselineprofile/src/main/assets/profile-sample.epub`) opens, turns pages and resumes at a given CFI.
- [x] **0.4 Book isolation.** Header policy, section policy, removal of active content (4.4).
  *Done when* the hostile EPUB runs nothing in all three browsers, and the unprotected control run does. Probes: inline script, `onerror`, third-party script, the app's own script file, SVG script, `javascript:` link, remote image, missing `<head>`.
- [x] **0.5 Envelope and slices.** Encrypt, decrypt, zip and unzip with limits.
  *Done when* it opens the output of `GenerateCryptoFixtures.java`, that Java code or the Kindle's `crypto.lua` opens web output, and tampered, truncated and oversized files are refused.
- [x] **0.6 Snapshot parsing and overlay.** Paths, versions, all slices, the clocks for progress.
  *Done when* overlay results equal those of `protocol.lua` on shared fixtures.
- [x] **0.7 Golden fixtures.** One small library exported by the Android code: books of each type, highlights, popular quotes, shelves, sessions, tombstones, an unknown field and an unknown slice.
  *Done when* the fixture is committed under `web/tests/golden`, along with how to regenerate it.
- [ ] **0.8 Browser survey.** Firefox, Safari on Mac and iPhone, Chrome on Android: open, turn, select, highlight, PDF, a 60 MiB book.
  *Done when* the results table is added to DESIGN.md section 1.
  *So far:* desktop Chromium, Firefox and WebKit pass. Still needed: Safari on a Mac and an iPhone, and Chrome on Android. On a phone, also measure start-up and scrolling with 2,000 books (task 1.5).

**Decision point.** If Safari cannot select text or turn pages reliably, choose between fixing the engine and supporting Safari as read-only. This was meant to come before task 1.6, but 1.6 and 1.7 were built first, so the question is still open: a poor result on Safari may mean changes to the reader screen.

**Needs:** 0.7 needs a Gradle run, so an Android SDK path. 0.8 needs an Apple device or a hosted browser service.

## Phase 1: connect, browse, read

Goal: a read-only Vayana that works offline.

- [x] **1.1 GitHub client.** Raw reads at a commit, ETags, `no-store`, limits, clear errors for 401, 403, 404, 429 and offline.
  *Done when* the fake GitHub server passes each case, and an unchanged library costs one request.
- [x] **1.2 Connect and unlock.** Setup file, manual entry, device name check, lock, keep unlocked, disconnect (4.2, 4.3).
  *Done when* a wrong passphrase, expired token, missing repository, public repository and empty repository each give a specific message. The public case must warn that titles and notes are visible to anyone.
- [x] **1.3 Local store.** IndexedDB schema with versioning, downloaded files, library rebuilt from the saved slices. IndexedDB holds the files as well, not OPFS: DESIGN.md section 5 says why.
  *Done when* deleting the database and syncing again restores the same library.
- [x] **1.4 Pull.** Consistent reads at one commit, cached slices, Web Lock across tabs (6.3).
  *Done when* a failed slice leaves the previous library on screen, and two tabs do not both sync.
- [x] **1.5 Library screens.** Home, Books, Book, Shelves, Notebook (read-only), search, filters, sorting, lazy covers.
  *Done when* 2,000 made-up books scroll smoothly, and status labels match the ported `Book.kt` tests. Includes checking for changes on returning to the tab, on coming online and every five minutes (6.3).
  *Result:* on a desktop PC, the list of 2,000 books opens in 0.07 to 0.2 s, a search takes under 0.05 s, and a typical frame takes 17 to 32 ms while jumping 1,000 pixels at a time. The slowest single frames took 0.1 to 0.3 s. Not yet measured on a phone: see 0.8.
- [x] **1.6 Reader screen.** Contents, themes, font size, margins, columns, in-book search, footnotes, existing highlights shown, keyboard and touch input.
  *Done when* a book resumes at the position saved by Android, and a highlight made on Android appears on the same words.
  *Result:* both hold in the three desktop engines, for positions written by hand as Android writes them. Not yet checked with a library synced from a phone. The place read here stays in this browser until phase 2, and is only kept once the user turns a page: opening a book is no reading. TXT, MOBI, AZW3 and FB2 cannot be opened yet.
- [x] **1.7 PDF.** Page layout, theme colours, password prompt, loaded only when needed.
  *Done when* a 300-page PDF opens without loading the whole file into the page.
  *Result:* pdf.js read 6 of 30 MB to open a 300-page sample at page 150. A PDF that keeps all its pages in one flat list, with their contents in between, is still read whole, because pdf.js visits every page before the one it looks for. In both cases the file is first downloaded and decrypted as a whole.
- [x] **1.8 Offline and install.** Service worker, manifest, Keep offline, storage display, update prompt.
  *Done when* a kept book opens with the network off after a restart.
  *Result:* holds in the three desktop engines, for an EPUB and a PDF. Every book that is opened is kept as well. The code for PDF pages (5 MB) is only kept once there is a PDF. A new version waits until every tab is closed or the user chooses “Update now”.
- [x] **1.9 Accessibility pass.** Keyboard only, screen reader names, contrast, reduced motion.
  *Result:* a test checks names, heading order, target size, contrast and overflow on every screen, light and dark, at 1000 and 320 pixels, and walks from the library into a book with only the keyboard. Nobody has listened to it with a real screen reader yet.

**Exit check.** Use it read-only against the throwaway repository. The commit list must show no commit made by the web app. *Not done yet.*

## Phase 2: position, status, time

Goal: the first writes, limited to the files the Kindle already writes.

**Switched off by default.** A build sends nothing unless `VITE_SEND` names the kinds of changes (`position`, `session`, `status`, or `all`). Until the exit check below has passed, use such a build only with the throwaway repository.

- [x] **2.0 Token for writing.** The connect screen asks for a read-only token until now. Ask for Read and write, and let a connected browser replace its token, because disconnecting would lose unsent changes.
  *Done when* an expired token can be replaced without losing anything stored.
- [x] **2.1 Outbox.** Durable entries, replay over fresh documents, removal only when confirmed.
  *Done when* closing the browser at any step loses nothing and sends nothing twice.
  *Result:* tested by closing the tab while GitHub cannot be reached. A tab closed in the same instant as a page turn can lose that one turn.
- [x] **2.2 Publisher.** Patch, unchanged-records check, single commit, retry after a race, unknown result after a timeout (6.4).
  *Done when* these pass on the fake server: branch moved once, moved three times, timeout after success, timeout before success, token revoked midway.
- [x] **2.3 Position patch.** One `readingProgress` entry, all others kept.
  *Done when* output matches `protocol.lua`'s `progressDocument` in meaning, and an older position never replaces a newer one.
- [x] **2.4 Newer position elsewhere.** Offer to jump, with device name and time.
  *Result:* the entry with the position does not say which device wrote it. The name comes from a reading session that ended at the same time, and is left out when there is none.
- [x] **2.5 Reading sessions.** Visibility, focus and idle rules, interval encoding (7.6).
  *Done when* the Kotlin interval rules accept generated sessions, including sleep, clock change and a tab left open overnight.
- [x] **2.6 Status.** Reading, Paused, Did not finish, Not reading, Finished, restart.
- [x] **2.7 Sync state.** Synced, waiting, offline, failed, with a readable log and no secrets in it.
- [x] **2.8 Kotlin check.** A JVM test that reads web output from `web/tests/golden`. It is `WebGoldenLibraryTest` in `core/sync`, which already had the sample library.

**Exit check on devices.** *Partly done.* On 2026-12-27 the user confirmed that the reading position syncs both ways between the web app and an Android phone (steps 1 and 2), with a build that sent only `position`. The user chose to do this with their own library. Of reading time and status, sent by a later build, the user said that it "seems to be working". Steps 3 to 5 are still open.

1. Read on the web; the phone opens at that page.
2. Read on the phone; the web offers that page.
3. Read on both while offline, then reconnect in either order. The later reading wins, and both sessions are counted once.
4. Run a full sync on the phone afterwards. No book, highlight, shelf or session is lost.
5. Repeat step 1 with a Kindle, if available.

## Phase 3: highlights

**Switched off by default**, like phase 2: `VITE_SEND` names it `annotation`.

- [x] **3.1 Create.** Selection popup, four colours, underline, note, bookmark, joining overlaps.
  *Result:* the engine's `mergeRanges` never finds an overlap, because it compares the ends of the ranges the wrong way round. The web app joins highlights itself. Android still uses the engine's, so highlights do not join there: see the follow-ups. A bookmark counts as "on this page" only at the very same place, so one made with another text size does not light up the button.
- [x] **3.2 Edit and delete.** Colour, note, review question; delete writes the record and the tombstone (6.6). Undo for a few seconds.
  *Result:* a deletion can be taken back for ten seconds and is not sent before that, because a deletion that other devices know of is final.
- [x] **3.3 Annotation patch.** Port the rules of `highlights.lua` `H.publish`.
  *Done when* the web and Lua versions give the same result on shared cases, including edits to a highlight deleted elsewhere.
  *Result:* the same in all 56 combinations of an older, newer or missing record and tombstone.
- [x] **3.4 Notebook.** Search, colour and book filters, Markdown copy and export, "not found in this copy".
  *Result:* the reader's own list of notes says which ones this copy does not have, as only an open book can tell. It does not say so for a PDF.
- [x] **3.5 PDF highlights.**

**Exit check on devices.** *Not done yet.* Highlight on each device and compare the exact words, including text with bionic reading on, text crossing a page, Malayalam or Tamil text, and a PDF. Delete on one device while editing on another; the deletion stands.

## Phase 4: library management

One task per kind of write, in this order. **Switched off by default**, with these names in `VITE_SEND`: `readNext`, `shelf`, `shelfBook`, `rating`, `detail`, `deletion`.

- [x] **4.1 Read next.** Goes to `readingProgress`, which phase 2 already proved. Respect the 50-book limit.
  *Result:* add and remove. The limit is the one set on Android (10 unless changed, 50 at most). Pinning and changing the order came later: such a change says the whole place of a book (`place`, `pinned`), as Android stores it. Adding a book asks first when the series being read has a next one.
- [x] **4.2 Shelves.** Create, rename, delete, add and remove books.
- [x] **4.3 Rating, title, author, series, description, tags.** The first writes to `books`; keep the `readingProgress` pointer. Do rating first: it is one field with its own clock (6.5).
  *Done when* the unchanged-records check covers a library with every record type.
  *Result:* each field is a change of its own, with the value the user saw. If the library still has that value, the edit is applied even if the book was read elsewhere since. If somebody changed the same field, the later one wins.
- [x] **4.4 Reverted edit notice.** Detect and offer to apply again.
- [x] **4.5 Delete and restore.** Recently deleted, with the days left before Android removes the book.
- [x] **4.6 Several books at once.** One commit per action, with a confirmation that states the number of books.
  *Result:* shelves, tags, status and deletion. Only books that the current search and filters show are changed.

**Exit check on devices.** *Not done yet.* For each: change on the web, sync the phone, change on the phone, sync the web. Then make both changes offline and reconnect in both orders. Include a book the phone has downloaded and one it has not, because Android merges those two cases differently.

## Phase 5: adding books

**Switched off by default**, with these names in `VITE_SEND`: `book`, `cover`, `offline`.

- [x] **5.1 Import.** Picker and drop, hashing, duplicate check, details from the file, editable before saving.
  *Done when* details match those from `EpubParser.kt` on a set of varied EPUBs.
  *Result:* ten package documents and fifteen PDFs in `tests/golden/details.json` give the same details in the web app and in Android's own code (`WebBookDetailsTest.kt`). Several files can be chosen at once; each is checked and added in turn.
- [x] **5.2 Upload.** File, cover, record and manifest in one commit; progress and cancel; safe retry.
  *Done when* stopping at any point leaves either a complete book or no change.
  *Result:* the files are uploaded first, and the commit that names them waits in the outbox like any other change. Cancelling, leaving the page, a failed upload and a lost answer to the commit are tested. On a desktop PC a book of 58 MB was read, encrypted and sent to a local test server in about 6 seconds.
- [x] **5.3 Covers.** Replace a cover; limit 5 MiB.
  *Result:* a larger image, or one of a rare kind, is drawn again as a JPEG of at most 1600 pixels high.
- [x] **5.4 Physical books and audiobooks.** Add and edit, pages, dates, loan return.
  *Result:* a printed book, an audiobook or an ebook read elsewhere. Its kind cannot be changed later, and reading sessions for it cannot be entered; Android can do both.
- [ ] **5.5 Limits on phones.** Measure memory and set a lower limit if needed.
  *Not done:* it needs a phone. Until then the limit is 60 MiB everywhere.

**Exit check on devices.** *Not done yet.* Add an EPUB and a PDF on the web, download both on Android, read, and sync back. Import the same file on the phone before syncing; the result is one book, not two.

## Phase 6: extras

Independent tasks. Do only those that are wanted.

- [x] **6.1 Statistics.** Days, streaks, goals, yearly books. Compare totals with Android.
  *Result:* the rules of `StatisticsViewModel.kt`, `PeriodStats.kt` and `YearInBooks.kt`, tested with the cases of their Kotlin tests. Totals of a real library have not been compared yet. The page has its own place in the menu. A daily goal of 0 now means no goal, and Kelvi time counts towards the day only if that is chosen, as on Android. Not included: tags, authors, series, looked-up words, highlights to revisit, the year review to share, and storage. Tested in Chromium only.
- [x] **6.2 Words.** Review cards using the same schedule as `VocabularySchedule.kt`.
  *Result:* five words at a time, reached from the Desk, tested with Android's schedule cases. `WebGoldenLibraryTest.kt` reads a reviewed and a new card. Behind the kind `word`. Added on 2026-12-27: "I know this word", deleting, export for Anki and as Markdown, and the list of looked-up words with their counts (kind `lookup`).
- [x] **6.3 Dictionary.** Wiktionary; adds one address to `connect-src`, and is off until enabled, because looked-up words leave the browser.
  *Result:* select one word, then Define. The first time it explains what is sent and asks; Settings can turn it off. The parser passes Android's cases. The browser tests use made-up answers. Added on 2026-12-27: Wikipedia, also for a phrase of up to six words. It is asked only when its button is pressed. Added on 2026-12-28: an offline English dictionary (Open English WordNet 2025, CC BY 4.0), downloaded or picked in Settings or while looking up a word. Also since then: several dictionaries at once, English to seven Indian languages, and StarDict files of the user's own. The seven were tried with the published files; WordNet only with a small made-up one. Still to do: try the published WordNet file, and all of it on a phone.
- [x] **6.4 Read aloud.** Browser voices with the engine's sentence marking.
  *Result:* from the selected words or the top of the page, on into the next chapters, with voice and speed. Voices that send the text to their maker are marked "online" and never used unless chosen. Pausing repeats the sentence, because some phones have no real pause. Time is also counted as `listenedSeconds`. Tested with stand-in voices only: **listen to it with real ones**, on a phone too.
- [x] **6.5 Recognised text.** Decrypt synced text for scanned PDFs and serve it at `/ocr/`.
  *Result:* the reader's frame answers `/ocr/` itself, so the decrypted text is only in memory. It is kept encrypted for offline use. Tested with files made by `tests/ocr.ts` in Android's format, **not yet with one that Android wrote**.
- [x] **6.6 Languages.** Import matching translations from `core/resources`.
  *Result:* `scripts/import-translations.ts` imports 205 texts in eight languages, paired by hand. All other texts stay in English, so another language has to be chosen in Settings. A unit test fails when a text changes on one side.
- [x] **6.7 What was left out.** Tags, authors, series and vocabulary growth in the statistics; the year in books, also as a picture in three of Android's six layouts; highlight review; reading time entered by hand for books read outside the app, and deleting it (kind `log`); changing the kind of such a book.
  *Result:* tested with the cases of the Kotlin tests where there are any, in Chromium, and `WebGoldenLibraryTest.kt` reads a look-up and a session entered by hand. **Not yet tried with a phone.** When a highlight comes back is kept in the browser only, as Android does not sync it either.
- [x] **6.8 Desk and layout.** The phone's Desk, the app's tablet layout on wide windows and its phone layout on narrow ones (DESIGN.md 8.1), a button to sync now and the time of the last sync.
  *Result:* 100 browser tests pass in Chromium, with every screen checked for names, contrast and overflow at 1280, 1000 and 320 px. **Not yet tried on a real tablet or phone, or in Firefox and WebKit.** Not included: changing the daily goal or the Desk's cards from the web, the floating bar.
- [x] **6.9 The rest of Android's features.** In the reader: words of the chapter, reading journal, the question at the end of a book, translate, share as a picture, search for a passage, pronunciations, pitch and sleep timer, presets, bolder text, hyphens, warm light, personal pace, previews of PDF pages. In the library: search across books, notes and kept EPUBs, series folders, smart shelves, finish-by dates, reading timer, passages of printed books, Kindle clippings, saving a book as a file, theme.
  *Result:* the rules are tested with the cases of the Kotlin tests where there are any, and each feature in Chromium. Smart shelves, finish-by dates and presets are only shown: making them would mean writing Android's settings to the manifest. **Not yet tried on a phone, with real voices, or in Firefox and WebKit.**

## Phase 7: Only on the web (scoped, not started)

What a computer with a browser can do and the Android app does not. Size: S is about a day of a person's work, M a few days, L more than a week.

| # | Feature | Size | Depends on | Limits |
| --- | --- | --- | --- | --- |
| 7.1 | A list of all keyboard shortcuts on `?`, and shortcuts for the library too | S | – | – |
| 7.2 | Drop EPUB and PDF files anywhere in the window to add them | S | The add page | – |
| 7.3 | Copy a link to a passage or note | S | `#/read/<id>?at=…` exists | Opens only in a browser that is connected to the same library |
| 7.4 | Print notes, or save them as PDF, CSV or JSON | S | The notebook | – |
| 7.5 | Two books, or a book and its notes, in windows side by side | M | Tabs already work next to each other | Reading time may count in only one of them |
| 7.6 | A table of books, to edit many at once | M | Changes of details | Each book is a change of its own to be merged |
| 7.7 | A desk for notes: many books at once, group by tag, drag into an order, write next to them | L | The notebook | The order needs a place in the sync format, or stays in this browser |
| 7.8 | Keep Markdown notes up to date in a folder, such as an Obsidian vault | M | The Markdown export | Chrome and Edge on computers only; the browser may ask again for the folder |
| 7.9 | Translate on the device, with nothing sent | M | The Translate sheet | Chrome on computers only; downloads a model for each language |

---

## Release checklist

- [ ] Host with its own origin and response headers; policy checked on the live site.
- [ ] Unknown paths return 404, not the app page.
- [ ] Hostile-book test passes against the deployed build.
- [ ] Dependency audit clean; versions locked.
- [ ] Build commit shown in About (done); licences for Vayana, Foliate, pdf.js and fonts included.
- [ ] User guide: creating a separate token, unlocking, what is and is not encrypted, removing access.
- [ ] `docs/GITHUB_SYNC_SETUP.md` and `docs/FEATURES.md` mention the web app.
- [ ] A way back: the previous build can be redeployed at once.

## If a bad publish happens

1. Turn off sync on the other devices before they pull.
2. Find the last good commit in the repository's history.
3. Restore `vayana/` from that commit in a new commit. Do not force-push.
4. Devices that already synced keep the bad records if their timestamps are newer. Compare them before turning sync back on.

Practise this once in the throwaway repository during phase 2.

## Optional Android follow-ups

None are required.

- Done: Kindle ratings are carried through `applyPortableReadingProgressSlice` and the progress push (6.5).
- A position read on a Kindle for a book the phone never opened: `patchPortableReadingProgressOnly` compares it with the book's `updatedAt`, so a later title edit hides it. The Kindle and the web app compare it with `lastReadAt` only. Found by reading the code; confirm with a failing test first.
- A chapter that is a bare SVG file stops the reader engine.
- Overlapping highlights never join: `mergeRanges` in `bridge.js` compares the ends of the ranges the wrong way round. Write a failing test first.
- One highlight whose place does not exist in the file keeps the ones after it from being drawn (`renderAnnotations` in `bridge.js`).
- A separate timestamp for catalogue edits, to fix the weakness in 6.5.
- "Vayana Web" recognised in sync history and conflict messages.
- An export option that creates a setup file without the phone's token.
