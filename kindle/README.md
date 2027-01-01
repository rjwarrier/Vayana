# Vayana companion for KOReader

## Screenshots of Vayana pages

Long-press the page title at the top left (**Vayana**, **Settings**, **Battery**, etc.) to capture the current screen. In a setting picker, long-press its title, such as **Font family**. The page or picker stays open and keeps its position. KOReader saves the image in its configured screenshot folder, normally `koreader/screenshots/`.

## Reading preferences

**Settings → Reading** has pickers for font family, font size, line spacing, left/right margins and top/bottom margins. Choices are saved on this Kindle and applied to reflowable Vayana books when they open. Changing a choice also applies it to the open Vayana book. PDFs keep their existing layout controls.

While reading a Vayana book, open the Vayana in-book menu and tap **Reading settings** to reach these controls directly. Closing Settings returns to the book. This button can be moved or hidden in Customization.

Each option starts at **Keep book setting**. Choosing that again stops Vayana from overriding the option; it leaves the current book's layout as it is. Margins and font sizes use KOReader's size units, which scale for the screen. Line spacing is a percentage, with 100% as normal.

Margins offer 0–30 in steps of 1, then 35–100 in steps of 5. Line spacing offers 50–200% in steps of 5%. The picker opens on the page containing your current choice.

**Settings → Reading → Malayalam fonts** downloads free book fonts, only the ones you choose. All are under the SIL Open Font License, and they are the same files the Android app offers:

| Font | Style | Size |
| --- | --- | --- |
| Rachana | Classic book face, traditional script | 297 KB |
| Meera | Even strokes, traditional script | 302 KB |
| Manjari | Rounded and soft | 151 KB |
| Noto Serif Malayalam | Serif, like a printed book | 242 KB |
| Gayathri | Clean and modern | 163 KB |

Restart KOReader after a download, then choose the font under **Font family**. It applies to all your Vayana books, or pick **Keep book setting** there and set it for one book in KOReader's own font menu. Tap an installed font in the list to remove it. The fonts come from Google Fonts on GitHub and Swathanthra Malayalam Computing on GitLab; each file is checked before it is saved to `koreader/fonts/vayana/`. Only the regular weight is downloaded.

For other custom fonts, create **`koreader/fonts/vayana/`** on the Kindle and copy `.ttf` or `.otf` files into it, including bold and italic variants if you have them. Restart KOReader after adding fonts. The font picker lists these first, marked **custom**, alongside the other fonts KOReader discovers. Long lists have Previous/Next buttons.

Upload interval and daily goal also use pickers. Pickers use Vayana's rounded cards and buttons, with the current choice filled black. Classic layout uses a check mark. Close, Cancel or a tap outside leaves the value unchanged. Settings values refresh after changes.

## Reading time from other devices on Desk, 0.96 preview

