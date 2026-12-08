# Kindle companion for Vayana

Read the same books on Android Vayana and a Kindle, using the existing private GitHub sync repository: sync before switching devices and resume at the corresponding location. The Android APK cannot run on a Kindle, so the companion is a KOReader plugin. Code lives in `kindle/vayana.koplugin/`; user-facing install and behaviour notes are in `kindle/README.md`.

Target device: Kindle Paperwhite 3 (2015, Wi-Fi), firmware 5.16.2.1.1, jailbroken, running KOReader.

Never put the sync passphrase, GitHub token, sync repository name or any decrypted setup in source, logs, docs or GitHub. Credentials stay on the device (`koreader/settings/vayana-connection.json`, gitignored).

## Current status (0.7.2 preview)

Done and confirmed on the Kindle (with 0.1):

- Native crypto/ZIP self-check (**Check companion**) passes.
- The live Vayana library lists on the Kindle.

Implemented and host-tested, not yet confirmed on the Kindle:

- Focused library: book-card grid/list, Continue Reading, All/Reading/Downloaded filters, title/author search, sorting, paging, cached cover thumbnails.
- Verified book download and offline opening; EPUB CFI and PDF page position mapping.
- Manual and automatic position sync, with conflict prompts and non-forced Git ref updates.
- Active reading-time sessions in Android's existing session format.
- Remembered connection across restarts, plus session lock and permanent forget.
- Configurable device name used as `deviceLabel`.
- Uploads (manual and automatic) are held until Check companion passes for the current self-check version. Sync status and the automatic-sync toggle now say so, and a passing check releases anything queued.

Host checks: `node kindle/tests/run.cjs` (see `kindle/README.md`). All suites pass.

- 0.4.0: cached snapshot slices, inline Git tree uploads, automatic retry on sync races, a 10-minute default upload interval, background cover loading, download progress and cancel, Remove download, cleanup of removed books, background download of books being read, and a startup prompt for Check companion.

- 0.5.0: two-way highlight and note exchange with Android (annotations slice and annotation tombstones), and Goodreads popular highlights shown read-only in EPUBs. Host-tested only; see `kindle/README.md` → Highlights and notes.

## Next steps

1. Deploy the current `vayana.koplugin/` to `koreader/plugins/` and rerun **Check companion** on the Kindle (the extended check also exercises random session IDs).
2. Download and open one EPUB and one PDF from the library; confirm the new screens, download progress and cancel, Remove download, background covers and background download of books being read.
3. Round trip Android → Kindle → Android positions at a chapter boundary, inside a paragraph and with non-ASCII text. Confirm Kindle reading time appears in Android statistics.
4. Exercise offline reading, a failed upload and retry, a concurrent phone sync, a deliberate move backwards, and a reread.
5. Highlights: on one EPUB, make a highlight with a note on each device and sync both ways; edit and delete on each side; confirm Goodreads popular highlights appear on the Kindle with their counts and that a Kindle highlight opens at the right passage on Android (CFI range from crengine). Check a PDF highlight reaches Android.

## Version history

- **0.7.2: Sync optimization.** `sendPosition` checks the book, takes the snapshot, decides on a newer cloud position and publishes in one `job` subprocess; it returns `{newer=book}` or `{timestamp}` only, so the reader no longer JSON-decodes the whole library state (`fetchCurrent` likewise returns just the book). Sync now is one step and asks only when another device is ahead (`askNewerPosition`). Book checksums are cached per binding as `verified={sha256,size,modified}` (`hashVerified`/`rememberVerified`/`checkHash`); opening, automatic uploads and manual sends hash the file only when size or mtime changed, and a freshly decrypted download is recorded as verified. Host-tested; Kindle timing pending.

- **0.7.1: Status bar items.** Vayana → Status bar has Top status bar and Bottom status bar menus listing every item each bar can show: KOReader's own (taken from `ReaderCoptListener:getAltStatusBarMenu()` and the Status bar items list `ReaderFooter:addToMainMenu()` builds, so toggles behave exactly as in KOReader) plus Vayana's three items as checkboxes. Falls back to Vayana's items alone when KOReader's menus are unavailable. Host-tested; Kindle confirmation pending.

- **0.7.0: Sync and library from the reading screen.** A Vayana quick panel (Sync now, Resume cloud position, Sync status, Vayana library) opens from a hold on the top-right page corner, offered once while that corner is free, and from KOReader actions for gestures and QuickMenus. Vayana library and Sync with Vayana sit at the top of the reader's ☰ menu. Sync now sends position, reading time and highlight changes and pulls highlights in one step; when another device is ahead it asks which position wins, and dismissing changes nothing. Host-tested; Kindle confirmation pending.