- **Light on waking.** Waking the Kindle turns the front light on at 10 (KOReader's 0–24 scale), at any hour and on any screen. The **Reading light** level and **Light off from 9:00 to 18:00** now act only when you open a book.
- **Book cover while asleep.** **Settings → Display → Book cover while asleep** shows the cover of the book you last opened as the sleep screen, without a message over it. It uses KOReader's own sleep screen, so it works while KOReader is running, and a book without a cover shows KOReader's fallback picture. Turning it off puts your earlier sleep screen back. Off by default. Not available while Amazon's Special Offers screen is on.
- **On the sleep screen.** **Settings → Display → On the sleep screen** adds a card at the foot of that cover: **Progress** (title, percent, time left, and today's reading, counted towards your daily goal if you set one), **Reading streak**, both, or **One of my highlights**, a different one from that book each time the Kindle sleeps. **Cover only** is the default. Anyone who picks up the Kindle can read the card, also with a Vayana PIN set.
- **Vayana PIN.** **Settings → Connection → Vayana PIN** sets a PIN of 4 to 8 digits, separate from the Kindle's own passcode.
  - Desk, Library, Settings and the other Vayana pages ask for it. After sleep it also covers an open Vayana book or page; **Close book** or **Close Vayana** leaves without unlocking. Sync goes on behind it.
  - With **Book cover while asleep** on, the keypad stands on that cover after waking. **Cancel** (or Back, or a swipe down) leaves only the cover on the screen, still locked; tap it to enter the PIN. The cover is kept in memory only, about 1.5 MB. A page turned sideways, or a PIN asked for at any other time, shows the plain keypad.
  - The light is on at 10 while a PIN is entered, and goes back to what it was afterwards. After waking it stays at 10.
  - **Ask for the PIN** chooses when Vayana locks again: after every sleep (default), after 15 minutes asleep, or only when KOReader starts.
  - Five wrong tries start a wait of 30 seconds, which doubles up to 15 minutes. Changing the PIN or turning it off needs the current one.
  - It keeps people out of Vayana's pages. It does not encrypt anything: books can still be opened over USB, and KOReader's file browser still lists them, though opening a Vayana book there asks for the PIN.
  - Forgotten PIN: connect the Kindle to a computer, delete `koreader/settings/vayana-pin.json` and restart KOReader. Only a salted hash of the PIN is saved there, and it is never uploaded.
- **Statistics.** Tap **STREAK** on Desk, or **Settings → Display → Reading statistics**. It counts every synced device and shows:
  - your streak and the longest one, how many of the month's days you read on, and the books finished that year (physical books and audiobooks too, as on the phone);
  - a calendar: the darker a day, the more you read. The arrows, or a swipe, change the month. With a daily goal set, the middle shade is a day that reached it;
  - the covers of the books you finished; tap one for its page, or **See all** for Library's **Finished** tab.

  The months before the last two weeks come from the synced history: tap **Sync** once after installing. Daily totals are kept in `koreader/settings/vayana-cache/reading-history.json`.
- **Finish date.** Next to the time left, Desk says when you would finish the book, such as *done by Wednesday*. It divides the time left by your usual day: the average of the last 14 days on all devices, days without reading included. It needs three days with reading, and is left out where it does not fit.
- **TODAY: this Kindle or all devices.** Tap **TODAY** on Desk to switch between **TODAY · KINDLE** and **TODAY · ALL DEVICES** (this Kindle plus your phone, tablet and other Kindles). **This week**, the average and the line chart follow the same choice. Also at **Settings → Display → Reading time on Desk**. It starts on this Kindle only.
- **One bar a day, in two sections.** With all devices, each bar in **Last 7 days** is the day's total: black below for this Kindle, grey above for the other devices. With this Kindle only, it is one plain bar of Kindle time. The line chart shows the total of the same choice.
- **Average line.** A dashed line across the bars and the line chart marks the average shown in the heading. It breaks at a day's number instead of crossing it out.
- Other devices' time comes from the last **Sync** of the library, so reading since then is not in it yet; *Other devices as of 14:38* under the chart shows how recent it is. Sync once after updating to bring it in.
- Kelvi (audiobook) time is left out, as on the phone's Desk by default. **This session** and the status bars still count this Kindle only.
- **STREAK**, the fourth number beside **This week**, is how many days in a row you have read, on any device. A day counts with at least a minute of reading in all, or your daily goal if one is set. Today not counting yet does not end it. The first **Sync** works it out from your whole synced history; days read only on another device count after a sync.
- The classic Desk uses the same choice for its totals and chart, without the two sections and the average line.

## Dictionaries and word lookup, 0.96 preview

**Settings → Reading → Dictionaries** adds dictionaries for holding a word in a book:

- **English to Indian languages** offers eight dictionaries that explain English words in Malayalam (E.K. Kurup, 16,952 words with the usual sense first, and Olam, 59,074 words), Tamil (276,232), Bengali (36,266), Kannada (30,799), Telugu (28,361, mostly Brown's dictionary), Urdu (23,359) and Hindi (FreeDict, 22,869). Tamil, Bengali, Kannada, Telugu and Urdu come from each language's own Wiktionary. Common irregular forms (went, children) lead to their base word. E.K. Kurup's comes from his thesaurus, with up to ten Malayalam words for each sense. The Malayalam, Tamil, Telugu and Kannada ones bring a Noto font, because KOReader has no good letters for them. They download from the `dictionaries-1` release of this repository. It is a pre-release, so the Android app never offers it as an update.
  - `python kindle/tools/build-dictionaries.py SOURCES OUTPUT` makes them again from the published sources named at the top of the script. Each keeps its source's licence, given in its `NOTICE.txt`. Upload them as a pre-release, so the Android app never takes it for a new version, and update the word counts in `dictionaries.lua`.
  - Marathi, Gujarati, Punjabi and Odia are missing: no openly licensed dictionary with enough English words was found. The files shared online for other Tamil, Telugu and Kannada dictionaries (Pals, University of Madras, Mysore University) state no open licence, so they are not offered.
- **Browse open dictionaries** lists KOReader's catalogue by the language of the words. Only entries with a clearly open licence (GPL, GFDL, Creative Commons BY or BY-SA, public domain, ODbL, MIT, CeCILL) and a secure (https) download are shown, each with its licence. Some of its links stopped working in December 2026, when that project moved its files; Vayana uses the last release that still has them. KOReader does the download: it shows the size and asks first, and the dictionary works at once.
- **Install from a file** takes a StarDict dictionary in a `.zip`, `.tar.gz`, `.tar.zst` or similar archive that you copied to the Kindle. It needs `.ifo`, `.idx` and `.dict` (or `.dict.dz`) files. Only dictionary data, style sheets and pictures are unpacked; scripts in the archive are left out, because KOReader would run them. Restart KOReader afterwards. Please install only dictionaries you are allowed to use. Amazon's Kindle dictionaries do not work in KOReader.
- **Remove** deletes an installed dictionary after asking.

**Simple word lookup** (on by default) shows the result of holding a word in any book, from Vayana or not, on a plain card, away from the word: the word, what kind of word it is, and its meanings. For KOReader's GNU English dictionary (GCIDE) it leaves out pronunciation keys, word origins and old quotations. **Previous** and **Next** switch dictionaries, **Highlight** saves the word as a highlight, and **Wikipedia** searches there. **Full entry** opens KOReader's own window with everything else: links inside the entry, selecting text in it, translation and the vocabulary builder. Turn the setting off to always use that window.

## Time left, reading goal, Highlights page and tags, 0.96 preview

- **Time left.** A new status bar item, **Time left in chapter and book** (Settings → Display → Status bar; off by default, on in the **Reading stats** preset), shows `Ch 8m · Book 3h10m`. It follows the text labels setting (`Chapter 8m left · Book 3h10m left`, or `8m · 3h10m`). The pace is your own: the typical time per page in this book. Until you have turned a few pages in a book it shows nothing rather than a guess. The chapter part needs KOReader's table of contents; without one only the book time shows.
  - Desk's **Continue reading** card and **Book details** also show *About 3 h 10 min left* for a book you have read on this Kindle. That uses the pace and page count saved when you last put the book down.
- **Daily reading goal and streak.** **Settings → Display → Daily reading goal** offers Off, 10, 15, 20, 30, 45, 60 and 90 minutes. With a goal set, Desk shows a line such as *12 of 30 min today* and, when TODAY counts the same devices, a bar under it.
  - A day counts towards the streak when it reaches the goal, or any whole minute with no goal.
  - Today's reading not reaching the goal yet never ends yesterday's streak; a whole day missed does.
  - The goal and the streak count reading on all your devices, the others as of the last library sync. The streak can run longer than the 14 days of totals Desk keeps. A new goal applies from then on: a streak already running keeps its days.
- **Highlights page.** The bookmark button in Desk's header (also **Settings → Sync → Highlights and notes**, and **Highlights** on the classic Desk) lists your highlights and notes across the Vayana books on this Kindle, most recently highlighted book first.
  - Tap a book for its passages in book order (✎ marks a note), then a passage to read it in full with its chapter and note.
  - **Go to highlight** opens the book at that passage, without asking about the cloud position. In the book that is already open it goes straight there; KOReader's Back returns you to where you were.
  - Page bookmarks and Goodreads popular quotes are left out. Books that are not downloaded have no highlights here; Android's highlights show once the book has synced them on this Kindle.
- **Filter Library by tag.** The search dialog has a **Tags** button listing the tags from Android Vayana, most used first, a page at a time. Choosing one shows only books with that tag, together with the current tab and search. The search field shows *Tag: Fantasy*, and its ✕ clears the tag and the search together.
- **Safer library save.** The saved library (`library.json`) is written to a temporary file and then renamed into place. A crash, sleep or full storage during a save keeps the previous library instead of leaving a damaged one that forces a full sync. Leftover temporary files are removed at the next start.

## Book details, in-book menu, Read next queue and line chart, 0.95 preview

- **About page, redesigned.**
  - Opens from Settings · About, from Library, and from the in-book menu, over whatever is on screen; closing it gives that page (or the book) back.
  - Vayana's own app mark, in white on a black tile, with the version.
  - One status line: All good, or the first thing that needs attention (not set up, locked, no EPUB positions, check not run). Details shows the full list.
  - A QR code to ranjithj.in/vayana for the guide, the source and support, plus Source code, Kindle guide and Support buttons that show their own QR codes.
  - On short screens the code shrinks, then the links go; with Details open in landscape the web card waits until Details is hidden.
- **Desk scrolls.**
  - The header and the tab bar stay put; the part between them scrolls.
  - Nothing is dropped for space any more: Continue reading, the totals, the chart and Read next always show, in landscape too.
  - Swipe up or down to move a screen at a time, lined up on a section. Swiping down at the top still closes Desk.
  - Desk keeps its place when it redraws (chart switch, sync); opening it from another page starts at the top.
  - On a KOReader without a scrolling container, Desk fits the screen as before, dropping the chart before Read next.
- **No KOReader screen between Vayana pages.**
  - Rating, Read next, Remove download and About now open over the page instead of closing it first.
  - The Desk sync button's menu opens over Desk.
  - Library with no saved library yet syncs over the open page.
  - Sync now on a book that wasn't opened from Vayana syncs the library in the background, with a short note when it starts and when it is done.
  - Closing a dialog over a Vayana page no longer restarts the book's reading timer underneath.
- **Faster pages.**
  - The page layouts load once, not on every page open.
  - Settings values no longer call KOReader's version lookup on every repaint.
  - Battery samples save the history file on sleep, on closing a book, or at most every 30 minutes.
- **Battery usage.** **Settings → Display → Battery usage** shows:
  - the battery level, with about how many hours of reading and days of normal use are left;
  - how fast the battery drains while reading (% an hour) and while asleep (% a day), and time and use since the last charge;
  - a chart of the battery used on each of the last 7 days;
  - when there is enough data, a comparison of reading with the light on and off.

  Vayana notes the level when a book opens or closes, when the Kindle sleeps or wakes, when charging starts or stops, and every 15 minutes while it is awake. It keeps 14 days of samples in `koreader/settings/vayana-battery.lua` and never uploads them. You can turn recording off with **Record battery use**, and clear the history from the Battery page.
- **Downloads stay on Book details.** **Download to Kindle**, and **Open book** for a book that is not on the Kindle yet, download in the background: the page stays and the button shows "Downloading 40% · Tap to stop". A second tap stops the download. When it finishes, the page shows *On this Kindle*, or the book opens if you tapped Open book.
- **Read next fix.** A queued book no longer disappears from Desk after automatic sync has uploaded it. It used to vanish until the next library Sync, after a restart or in KOReader's other screen. The Kindle now keeps the change until a library sync brings it back from the cloud.
- **Redesigned in-book menu.** Holding the top-right corner, or the Vayana quick panel action, opens the in-book menu as a card over the page, following the Claude Design board:
  - **Header:** the book's title.
  - **Page strip:** current page, last synced page and last sync time, with any pending sync work under it.
  - **Sync now:** one main button, or **Sync library** for a book not opened from Vayana.
  - **Buttons:** Resume cloud position, Sync status, Desk, Library and Settings. Settings opens the Settings page, which returns to the book.
  - **Book views:** Contents (the chapter list), Bookmarks, Go to page and Search open KOReader's own views straight from the card, without going through the ☰ menu. Like the other buttons, each can be hidden or moved in Customization.
  - **Bottom row:** Screenshot, Light on/off and Exit KOReader.
  - **Your choices:** the order and hidden buttons from Customization still apply.
  - **Closing:** ✕, Back, or a tap outside the card returns to the book.
  - **Classic layout:** keeps the old dialog.
- **Queue books from the Kindle.** A book's page has **+ Add to Read next**, or **Remove** when the book is already queued. Finished books have neither. The change shows on Desk and in Library right away. It uploads with automatic sync into the same progress fields Android uses (`readNextAddedAt`, `readNextUpdatedAt`), so the Android queue follows on its next sync. The newer change wins, whichever device made it.
- **Next in series, automatically.** Opening a book that is part of a series adds the next book in that series to Read next. It is skipped if that book is already queued, already finished, or was ever taken off Read next on either device: a removal is never undone. Turn it off in **Settings → Sync → Queue next in series**.
- **Desk chart: bars or a line.** Use the two buttons beside "Last 7 days", or tap the chart to switch. Desk remembers the choice.
- **Book details from Desk.** The ⓘ button beside **Resume reading** opens the current book's page.
- **Redesigned Book details.** The book page now follows the Claude Design board:
  - **Header:** a back arrow returns to Desk or Library, wherever you opened it from, and ✕ returns to your book.
  - **Hero:** the cover, the series ("BLACKTONGUE · BOOK 0"), title and author, then pills for status (Finished, 63% read or Not started), format, reading time, and *On this Kindle* or a dashed *In cloud only*. The tags and first-published year sit below.
  - **Stats:** your rating as stars, the Goodreads score and count, and the date you started, finished or last read it.
  - **About this book:** three lines; tap them for the full text.
  - **Actions:** **Open book** (or Resume / Download and read) beside **Add to Read next** (**In Read next** when queued), a *Next in series* card, then **Remove download** or **Download to Kindle** (downloads without opening) and **Change rating**.
  - **Tab bar:** the usual tabs at the bottom.
  - **Short screens:** in landscape or with large fonts, About shortens first, then the series card goes, then the hero gets smaller.
  - **Classic layout:** this setting, or a page that fails to draw, keeps the previous book page.

## Redesigned Desk and Library, 0.10.0 preview

Desk and Library follow the new Kindle design: a serif title bar, large covers, and a **Desk · Library · Sync · Connection** tab bar along the bottom of both pages.

- **Desk.**
  - **Continue Reading** shows the large cover, the title, author, progress and format. The **Resume reading** button (or **Download and resume**) opens the book; the cover and text do the same.
  - **Today**, **This session** and the new **This week** totals. "This week" adds up the days shown in the chart.
  - **Last 7 days** chart. Today's bar is black and labelled **Today**. The heading shows the average per day, counted only over days that have a saved total; a dash still means no saved total.
  - **Read next** card: up to two queued books with covers (tap one for its page) and **See all**. With an empty queue it shows **Browse library**.
  - The sync pill in the header shows **Synced 17:02**, or what is waiting ("2 unsent", "Syncing… 40%"). Tap it for the quick panel. ✕ closes Desk.
- **Library.**
  - Search box, sort button (Last added, Last read, Title A-Z, Top rated, By series) and a grid/list switch on one row.
  - Filter chips: All · count, Reading, Downloaded, Read next, Finished.
  - A grey **Continue** strip with **Resume**. While a Vayana book is open it also has **Resume cloud position** and **Send Kindle position**.
  - Book cards in two columns: cover, title, author, a progress bar and a status line ("Reading · 63%", "Finished ✓", or the format, plus "On Kindle" when downloaded). The list view shows one book per row.
  - **Previous / Next** with "page of pages" (swiping still turns pages), and the sync state below.
  - The header holds **About** and ✕.
- **Tab bar.** Desk and Library switch pages. **Settings** replaces the Connection dialog.
- **Sync in the background.** **Sync** refreshes the library and the page stays on screen. Its tab shows "Syncing 40%", and the Library status line shows the same. Tap Sync again to stop. When it finishes, the open Desk or Library redraws with the new library. Settings stays as it is. A sync with no saved library yet still uses the progress dialog.
- **Settings.** A full-screen page with five sections as chips:
  - **Connection:** device name, import Android setup, check companion, lock, and forget (now asks first).
  - **Sync:** automatic sync, upload interval, highlight sync, Goodreads highlights, Wi-Fi off after closing a book, and sync status.
  - **Downloads:** books I'm reading, all covers, all books, remove finished downloads, and storage.
  - **Display:** reading light, status bar, customization, the corner shortcut and classic layout.
  - **About:** about, version, and all Vayana settings in KOReader's menu.

  Switches show On/Off and update in place. Sections that do not fit go on further pages. ✕ or a swipe down returns to the page it came from. **Tools → Vayana → Settings (connection and checks)** opens it too.
- **Fit.** The layout scales with the screen's short side. On short or landscape screens Desk drops Read next first, then the chart, then the totals, and Library shows fewer book rows.
- **Classic layout.** **Vayana → Customization → Classic Desk and Library layout** switches back to the 0.9.x pages. If the new page cannot be drawn, the classic page opens instead.

Every action from the 0.9.x pages is still there. Host tests check the layout arithmetic and every tap; the look still needs confirming on a Kindle.

## Desk home screen, 0.9.0 preview

**0.9.5:** Opening a book keeps the Vayana page visible through verification/download and reader preparation. Progress notices use the library title. KOReader's seamless opening mode hides its default hash-filename notice, and the Vayana page closes only when the reader is ready. The same handoff applies to Continue Reading, book details and switching books.

**0.9.4:** Desk checks local downloads only for its book cards. Cover updates reuse the same page's selections, reading totals and screen measurements; reopening or syncing starts fresh. Hidden cards do not request covers. Reading checkpoints reuse unchanged session records and prune the daily cache only when a new day is added. Daily totals merge local and synced sessions without allocating a second session map.

**0.9.3:** Sync library keeps Desk behind the sync progress dialog, including when sync is cancelled or fails. A successful refresh replaces that Desk page instead of stacking another one. The weekly graph has a taller plotting area and card.

**0.9.2:** Library and Connection now sit in a fixed navigation row at the bottom of Desk, beneath sync status. The reading cards start directly below the title.

**0.9.1:** **Sync library** now backfills the Desk chart from the current synced reading-session slice, using this Kindle's device name. It reads the current snapshot rather than replaying Git history, respects session deletions and reading resets, and merges local/synced copies by session ID. Active intervals are split at local midnight; legacy sessions without pause intervals use a proportional estimate. This does not combine Android or other Kindles' reading time. A changed device name does not automatically include sessions under the previous name. Connection now has a Close button at the top, returning to Desk, Library or the reader.

The Vayana launcher now opens **Desk**, with a large Continue Reading card, today's reading time and session time, a seven-day chart, two books from Read Next, and sync status. **Library** opens the existing searchable book grid. Use **Home · Desk** in Library to return. Tools → Vayana includes both pages; gestures can use the new **Open Vayana Desk** action while existing Library gestures keep opening Library.

The reading totals are local to this Kindle. The chart retains up to 14 daily totals from page-turn checkpoints and displays the last seven dates; missing history is shown with a dash. It does not invent totals for days before this update. The chart and queue are omitted when necessary on short/landscape screens. Opening Desk does not require a network request, and its display does not run a refresh timer. **Sync library** refreshes the library and stays on Desk after completion.

Install by replacing the plugin folder as described in [INSTALL.md](INSTALL.md). This version has host regression coverage; the Desk layout still needs confirmation on a physical Kindle.

This preview adds a small Vayana library and sync panel to KOReader on Kindle. KOReader renders the books. The companion imports the Android app's encrypted sync-settings export, browses the existing GitHub repository, downloads and verifies EPUB/PDF files, and exchanges reading positions using the existing Vayana reading-progress slice.

## Current target

The library subtitle shows the storage used on the Kindle by Vayana's downloaded books and cache (covers, sync slices and temporary downloads). Book sidecars in the Vayana download folder are included. This is local file size, not RAM or the size of the cloud library; KOReader itself and its other books are excluded. It refreshes when you reopen the library, and stays the same while paging or filtering. An unreadable folder shows **Storage unavailable**.

Kindle Paperwhite 3, firmware 5.16.2.1.1, with a confirmed jailbreak and KOReader. EPUB position exchange needs KOReader's newer `getEPubCFI` / `getPageEPubCFI` APIs. The installed stable v2026.07.1 lacks these. The user approved installing official nightly `v2026.07.2-362-g98d22cc_2026-11-29_kindlepw2`; its archive checksum and installed files were verified. A complete stable backup remains under ignored `build/kindle/backups/koreader-stable-v2026.07.1/`.

## Focused library interface (0.4.3 preview)

Open **Tools → Vayana → Open Vayana library** for the book-card grid. The library fills the whole screen: a title bar shows the book count and a close button, and each page holds as many book rows as fit (measured once per layout and screen size). Swipe left or right to change page and swipe down to close; the Close button in the top row becomes **About**. The screen includes Continue Reading, All books / Reading / Downloaded views, title/author search, recent/title sorting, grid/list switching, and paged navigation. Tap a book for Download and read / Open book, or Remove download to free space (reading progress is kept). Downloads show their progress and can be cancelled. Cached downloads open offline.

While a Vayana book is open, its library panel also shows Resume cloud position and Send Kindle position. The existing position actions remain in the tools submenu. Connection setup and diagnostics sit behind Connection rather than filling the library screen. Goodreads enrichment, statistics dashboards, discovery and other Android integrations stay on Android; Goodreads popular highlights that Android imported do show on the Kindle (see Highlights and notes). Book cards show title, author, format, progress, download status and cached cover thumbnails when Android has uploaded a cover asset. Both grid and list layouts retain the book title beside the image.

Local reading progress updates Continue Reading. Automatic reading sync is enabled by default; manual Send Kindle position remains available and sends pending reading time too. The passed native crypto check from the 0.1 preview is preserved because the underlying crypto/sync implementation is unchanged. New library navigation is checked in host tests and still needs visual confirmation on the Kindle.

## Home-screen tile and gesture, 0.5.5

**Vayana on the Kindle home screen.** Copy `kindle/launcher/Vayana.sh` into the Kindle's `documents/` folder, next to `KOReader.sh`. A **Vayana** book with the Vayana cover appears in the Kindle library. Tapping it starts KOReader and opens the Vayana library at once; closing the library leaves you in KOReader as usual. Launching KOReader from its own tile is unchanged.

The tile writes `koreader/settings/vayana-open-library` with the time it was tapped and starts KOReader the same way `KOReader.sh` does (`kpm launch koreader --asap`, or `koreader.sh --asap` if the KindleModding package manager is absent). At start-up the plugin always removes the file, and opens the library only if it is under two minutes old, so a launch that failed never opens the library on a later start. To change the cover, edit and run `python kindle/launcher/make_scriptlet.py`; keep the script's Unix line endings (`.gitattributes` enforces them).

**Open the library with a gesture.** "Open Vayana library" is a KOReader action. Assign it under **Settings → Taps and gestures → Gesture manager**, for example to a two-finger tap, in the file browser, the reader or both. It also appears wherever KOReader offers actions, such as Profiles and QuickMenus.

## Rate books on the Kindle, 0.8.1

- **Rate** on a book's page (**Change rating** once rated) sets your rating from one to five stars, or clears it. The page shows it at once.
- The rating is sent by the background sync in its own commit of the reading-progress slice, with the time you set it. It is kept on the Kindle until the cloud has it, and rating again before it is sent sends only the latest.
- Android Vayana (database 42) applies a Kindle rating when it is newer than the phone's own, in both full and progress-only sync. Ratings set on the phone now carry their time too, so the newer rating wins wherever it was set. Older Android versions ignore Kindle ratings.

## Reading and library improvements, 0.8.0

- **Next in series.** A book's page shows **Next in series: Title (#n)** when the library has the next numbered book in its series (fractional numbers such as 1.5 count). It opens that book's page.
- **End of a book.** Reaching the end of a Vayana book shows Vayana's prompt in place of KOReader's pop-up: **Mark finished** (KOReader's own status; the finish date uploads with your position), **Next in series**, which marks the book finished first, **Vayana library**, and **More options** for KOReader's own end-of-book pop-up. It appears only when KOReader is set to ask (Settings → Document → End of document action → Ask with popup dialog), as by default.
- **Light switch in the quick panel.** **Light off** / **Light on** turns the light off, or on at your Reading light level (10 with Don't change).
- **Daytime hours.** **Reading light → Daytime hours** sets when the light goes off on opening a book, in whole hours; a start after the end spans midnight.
- **Library tabs and sorting.** New **Read next** (your queue from the Android app, pinned first, unfinished only) and **Finished** tabs. The sort button cycles **Recently added** (the order Library opens in), **Recently read** (unread books after those, newest first), **Title A-Z**, **Top rated** (Goodreads rating) and **By series** (each series in reading order, then the rest by title).
- **Remove finished downloads.** In Vayana settings and Connection: removes the downloaded files of finished books after showing how many and how much space they free. The open book is skipped; reading progress and highlights are kept.
- **Sharper covers on a book's page.** Opening a book's page fetches a 360 × 540 cover for it in the background and redraws the page. The 40 most recent are kept.
- **Book page crash safety.** If the page cannot be drawn, it closes and shows the same details in a plain dialog instead of taking KOReader down.

## Book details, daytime light, progress bar and quick panel, 0.7.3

- **Book details page.** Tapping a book in the Vayana library opens its page, as in the Android app: the cover, title, author and series; format, progress, reading time and whether it is on this Kindle; the Goodreads rating, ratings count and first publication year; your star rating; tags; started, finished and last-read dates; and **About this book**, the description, scrollable. The button on the page follows the book: **Read**, **Resume reading · 42%**, **Open book** once finished, or **Download and read** / **Download and resume** when it is not on the Kindle yet. **Remove download** and **Back to library** sit beside it; the close button or a swipe down from the top also returns to the library. Ratings are shown, not changed, on the Kindle.
- **More in the quick panel.** Holding the top-right corner (or the Vayana quick panel action) now also offers **Settings**, every item of Tools → Vayana in one menu; **Screenshot**, KOReader's own, taken a moment after the panel closes and saved where KOReader saves screenshots (`koreader/screenshots/`); and **Exit KOReader**, the same as the ☰ menu's Exit.
- **Light off in the daytime.** When you open a book or wake the Kindle between 9:00 and 18:00, the front light is turned off; at other times it is set to the **Reading light** level as before. It is on by default; turn it off with **Vayana → Reading light → Light off from 9:00 to 18:00**. With **Don't change** selected, the light is still turned off in the daytime and left alone at night. Picking a level from **Reading light** shows it at once, even in the daytime; the daytime rule acts only when you open a book or wake the Kindle. Changes made while reading are kept until the next wake.
- **Progress bar in the Bottom status bar menu.** KOReader's progress bar is not a text item, so it could not be hidden from **Vayana → Status bar → Bottom status bar**. That menu now has **Progress bar**, KOReader's own progress bar settings: show or hide the bar, use a chapter bar, place it above, beside or below the items, and chapter markers.

## Faster syncing and opening, 0.7.2

- **Sync now**, **Send Kindle position** and **Resume cloud position** each run as one background step: the companion checks the cloud position and sends in the same step, and only this book's record comes back to the reader, not the whole library. Sync now shows one "Syncing with Vayana…" wait instead of two.
- **No re-reading the whole book on every sync.** A downloaded book's checksum is checked once, then again only when its size or modification time changes. Opening a downloaded book, automatic uploads and manual syncs skip reading the full file otherwise, which mattered most for large PDFs. A book just downloaded counts as checked.

## Choose status bar items, 0.7.1

**Tools → Vayana → Status bar** now has **Top status bar** and **Bottom status bar**. Each lists every item that bar can show, as checkboxes: KOReader's own items (top bar: book title, author, clock, current page, total pages, progress, chapter marks, battery; bottom bar: current page, pages left, clock, battery, progress, time left, chapter title, Wi-Fi and the rest of KOReader's list) and Vayana's **Session time**, **Today's reading** and **Sync state**. Tick an item to show it in that bar; ticking a Vayana item in one bar moves it there from the other. KOReader's items use KOReader's own switches, so they behave exactly as in KOReader's Status bar menu and stay in effect for every book. Top bar items need an EPUB open, bottom bar items a book open; in the file browser the lists show only Vayana's items.

Both bar menus have **Arrange Vayana items**, enabled when at least two Vayana items are selected for that bar. Reorder them and save; each bar remembers its own order. **Bottom status bar → Arrange items in status bar** opens KOReader's own arranger, including the **External content** group that contains Vayana's items. KOReader's built-in top-bar items have a fixed layout; the top arranger changes the order of Vayana's items within their group.

### Customization

**Vayana → Customization** is also reachable through **Settings** in the corner panel:

- **Text labels:** default, full (`Session 12m`, `Today 30m`), or short (`S 12m`, `T 30m`).
- **Vayana item separators:** follow KOReader, dots, vertical lines, or spaces within the Vayana group. KOReader's own items keep their own formatting.
- **Visibility:** hide reading times below one minute; optionally show the sync state even when idle. Pending reading uploads and a locked connection are identified rather than shown as synced.
- **Sleep buffer:** reset immediately, or after 30 seconds, 2 minutes (default), 5 minutes, or 10 minutes. Sleep time never counts as reading.
- **Quick-panel buttons:** hide optional actions and rearrange their order. Only actions applicable to the current book appear. Settings and Close remain available. Reopen the panel to see changes.
- **Reading progress items:** optionally show pages read this session, reading percentage, and pages remaining in either bar. Pages use the current rendered EPUB layout or PDF pages. Session pages measure forward page progress from the starting position, recalculated after reflow; going backward reduces that number, never below zero.
- **Presets:** apply **Minimal** or **Reading stats**, or save your current customization into either slot. Each slot also remembers bar placement and order, button preferences, and the sleep buffer.

## Sync and library from the reading screen, 0.7.0

While reading a Vayana book, you no longer need Tools → Vayana:

- **Hold the top-right corner of the page** to open the Vayana quick panel: **Sync now**, **Resume cloud position**, **Sync status**, **Desk** and **Library**. Beneath the last-sync time, it shows the **last synced page** and **current page**, using the current EPUB layout or PDF page numbers. An unsynced position says **Not synced yet**; a position that cannot be resolved says **Unavailable**. The first time a Vayana book opens with that corner free, the companion asks whether to turn this on. Switch it later with **Vayana → Hold top-right corner opens Vayana**; it is an ordinary KOReader gesture, so you can also move it in the Gesture manager. A corner that already has another action is never replaced without asking.
- **Tap the top of the page → ☰ menu.** **Vayana library** and **Sync with Vayana** (with the last sync time) are the first two items.
- **Gestures and QuickMenus.** **Vayana quick panel (sync and library)** and **Sync with Vayana now** are KOReader actions next to **Open Vayana library**.

**Sync now** sends this Kindle's position, pending reading time and highlight changes, and brings in highlights from your other devices, in one step. If another device has saved a newer position, it asks: **Go to newer position**, **Keep Kindle position and send**, or **Cancel**; tapping outside the question changes nothing. In a book not from the Vayana library, or in the file browser, it refreshes the library instead. Like other uploads, it needs Check companion to have passed.

## Device name

Set **Tools → Vayana → Device name**, or **Library → Connection → Device name**. The name is stored locally and used as `deviceLabel` in both the sync manifest and reading-progress document when sending a Kindle position. It defaults to **Kindle (KOReader)**. Importing Android sync setup never copies the phone's device identity. Give each device a distinct name. Blank, overlong and control-character names are rejected.

## Install and connect

1. Exit KOReader before entering USB storage mode.
2. Copy `vayana.koplugin/` into the Kindle's `koreader/plugins/` directory.
3. Copy an Android **Settings → Sync → Transfer sync setup → Export** file to the Kindle. An existing compatible export has already been verified and copied as `/mnt/us/vayana-sync-settings.vayana-ghsync` on the target device.
4. Safely eject and launch KOReader. Open **Vayana** in its tools menu.
5. Run **Check companion**. It runs independent Java/JCE crypto fixtures on the actual Kindle and writes `koreader/vayana-self-test.txt`. Sending positions and reading time, manual or automatic, stays paused until this check succeeds; Sync status says so, and anything queued meanwhile uploads once the check passes.
6. Use **Import Android sync setup**, long-press the encrypted file, choose it, and enter the existing sync passphrase. Alternatively, **Refresh Vayana library** automatically offers to unlock the known export path.
7. Refresh the library and select a book to download/open it.

After one successful import/unlock, Vayana saves the repository, token and passphrase locally in `koreader/settings/vayana-connection.json` and restores the connection when KOReader starts. The original export is no longer required for normal sync. Kindle USB storage has no OS credential vault: the saved JSON is readable by anyone with USB/filesystem access. **Lock connection for this session** cancels background work until you unlock or restart KOReader; **Forget saved connection** removes both the saved file and any temporary replacement and requires the password again. Credential filenames are ignored by Git. Do not share or commit the saved connection, sync exports or private library fixtures.

## Switch devices

- In Android Vayana, sync before switching to Kindle.
- In KOReader, open the book from the Vayana panel and choose **Resume Vayana reading position**. For a newly downloaded book, the companion offers to resume the saved position.
- While online and unlocked, position and reading time upload automatically at most every 10 minutes (adjustable) and when you close the book. Before switching back, **Send Kindle reading position** sends pending time as well. Then sync in Android Vayana.
- A newer cloud position prompts before replacement. If another device commits during publication, the non-forced Git ref update fails; refresh and retry. No library-wide overwrite is performed.

EPUB locations are standard source-document CFIs. The companion binary-searches KOReader page-start CFIs to find the page containing the incoming source location, rather than comparing renderer-dependent percentages. Resumption is at that KOReader page's start; pages with no exportable CFI (image pages) are stepped over. Android Vayana (from the build with this companion's 0.5.3) likewise reopens at the CFI; KOReader's percent counts rendered pages, so it is only a display value and a fallback there. PDF locations use Foliate's package-CFI page index and map to the printed PDF page. A source SHA-256 match is required before sending a position for a book.

## Automatic reading sync and Android statistics

Automatic reading sync is enabled by default. Toggle it in Tools → Vayana or Connection. Page changes are coalesced; background uploads occur at most every 10 minutes by default and the reader remains usable. Change this with **Connection → Upload interval** (1, 5, 10 or 30 minutes). Each upload is a commit, so a longer interval saves battery and keeps the sync repository small. Closing a book schedules a final send. Wi-Fi is never enabled automatically. Offline checkpoints are saved locally and retried after reconnecting; the saved connection restores automatically after restarting KOReader. Sync status shows pending/conflicting positions and reading sessions. A newer cloud position requires manual review; reading time can still upload independently.

Active reading time counts only between page turns (0.5.1). Opening a book, waking the Kindle or leaving the reader open adds nothing until a page is turned. A gap of more than two minutes between turns counts as one typical page: the median of the last eight page times, or 30 seconds before there are any. Closing, sleeping or opening the Vayana library adds at most one typical page for the page being read. Time is recorded at each page turn and pause, with no periodic timer. This is an activity estimate; a book opened and closed without turning a page counts nothing. Sessions use stable IDs, the configured device name and explicit active intervals, matching Android's existing reading-session format. Repeated checkpoints extend the same session without duplicating it. Deletions and statistics resets are respected. Android receives Kindle sessions and includes their time in its statistics after its next repository sync. No Android update is required for this session format.

## Status bar, 0.5.2

In Vayana books, the companion adds three short items to KOReader's status bars:

- **Session time** (`12m`): reading time since the book was opened, reset after a sleep of 2 minutes or longer. A shorter lid close keeps the session; sleep time never counts as reading. Today's reading and saved history are preserved. Top bar by default.
- **Today's reading** (`Today 47m`): today's reading time on this Kindle. Time after midnight counts for the new day. Bottom bar by default.
- **Sync state**: hidden while all is well. Shows `3 unsent` when highlight changes wait to upload, `Sync retrying` after a failed upload, and `Review position` or `Refresh book` when a position needs attention. Bottom bar by default.

**If you don't see them:** KOReader's bottom bar shows one item at a time by default (tap the bar to step through them), and its top bar is off, so all three items start out on a page of the bottom bar you reach only by tapping. The first time this hides them in a Vayana book (0.5.6), the companion asks once whether to show all bottom bar items at once; this is KOReader's own **Status bar → Show all selected items at once** setting. Turn it on or off later with **Vayana → Status bar → Bottom status bar → Show all bottom bar items at once**. To use the top bar, turn on KOReader's top status bar (the Alt status bar) from the bottom menu while reading an EPUB.

Tick an item under Vayana → Status bar → Top status bar or Bottom status bar to show it there; untick it to turn it off. Top items use KOReader's top status bar (the Alt status bar), which exists only for EPUBs in page mode; when it is off, or in PDFs, they show at the bottom. Bottom items appear as the status bar's External content item, which you can move with the status bar's Arrange items setting. Times follow the page-turn rules above, and they update when the bars redraw on page turns, so they add no screen refreshes. While a page is being read, the shown time grows by at most one typical page.

## Reading light, 0.5.1

Since 0.96, waking always sets the light to 10; the rest of this section now applies to opening a book.

Opening a book, or waking the Kindle with a book open, sets the front light to one level: 6 by default, on KOReader's own 0–24 scale as shown in its frontlight panel. Choose another level, your current brightness, or "Don't change" under Vayana → Reading light. Brightness changes made while reading stay until the next wake. The light is set a moment after waking, after KOReader's own restore, and only while a book is open.

## Highlights and notes, 0.5.0

Highlights and notes sync both ways between KOReader and Android Vayana for books opened from the Vayana library. **Highlight sync** (Tools → Vayana, or Connection) is on by default.

- **Kindle → Android.** Highlights, underlines, notes, colour changes and deletions made in KOReader are queued as you make them and upload with automatic reading sync (at the upload interval, and when you close the book), or straight away with **Sync highlights now**. EPUB highlights travel as CFI ranges, PDF highlights as text that Android finds on the page. Android shows them after its next sync.
- **Android → Kindle.** When you open a book (and with **Sync highlights now**), the companion fetches that book's highlights and draws new ones, edits and deletions in KOReader. A forked background process finds each passage with KOReader's own full-text search, then picks the occurrence whose CFI matches the phone's range, so reading is not blocked. Passages it cannot find in this edition are listed in the sync summary and not searched again until they change.
- **Goodreads popular highlights.** Goodreads popular quotes imported in Android Vayana show in EPUBs as underlines with the number of readers in the note (for example *Goodreads: 120 highlights*). As on Android, a quote is drawn only where its text appears exactly once; near-identical variants show once. They are read-only: removing one hides it on this Kindle only, and edits are never uploaded. Turn them off with **Goodreads popular highlights**. Pushing highlights *to* Goodreads is not possible: Goodreads has no public API for it.
- **Conflicts.** Each highlight keeps one identity across devices. When both sides edit the same highlight between syncs, the later edit wins. A deletion on either side wins over an edit. Kindle deletions are written as annotation tombstones, the same way Android deletes. If a book's KOReader highlights are wiped (five or more synced highlights disappear at once and none remain), the companion re-adds them from the cloud instead of deleting them everywhere.
- **Not synced.** Android journal notes, and Android PDF highlights on the Kindle (KOReader cannot yet place a phone's PDF range; Kindle PDF highlights do reach Android). Highlights need a KOReader build with the annotation module and, for EPUB ranges, `getEPubCFIRangeFromXPointers` (the approved nightly has both).

Highlight uploads use a fresh `annotations.json` (and `tombstones.json` for deletions) slice and an updated manifest in one commit, like positions. They follow the same rules: held until Check companion passes, retried after a concurrent phone sync, and never touching unrelated records. Sync state is kept in `koreader/settings/vayana-highlights.lua`; each highlight's Vayana ID is stored on the KOReader annotation itself. Sync status shows queued highlight changes and the last highlight sync.

While reading, the Sync state footer shows **Syncing to Vayana… 40%** or **Syncing highlights… 57%**. Percentages follow completed sync stages and the number of highlight records processed, rather than elapsed time. Highlight sync finishes with a brief **Highlights synced · 100%** footer message instead of a central dialog. Errors and position conflicts still show their actionable messages.

## Preview limits and verification

- Native crypto checks and live book listing passed on the target Kindle with 0.1. New interface, background sync and reading-time changes pass host tests; a real Android/Kindle round trip remains to be verified.
- Automatic reading sync covers position, active reading time and highlight changes. Existing cloud history and unrelated data are preserved.
- Downloaded books remain available offline. Library refresh and position send/resume require Wi-Fi and a saved or unlocked connection.
- Physical books and audiobooks without an uploaded readable file are not listed as downloadable books.
- After **Sync library**, downloads of books deleted or replaced on another device are offered for deletion. Declining is remembered until that set changes.
- Downloads authenticate AES-GCM, verify plaintext size/SHA-256, and rename a partial file only after success. Decryption works in 64 KiB chunks. Snapshot ZIP decoding enforces Vayana's 16 MiB expanded-size limit and the single `annotations.json` entry.
- HTTPS uses KOReader's CA bundle, peer verification and the approved nightly's hostname verification. Redirects do not forward the token to another host.

## Developer checks

From the repository root:

```powershell
npm install --prefix build/kindle/js-test fengari luaparse --no-audit --no-fund
node kindle/tests/run.cjs
& "$env:JAVA_HOME/bin/java.exe" kindle/tests/GenerateCryptoFixtures.java > kindle/vayana.koplugin/fixtures.json
```

The Java generator uses a public dummy passphrase and token, never the user's credentials. Host tests execute pure Lua protocol/CFI/publication logic through a JavaScript Lua runtime and check Lua 5.1 syntax. Native crypto/ZIP behavior is checked separately on Kindle by **Check companion**. Windows application control blocked the optional desktop LuaJIT test extension; no policy bypass was attempted.

## Debug pass: 0.3.2

Fixed manual-send queue acknowledgement, preserving a later page turn while acknowledging an earlier send. Background workers retry after launch failures/timeouts. Locking the connection cancels its authenticated worker; late network/page events cannot restart work while suspended. Newer Android reading dispositions, restarts and read-next state merge using their independent clocks. Queue identity checks prevent an old repository/book from leaking its conflict or baseline into a replacement. The native self-check now exercises random session-ID generation as well as crypto and ZIP fixtures.

Regression checks cover these failures, Android active-interval compatibility, offline checkpointing, concurrent page turns, deletion/reset handling and atomic publication. All host checks pass. A live Kindle-to-Android sync and the extended native self-check still need on-device confirmation.

## Debug pass, 0.6.7

- **Top bar in every Vayana book.** KOReader keeps the top bar setting separately for each book you have opened, so turning it on in one book left it off in books you had opened before. Vayana now remembers your choice (from its offer or **Status bar → Show top status bar (EPUB)**) and applies it to every Vayana EPUB when it opens. Other books keep KOReader's own setting.
- **Wi-Fi off after closing a book** now also waits for, and then turns off after, a download that was still running (books you're reading, covers, Download all), and after an upload that timed out. Before, Wi-Fi stayed on in those cases.
- **Download all covers** removes partial cover files straight away when stopped or interrupted by sleep.
- A **Download all** that finished cleanly shows its result briefly and closes by itself, so it doesn't interrupt reading; a result with failures still waits for a tap.

## Status bar optimization, 0.6.6

- **Less work per redraw.** KOReader redraws its bars on page turns, every minute for the clock, and when menus open or close. Vayana's reading times are now worked out once per page turn (and at most once a minute), not on every redraw.
- **Sync state updates by itself.** After an upload finishes, a failure, or a new highlight, the bottom bar's sync state updates straight away with a small partial refresh, instead of waiting for your next page turn. If you moved **Sync state** to the top bar, it still updates on the next page turn, because refreshing the top bar redraws the whole page.

## Top bar fixes, 0.6.5

- Vayana's top-bar text no longer runs into the next item (for example "3m45%") when KOReader's top bar shows no page number or page count.
- Switching between page and scroll mode moves **Session time** to the bottom bar and back; before, it disappeared in scroll mode until the book was reopened.

## Top status bar, 0.6.4

KOReader's top status bar (its **Alt status bar**) is off by default, so Vayana's session time showed at the bottom with everything else. Now:

- The first time you open a Vayana EPUB with the top bar off, Vayana offers to **turn it on**, once.
- **Tools → Vayana → Status bar → Top status bar → Show top status bar (EPUB)** turns it on or off at any time. It works like KOReader's own switch (bottom menu, gear tab, **Alt status bar**) and also applies to books you open later.

With it on, **Session time** shows at the top by default, next to KOReader's own top-bar items such as time and battery; KOReader's **Status bar** settings choose those. Move any Vayana item between top, bottom and off in the same **Status bar** menu. PDFs and scroll mode have no top bar, so top items show at the bottom there.

## Covers while the library is open, and a debug pass, 0.6.3

- **Covers fill in while you browse.** With the Vayana library screen open and Wi-Fi on, once the page you are looking at has its covers, the rest of the library's covers download quietly a few at a time. They show when you turn to their page. Closing the library stops it; turning to a page that is missing covers fetches that page first. **Download all covers** is still there to get them all in one go.
- **Download all keeps going through Wi-Fi drops.** If Wi-Fi goes away during **Download all books** or **covers**, the run waits and continues when the Kindle reconnects, instead of stopping with an error. A very large library that runs past three hours carries on by itself.
- **Fixed:** the library page and **Download all covers** could fetch the same cover at the same moment and spoil it. The page now waits while Download all covers runs.

## Optimization pass, 0.6.2

- **Faster library after a restart.** The saved library is read once and kept while it is unchanged, so going back to the Vayana library no longer re-reads and re-sorts it each time.
- **Lighter download-all runs.** Free space is checked at the start, every 10 books and whenever it gets tight, not before every book, and the progress shown in Connection and checks is saved every few seconds instead of after every cover or book, so there are fewer flash writes.

## Download all covers or books, 0.6.1

Normally the companion fetches only the covers on the library page you are looking at and the three books you are reading. To have everything ready offline, open **Tools → Vayana → Connection and checks** and choose:

- **Download all covers.** Fetches every missing cover thumbnail. They are small; they show the next time you open or turn a library page.
- **Download all books.** First shows how many books are missing, their total size and the Kindle's free space, and asks before starting. Books download one at a time, most recently read first; books already on the Kindle are skipped. Before each book it checks that there is room for it (twice its size plus 50 MB while it downloads and decrypts) and stops when the Kindle is nearly full.

Both run in the background while Wi-Fi is on, so you can keep reading. Reopen **Connection and checks** to see progress ("12 of 80 books"); tap the same button to stop. Finished downloads are always kept. Sleep or restarting KOReader interrupts a run, and it continues after the Kindle wakes and Wi-Fi is back. A book that fails is retried the next time you start; three failures in a row stop the run. Only one of the two runs at a time. Nothing downloads in bulk unless you start it.

## Finished books, bookmarks and Wi-Fi off, 0.6.0

- **Finished books.** Mark a Vayana book **Finished** in KOReader's Book status: from the end-of-book dialog, **Book status**, or **Mark book as finished**. The companion records the time it first sees this and sends it with the next position upload, automatic or manual, even if the page did not change; it also catches a book marked finished while closed, the next time it is opened. Android Vayana shows the book as finished after its next sync and keeps the earliest finish date it has (a re-read keeps the first finish). Marking the book as reading again only affects the Kindle. **Ratings are not sent:** the reading-progress data the Kindle writes has no rating field, so KOReader's stars stay on the Kindle.
- **Bookmarks.** Page bookmarks (KOReader's dog-ear) now sync both ways with Android Vayana, alongside highlights and with the same rules: one identity per bookmark, later edits win, deletions win and travel as tombstones. A Kindle bookmark uploads at its page's position, with its note; an Android bookmark is placed on the Kindle page holding its position (EPUB by position lookup, PDF by page number), with no text search. Turn both highlight and bookmark sync on or off with **Highlight sync**. Bookmarks made on the Kindle before 0.6.0 upload once, on the first sync after updating.
- **Wi-Fi off after closing a book** (Tools → Vayana, off by default). After you close a Vayana book, the companion sends your position, reading time, highlights and bookmarks, then turns Wi-Fi off the way KOReader's own menu does. It waits for the closing upload (or, with nothing to send, about five seconds) and for any download, sync or cover fetch; opening the Vayana library or another book before then keeps Wi-Fi on. An upload that fails stays queued for next time. Wi-Fi is shared, so anything else in KOReader that needs it has to turn it on again.

## Optimize and debug pass, 0.5.7

- **Faster library paging.** A page flip, filter or sort change, or cover refresh no longer checks every downloaded book on Kindle storage and re-sorts the whole library. The screen keeps both until it closes; opening the library again (after a download, removal or sync) checks afresh.
- **Lighter page turns.** The automatic-upload check after each page turn stops at once when an upload is already scheduled, and no longer builds and sorts the upload queues just to see whether they are empty.
- **Status bar switch.** Turning **Show all bottom bar items at once** off while KOReader's bottom bar was hidden could bring the bar back without re-laying out the page or remembering it. Both now happen.

## Remembered connection, 0.3.3

Enter the sync password once after this update. A successful unlock saves the validated connection using an atomic temporary-file replacement, separate from the backed-up library settings. Later syncs and KOReader restarts reuse it. Forgetting removes the saved connection permanently; locking applies to the current KOReader session. Host tests cover restart restore without the export, session locking, permanent forgetting, rejected malformed/oversize storage, and preservation of the previous credentials after a failed replacement.

## Book covers, 0.3.4

Visible library books automatically fetch their uploaded Android cover assets when online and connected. The first uncached page shows a cancellable cover-loading operation; subsequent visits use local thumbnails without network access. Only the current page (at most five distinct covers) is fetched. Original cover assets are limited to 4 MiB, authenticated and checksum-verified, then decoded to 160×240 PNG thumbnails in `settings/vayana-cache/covers/`. The displayed image preserves its aspect ratio. No whole EPUB download is required for covers. Books without uploaded covers, unavailable network, unsupported images or failed transfers keep a text card. Failed images wait 15 minutes before retrying in the same session. Temporary encrypted/plain image files are removed after each attempt. Host tests verify asset limits, decryption contract, thumbnail cleanup and widget composition; visual confirmation on Kindle remains pending.

## Reading-flow debug pass, 0.3.5

Opening a verified cached book now checks its latest cloud position when online; a failed connection still permits offline reading. Continue Reading for the already-open document returns to it without restarting the rendering engine. Choosing Keep Kindle position accepts the cloud revision you just reviewed, so later page turns do not immediately re-open the same conflict. Resume updates the local library progress too. Position uploads are held during resume prompts.

Foreground network waits are excluded from reading time. Cancellation/errors release the operation counter and restore reading, and background fork exceptions retain/retry queued state. Closing book details/connection panels and library send/refresh actions restores the current page's timer. Waking while the library or a resume prompt is visible does not start a reading timer. Regression coverage exercises these paths with the real plugin hooks; a live Android/Kindle round trip remains pending. Opening Vayana itself continues to show the cached library; Sync library refreshes the entire library explicitly.

## Lighter sync and download management, 0.4.0

- **Less network use.** Snapshot slices are write-once, so decoded slices are cached in `settings/vayana-cache/slices/` and reused while the manifest still references them; the manifest itself is cached per commit. A sync where nothing changed downloads only the branch pointer and the manifest. Unreferenced cache files are removed after each snapshot.
- **Fewer requests per upload.** File contents are sent inline in the Git tree request, so an upload takes four GitHub calls instead of six or seven.
- **Automatic retry.** If another device commits while the Kindle is publishing, manual and automatic sends re-read the repository and retry up to twice. A newer position from another device still stops for review instead of being overwritten.
- **Upload interval.** Automatic uploads default to every 10 minutes instead of every minute (see above).
- **Covers load in the background** instead of behind a "Tap to cancel" message.
- **Downloads.** Progress (percent and MB) while downloading and verifying; tap to cancel. **Remove download** in book details. Cleanup offer for books no longer in the library.
- **Books you're reading download automatically.** After **Sync library**, up to three of your most recent unfinished books download in the background while Wi-Fi is on. Turn this off with **Connection → Download books I'm reading**.
- **Companion check prompt.** If a saved connection exists but Check companion has not passed for this version, KOReader asks once at startup. Until it passes, Sync status explains that uploads are held.
- **Version.** The plugin version lives in `_meta.lua` and is sent in the GitHub User-Agent.

Host tests cover the slice cache, inline tree publication, race retry, orphan detection, download progress text, background workers, download cancellation and cleanup, removal, prefetch selection and the startup prompt. All of these still need confirmation on the Kindle.

## Debug pass, 0.4.1

- A download stopped by sleep, Lock connection or Forget saved connection no longer leaves its progress message up and uploads and reading time paused until restart. Its partial files are removed and a message explains it stopped.
- Partial files left by a worker that KOReader or the Kindle killed are removed at the next start.
- Background download of books you're reading looks only at your three most recent unfinished books, as described, instead of reaching further back past downloaded ones.
- Only a rejected branch update counts as another device syncing at the same time. A GitHub validation error is reported as such instead of being retried and described as a sync race.
- Changing the upload interval takes effect immediately instead of after the already scheduled upload.
- Download progress refreshes every four seconds to limit e-ink redraws. After Remove download, its confirmation shows on top of the library.
- The startup Check companion prompt waits until KOReader has finished starting.
- `_meta.lua` no longer sets `name`, which KOReader ignores and warned about at every start.

## About, 0.4.2–0.4.3

**Tools → Vayana → About Vayana for Kindle** (also in the Connection panel) opens a laid-out panel:

- the Vayana mark (`vayana-icon.svg`, the app icon in black and white) centred above the name, version and credits;
- a short description of what the companion does;
- a **Status** table: KOReader version, EPUB position sync support, companion check, connection (connected, locked or not set up), device name, automatic sync interval and background downloads;
- the licence in a small footer.

It never shows the repository name, token or passphrase. **Source code**, **Kindle guide** and **Support development** show QR codes to scan with a phone; closing a QR code returns to About. If KOReader cannot build the laid-out panel, the same information appears as plain text. The layout lives in `aboutview.lua`; the content in `about.lua`.