- **0.6.9: Storage debug pass.** Page-size measurements now live only for the open library screen, with no cache entry per changing storage total or filtered book count. Temporary native title bars and button tables used for measuring are explicitly freed. Host regression checks cover reuse during paging/filtering, refresh on reopening and widget cleanup. Kindle visual confirmation remains pending.

- **0.6.8: Local storage usage.** Library subtitle shows the combined local file size of Vayana's book-download folder and cache, including covers, sync slices, sidecars and partial downloads. Measured once per library opening and reused across page/filter redraws; missing folders count as empty, unreadable folders show Storage unavailable, and symbolic links are not followed. Host-tested; Kindle layout confirmation remains pending.

- **0.6.7: Deep debug pass.** KOReader's `Configurable:saveSettings` writes every option, `copt_status_line` included, into each book's sidecar on close, so the global default reached only never-opened books: Vayana now stores the user's top-bar choice (`top_bar`) and applies it to every Vayana EPUB in `onReaderReady`, and no longer offers the top bar once a choice exists. Wi-Fi off after closing: a background job (prefetch, covers, download-all) that finishes after the closing upload, or an automatic upload that timed out, now gets the Wi-Fi check too. Stopping Download all covers removes partial cover files at once. A clean download-all result closes after 5 seconds; one with failures or a stop waits for a tap.
- **0.6.6: Status bar optimization.** Session and today's time are computed once per page turn (a status epoch bumped in `onPageUpdate`) and at most once a minute otherwise, instead of on every footer/header redraw (each computation copies and sorts the recent page gaps). The sync state is recomputed on each redraw but answers in O(1) when the highlight queue is empty. `scheduleAutoSync`, which runs after anything that changes what waits to upload, now checks the sync text and, only when it changed and sits in the bottom bar, calls the footer's `onRefreshAdditionalContent` (a partial bottom-bar refresh); in the top bar it waits for the next page turn rather than forcing a whole-page CRE redraw.
- **0.6.5: Top bar debug pass.** KOReader's `updatePageInfoOverride` concatenates additional header content with no separator unless the page number or page count is shown, so Vayana's top items now append their own double space in that case. Switching page and scroll mode (`SetViewMode`; scroll mode has no CRE header) now moves top items between the bars, as turning the top bar on or off does.
- **0.6.4: Top status bar.** KOReader's top bar (the CRE "Alt status bar", `status_line` 0) is off by default, so top items fell back to the bottom. **Vayana → Status bar → Show top status bar (EPUB)** does what KOReader's own switch does (sets `configurable.status_line`, sends `SetStatusLine`) and, like its "set as default", saves `copt_status_line` for books opened later. On the first Vayana EPUB with a top item while the bar is off, the companion offers to turn it on once (`top_bar_offered`), only when the bottom-bar offer is not shown that time. PDFs and scroll mode have no top bar.
- **0.6.3: Covers fill in while the library is open; debug pass.** Once the visible page's covers are cached, the library screen fetches the rest of the library's missing covers in batches of 10 (a 2-second pause between them) while it stays open and Wi-Fi is on, with no redraw; closing the screen ends it, and opening the library starts again from the top (failures wait 15 minutes as before). A page with missing covers stops a running fill batch, rewinds the fill to retry that batch and removes its partial files. Debug fixes: the visible-page fetch holds off while Download all covers runs (both wrote the same temporary cover files); Download all keeps its request quietly when Wi-Fi is lost (failures or the cloud check while offline) and continues on reconnect; hitting the 3-hour limit for one run continues 30 seconds later instead of ending with an error.
- **0.6.2: Optimization pass.** The saved `library.json` is decoded once and the same table reused until its modification time or size changes (a sync drops it), so reopening the library after a restart neither re-reads the file nor loses the screen's sort and download memo. Download all books measures free space with `df` at the start, every 10 books and whenever the running estimate gets tight, instead of before every book; the progress file is written at most every 5 seconds instead of after every item.
- **0.6.1: Download all covers or books, on request.** Two manual actions in Connection and checks, nothing automatic. One background subprocess downloads one item at a time, most recently read first, from the cloud's current commit, skipping anything already on the Kindle or changed since the last sync. Books get a confirmation with count, size and free space, a per-book free-space check (twice the book plus 50 MB, from `df -k`), and stop after three failures in a row. Progress is a small file read when the panel opens, so there is no polling redraw. The request is saved: sleep or a restart interrupts it and waking, reconnecting or the next start resumes it; Stop clears it and removes partial files.
- **0.6.0: Finished books, bookmarks and Wi-Fi off.** Marking a Vayana book Finished in KOReader's Book status sends a finish date with the next position upload (Android keeps the earliest finish; the reading-progress slice has no rating, so KOReader's star rating stays on the Kindle). Page bookmarks sync both ways through the highlight queue as `BOOKMARK` records at the page's CFI, placed on the Kindle by page rather than text search, PDFs included. Opt-in **Wi-Fi off after closing a book** turns Wi-Fi off once the closing upload has run and nothing else of Vayana's needs the network.
- **0.5.7: Optimize and debug pass.** Library page flips, filter and sort changes and cover refreshes redraw from the open screen's memo instead of checking every download on flash and re-sorting the library each time; sort keys are computed once per book. The page-turn upload check returns at once when an upload is already scheduled and no longer builds and sorts the queues to see whether they are empty. Turning "Show all bottom bar items at once" off while the bar was hidden now re-lays out the page and saves the bar's mode.
- **0.5.6: Status bar items you can see.** KOReader's bottom bar shows one item at a time by default, and its top bar is off, so the 0.5.2 items were only a page reached by tapping the bar. The first Vayana book that would hide them asks once to show all bottom bar items at once (KOReader's own setting); Vayana → Status bar has the same switch.
- **0.5.5: Home-screen tile and library action.** `kindle/launcher/Vayana.sh` is a Kindle scriptlet beside KOReader's own: tapping the Vayana tile starts KOReader and opens the Vayana library. It writes a timestamped flag that the plugin removes at start-up and honours only when under two minutes old. "Open Vayana library" is also a KOReader action, so it can be assigned to a gesture.
- **0.5.4: Fewer flash writes; quotes with soft hyphens.** Page turns update the companion settings in memory and write them to flash at most every 30 seconds, instead of twice per turn; pausing, closing, sleeping and exiting still write at once. Goodreads quotes copied with soft hyphens or zero-width spaces (from another edition) are searched without them, so they can be placed.
- **0.5.3: Positions land where they were read.** Android Vayana now reopens a book at its saved CFI rather than its percent, so a position from the Kindle (whose percent is by KOReader page, not by Foliate section size) opens on the right page; the percent is only the fallback for a CFI the book cannot resolve, and a KOReader offset past the source text opens at the start of that text. The Kindle steps past pages with no exportable CFI (image pages) instead of refusing to resume.
- **0.5.2: Status bar items.** Session time (top bar by default), today's reading time on this Kindle and sync state (bottom bar) for Vayana books, each movable between top, bottom and off under Vayana → Status bar. They update as the bars redraw, so they add no e-ink refreshes.
- **0.5.1: Reading time counts page turns.** Time counts only between page turns. A reader left open, a book opened and put down, or a woken Kindle adds nothing. A long gap counts as one typical page, and after the last turn at most one typical page counts (the median of recent page times). The once-a-minute checkpoint timer is gone. Opening a book or waking with one open sets the front light to a chosen level (6 by default; Vayana → Reading light). Faster highlight placement and a clear message when Android must be updated before highlights can upload.
- **0.5.0: Highlights.** Two-way sync of highlights, underlines, notes, colours and deletions per book, with a three-way merge against the last synced state, a durable upload queue and placement of incoming passages by full-text search verified against the CFI. Goodreads quotes from the book's quote shard show as read-only underlines. See `kindle/README.md`.
- **0.4.3: Full-screen library and About layout.** The library is a full-screen page that fits as many books per page as the screen holds, with swipe paging. The About panel shows the Vayana mark, a centred title, a two-column status table and a licence footer.
- **0.4.2: About panel.** Version, KOReader and sync status, with QR codes for source, guide and support.
- **0.4.1: debug pass.** A download stopped by sleep or lock no longer leaves uploads and reading time paused; stale partial files are cleaned at start; prefetch window, sync-race detection, interval rescheduling and `_meta.lua` warning fixed. See `kindle/README.md`.
- **0.4.0: lighter sync and download management.** See `kindle/README.md`. Upload frequency dropped from one commit per reading minute to one per 10 minutes by default.
- **0.3.5: reading-flow debug pass.** Opening a cached book checks the latest cloud position when online. Continue Reading returns to the open document without re-rendering. Keep Kindle position accepts the reviewed cloud revision. Network waits are excluded from reading time.
- **0.3.4: book covers.** Up to five covers fetched per visible page, verified, cached as 160×240 PNG thumbnails.
- **0.3.3: remembered connection.** Unlock once; the validated connection is saved atomically and restored at startup.
- **0.3.2: debug pass.** Fixed manual-send queue acknowledgement and loss of independent Android status/read-next fields during progress overlay. Background launch failures and timeouts retry. Locking cancels the worker. Queue identity checks isolate repositories and books.
- **0.3.1: reading sync.** Durable automatic position queue (at most one upload per minute, in a subprocess), active reading sessions with a two-minute idle cutoff, tombstone/reset handling.
- **0.2.1: device name.** Device-local name editor; import never inherits the Android exporter's identity.
- **0.2: library home.** Stripped interface on request: view books, read, sync position. Goodreads and other Android extras are out of scope.
- **0.1: first companion.** Encrypted setup import, TLS-verified GitHub access pinned to a commit, bounded single-entry ZIP parsing, streamed authenticated downloads, CFI/PDF mapping, manual progress publishing. The first on-device self-check failed (`selftest.lua:35`, LuaSocket MIME's second nil result passed to `write`); fixed and covered by a contract test.

## Device setup history

- **Backup.** All USB-visible Kindle files were copied to ignored `build/kindle/backups/2026-12-04-before-jailbreak/` (3,412 files, 450,075,782 bytes, verified). This is a file backup, not a firmware image.
- **Jailbreak.** WinterBreak2 v1.1.0 (`wb2.zip` SHA-256 `9e85970902a1f2af6b4c3243755d80595dd36404b85083f8be8c65a69d04cfdf`) first stopped at the installer's `/var/local` space check. A read-only Store-based diagnostic then showed 31,837 KiB free, enough for the installer; no cleanup was done. The jailbreak was completed through the Store/Mesquito route with WinterBreak v2.1.0 (archive SHA-256 `dc04fff5fcb685834cba9f9e95d4818b473d4100b2d40b8bb7c598ad09eb850d`), and the **JAILBROKEN** marker appeared. Store-cache files overwritten along the way were backed up under ignored `build/kindle/backups/`. No filler files remain; no books or internal files were deleted.
- **KOReader.** Installed through KPM and confirmed to open. EPUB position exchange needs `getEPubCFI` / `getPageEPubCFI`, which stable v2026.07.1 lacks. The official nightly `v2026.07.2-362-g98d22cc_2026-11-29_kindlepw2` (SHA-256 `452f816a35a730566f0cf4a1aeead1423ba1962e81e78540ae1b2a615319f645`) was installed with approval and its files verified. The complete stable install is backed up under ignored `build/kindle/backups/koreader-stable-v2026.07.1/` (1,051 files, 82.71 MiB).
- **Sync setup.** An existing encrypted Android sync-settings export was validated in memory and its token tested. Only the encrypted file was copied to the Kindle (`/mnt/us/vayana-sync-settings.vayana-ghsync`); no plaintext credentials were written. Read-only checks of the live repository confirmed snapshot format 1 / slice version 2, ZIP book slices and successful decryption of an uploaded EPUB.
- **Deployment.** The plugin is deployed to `F:/koreader/plugins/vayana.koplugin/` when the Kindle is mounted over USB. Verified file hashes are recorded in ignored `build/kindle/companion-deployment.json`.

References: [WinterBreak2 guide](https://kindlemodding.org/jailbreaking/WinterBreak2/), [post-jailbreak setup](https://kindlemodding.org/jailbreaking/whats-next/), [KOReader installation](https://kindlemodding.org/jailbreaking/whats-next/getting-koreader/).

## Protocol details to preserve

- `core/backup/.../PortableSnapshotJson.kt`: latest manifest and versioned slices (`CurrentPortableSnapshotSliceVersion = 2`), including the separate reading-progress and community-quote slices. The companion accepts slice versions up to 2; update it if Android raises this.
- `core/backup/.../PortableSnapshot.kt`: book sync ID, original file hash, file asset reference and reading state.
- `core/sync/.../asset/CloudAssetLayout.kt`: `vayana/assets/<prefix>/<prefix>/<asset-id>.bin`.
- `core/sync/.../asset/CloudAssetCipher.kt`: `VAYANAA1` magic, envelope version 1, 16-byte salt, 12-byte nonce, AES-256-GCM with a 128-bit tag and associated data; PBKDF2-HMAC-SHA256 with 210,000 iterations.
- Reproduce asset associated data and setup-transfer encryption from their implementations, not from this summary.
- Kindle writes add a fresh `vayana/snapshot-slices/<timestamp>/` slice and an updated manifest in one commit. They never overwrite the whole snapshot with partial Kindle state, and they preserve unrelated library data, annotations, settings and deletion markers.

## Required verification before calling it done

- Wrong passphrase or tampered data fails without opening or attaching a partial book (covered by cross-language fixtures from `kindle/tests/GenerateCryptoFixtures.java`).
- Same EPUB identity across both readers, and the position round trips listed under Next steps.
- Offline reading, failed uploads, retries, concurrent updates, rereading and a deliberate move backwards.
- A full on-device test before relying on writes to the live sync repository.
