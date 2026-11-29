# Vayana Reading Desk and Library implementation plan

Status: implementation handoff. Prepared 29 November 2026 from the current source in `C:\Projects\Vayana`. This is a proposed feature design; no application changes accompany it. All source paths below are relative to that Vayana repository unless explicitly qualified. The document is temporarily delivered in the BatteryWidget workspace; copy it to Vayana's `docs/` when implementation starts.

## 1. Product decision

Split the current Library home into two destinations:

- **Reading Desk:** the everyday home for continuing books, tracking today's reading, logging reading in other formats, and choosing what to read next.
- **Library:** the complete catalog and its existing search, filters, shelves, series, import, metadata, storage, and collection-management tools.

Replace the Library item in all navigation presentations with **Desk**. Keep the full screen title **Reading desk**. The other primary destinations remain Notes and Statistics. The desk has a permanently visible, labeled **Library** action, including when the user has no active books. Library remains a full destination with its own state, reachable in one tap rather than hidden in overflow.

Many books may be currently reading at once, in any supported format. There is no active-book limit, and starting one book never pauses or removes another. A running timer is a separate concept: the existing physical reading timer remains a single durable session, with its existing phone/watch ownership rules.

The desk uses Vayana's implemented Material 3 Expressive theme, typography, covers, surfaces, controls, density, motion settings, and E-Ink behavior. BatteryWidget's widget design rules do not define Vayana's in-app appearance.

### First release scope

Deliver the navigation split, all-format current-reading list, today goal and recent activity, existing physical timer, manual external-reading logging, Read Next, pause/resume/finish actions, responsive layouts, and preservation of existing settings/data. No audiobook player, new account system, multi-timer engine, recommendations service, or replacement catalog is required. Audiobooks are currently file-less tracked books read in another app; this release must support them honestly without implying playback exists.

## 2. Verified implementation starting points

| Existing source | Current responsibility and implementation implication |
| --- | --- |
| `feature/library/.../LibraryScreen.kt` | `LibraryRoute`, catalog UI, import actions, and embedded `TodayCard`. Separate composition rather than rewriting catalog behavior. |
| `feature/library/.../ReadingDashboard.kt` | Today card, daily goal, one local continue-reading candidate, finish-by plans, review counts, and Read Next state/actions. Its single `TodayState.current` is insufficient for the desk. |
| `feature/library/.../PhysicalReadingHomeShelf.kt` | Physical reading home section currently selects at most three books. Do not reuse its capped selector for the desk. Reuse its timer interactions and save/error behavior. |
| `feature/library/.../PhysicalReadingTimerController.kt` | Singleton durable timer, mutex, monotonic clock, reboot recovery, recoverable stopped session, and watch commands. Retain this controller. |
| `feature/library/.../ManualPhysicalReadingSession.kt`, `ManualPhysicalSessionDialog.kt`, `PhysicalSessionHistoryDialog.kt` | Existing manual physical-session validation and editing/history affordances. Generalize only the parts needed for external formats. |
| `feature/library/.../LibraryViewModel.kt` | Catalog state, source operations, sync, physical session actions, metadata, and many other responsibilities. Do not make the new desk depend on this entire ViewModel. |
| `feature/library/.../LibraryReadingTools.kt` | Smart-shelf selection and finish-by plans; reading-state predicates currently appear in multiple places. |
| `core/database/.../model/Book.kt` | `BookFormat`, `isOffline`, `tracksPages`, `hasStartedReading`, `isActiveForReading`, `isFinished`, `shownReadingPercent`, Read Next ordering, stable sync identity. |
| `core/database/.../repository/BookRepository.kt` | Existing progress, disposition, offline pages, completion, queue, and atomic physical-session mutations. `observeContinueReading()` intentionally selects a local file and serves existing widgets/shortcuts. |
| `core/database/.../repository/ReadingSessionRepository.kt` | Deduplicated sessions, overlapping-window observations, cumulative checkpoint writes, physical history, and sync merges. |
| `core/datastore/.../settings/SettingsModel.kt` | `DailyReadingGoalMinutes`, `TodayCardEnabled`, `ReadNextCapacity`, `StartScreen`, motion and other settings. SettingsRegistry is defined in this file. |
| `core/datastore/.../settings/ReadingToolsRepository.kt` | Existing finish-by plans. Preserve their keys and book identities. |
| `app/.../navigation/TopLevelDestination.kt` | Typed primary routes, destination registry, and owning-tab selection. |
| `app/.../navigation/VayanaNavHost.kt` | Navigation graph, shared transitions, Library-scoped ViewModel lookup, import-result routing, and tab transition logic. |
| `app/.../navigation/LibraryListDetailRoute.kt` | Catalog/detail arrangement. Current behavior explicitly reserves side-by-side panes for enabled wide landscape; portrait remains single pane. |
| `app/.../navigation/VayanaBottomBar.kt`, `VayanaFloatingBar.kt`, `VayanaNavigationRail.kt` | All navigation variants; Library-specific add-book/long-press branches need explicit audit. |
| `app/.../VayanaAppRoot.kt`, `MainActivity.kt`, `widget/AppShortcuts.kt` | Launch preference, external routes, cold/warm intent handling, and shortcuts. |
| `core/designsystem/.../theme/VayanaTheme.kt`, `MotionExtensions.kt`; `tokens/Spacing.kt`, `Radii.kt`, `Motion.kt` | Canonical runtime appearance and motion helpers. |
| `app/.../widget/ReadingWidgetSnapshot.kt`, `ReadingWidgetProjection.kt`, `ReadingWidgetProvider.kt` | Existing external reading projection. Preserve its v1 contract and library deep link. |

The `...` in these paths stands for `src/main/kotlin/com/vayana/<module package>/`. For example, the first path is `feature/library/src/main/kotlin/com/vayana/feature/library/LibraryScreen.kt`.

Older design briefs describe a fully local app without sync, while current source already contains sync and external integrations. Use current code and this feature specification for behavior; do not remove working integrations to match an older brief.

## 3. Information architecture and navigation contract

```text
Primary navigation:       Desk          Notes          Statistics
                           |
                    Reading desk
                    |-- Library button --> Library catalog --> Book details
                    |-- Current book ----> Reader / reading-log sheet / details
                    |-- Today's reading -> Existing Statistics destination
                    |-- Read Next -------> Full queue / book details
                    |-- Add to desk -----> Library in selection mode
```

### Routes and back behavior

1. Add a typed `TopLevelRoute.ReadingDesk`; replace the primary enum entry with `READING_DESK`. Keep `TopLevelRoute.Library` serialized identity and composable as the catalog compatibility destination; do not rename its wire identity to mean Desk.
2. Ordinary Library navigation pushes the catalog within the desk-owned flow. Back from Library returns to Desk with list/filter/scroll state intact. The bar shows Desk selected on both screens. Library receives a normal back affordance and title.
3. Opening a reader/detail from Desk returns to Desk; opening it from Library returns to Library. Do not force every book open through Library merely to obtain a ViewModel.
4. Tapping Desk from Notes/Statistics restores the desk-owned stack, including a previously opened Library. Reselecting the already selected Desk item returns to the Desk root; it does not erase catalog state or reset its filters. Implement and test this distinction explicitly.
5. Back from a deep-linked Library with no prior app history goes to Desk, then exits. Cold-start route builders seed the Desk root before the catalog. Do not rely on `popBackStack(Library)` succeeding when that entry was never created.
6. Preserve existing `vayana://reading-widget/library`, launcher Library shortcuts, import entry points, and search links as catalog destinations. Current/next widget links retain their existing contract; they must resolve a target or use their documented catalog fallback. A future `/desk` deep link can be additive, but is not necessary for the split.
7. Imports from Desk go to Library and display existing import progress there. Successful import does not automatically mark a book as currently reading. Offer **Start reading** after creation instead.
8. Preserve the floating bar's attachment and add-book menu on the catalog screen. On Desk, its add affordance opens **Add to desk** rather than silently launching a file picker. Long-press menu items must have ordinary accessible alternatives. Keep the navigation registry as the source of item order/labels.
9. Keep current app behavior for hiding navigation inside the reader and other immersive destinations.

### Start screen settings

Add `StartScreen.READING_DESK` and a Reading desk choice. Default new installations to Desk. Preserve existing explicitly saved `LIBRARY`, `NOTES`, `STATISTICS`, and `LAST_BOOK` meanings. `LAST_BOOK` retains its current opening rules, with Desk as its new empty/unopenable fallback. A legacy install with no persisted start preference follows the new default; a persisted Library choice still opens the catalog, with Desk as its back destination. Do not reinterpret a stored enum ordinal or rename the saved `LIBRARY` string.

Read the launch preference once as `VayanaAppRoot` currently does; changing it must not rebuild the navigation graph mid-session. Include the new setting in registry serialization, backup, restore, labels, and relevant settings search. Inspect the actual serializer before changing defaults or enumerations.

## 4. Current reading membership and state rules

The desk is a projection of the existing books, not a second collection/table that users must maintain independently. Do not create a `currentBookId` setting or duplicate progress/session storage.

### Shared membership predicate

Create `Book.isCurrentlyReading(finishedThreshold)` in `core/database` model/domain code and use it wherever the same classification is required. Start from the existing Library Reading filter:

```kotlin
isActiveForReading() && hasStartedReading() && !isFinished() &&
    (readingDisposition == "READING" || readingPercent < finishedThreshold)
```

Preserve these semantics for the first release. In particular:

- `ACTIVE` plus sufficient real reading activity joins automatically; the existing in-app five-minute start threshold remains intact.
- Explicit `READING` joins immediately, including an unstarted book at zero percent.
- `PAUSED` and `DNF` are excluded; they remain searchable in Library and in the existing status filters.
- Completed books leave current reading. Explicit Reading may override an automatic completion threshold, but it does not override an actual finish date.
- A local file is not required for membership. Physical, audiobook, other-device ebook, cloud-only, and missing-file books remain visible with appropriate actions.
- Repository observations exclude soft-deleted books. Deleted or purged records must never survive as stale interactive desk cards.

`todayLibraryState` currently has a different finish-date/last-read exception, and other helpers use `BookReadingState`. Before extraction, write characterization tests for these differences. Adopt the predicate above for Desk and Library Reading; reconcile dashboard/widget-specific exceptions deliberately rather than silently changing all readers. Re-reading a finished book continues through the existing explicit restart flow and its confirmation; viewing or opening it does not silently delete its completion history.

### Add, pause, resume and finish

| Action | Result |
| --- | --- |
| Add to desk / Start reading | Set explicit `READING` using existing disposition mutation; initialize start metadata through a repository transaction if absent. Do not set last-read activity or invent reading minutes just for joining. |
| Open an already active book | Open its appropriate destination; other active books stay active. |
| Pause book | Set `PAUSED`; retain progress, notes, sessions, dates and queue data. Card leaves Current reading after commit. |
| Resume paused book | Set `READING`; retain all progress/history. |
| Mark finished | Use existing completion transaction and rating affordance. Never reset progress/history first. |
| Stop reading / Did not finish | Use existing DNF action with optional reason; never represent it as a deletion. |
| Reset reading statistics | Existing separately confirmed destructive action in details; not a desk quick action. |

If a running/paused/stopped-unsaved timer belongs to a book being paused, finished, deleted, or removed from current reading, resolve that timer first with **Save session**, **Discard session**, or **Cancel** using existing controller flows. Never let the card disappear with an orphaned timer. Do not offer an Undo that pretends a remote save or discarded session can be reversed. Safe disposition Undo may restore the previous state only if that record has not changed again locally or through sync.

### Ordering and filters

Use a stable list, initially ordered by most recent actual reading activity, then start date, then stable ID. During one visible screen session, hold order steady while progress/checkpoints arrive. Insert newly joined titles deterministically and remove departed titles; apply recency ordering again on route re-entry or an explicit sort action. This prevents a running timer from moving cards under the user's finger.

Filters: **All**, **Ebooks**, **Audiobooks**, **Physical**. Ebooks includes local digital formats and `OTHER_EBOOK`. Show group counts and retain All as the default. Unknown/missing source availability is a card status, not another format. No horizontal carousel that makes the remaining books undiscoverable. Current reading always shows its full count and offers every matching book through a lazy vertical list/grid. Avoid an arbitrary three-book limit.

Keep Read Next separate. Starting a queued book uses the existing queue-consumption behavior if one exists; characterize it first, and otherwise remove the queue flag atomically when explicit Start reading commits. Mere viewing of details does not consume the queue. If an existing book is both queued and currently reading, retain stored data and suppress the duplicate from the desk queue preview. Never evict another queue entry as a side effect of starting a book.

## 5. Screen design

### Compact portrait layout

```text
Reading desk                         [Search] [Settings]
Your reading, in one place            [ Library  → ]

Today                                         [Edit goal]
18 of 30 min                                  12 min left
[ existing family progress treatment                 ]
Reading 12 min · Listening 6 min               [Details →]

[ recoverable active timer, when present              ]

Currently reading  4                          [Add book]
[All 4] [Ebooks 2] [Audiobooks 1] [Physical 1]

[cover] Book title                         [More]
        Author · Ebook
        42% · Last read today
        [Continue reading]                  [Details]

[cover] Another book                       [More]
        Author · Physical · p. 84 of 310
        [Start timer]                       [Log reading]

Read Next                                      [View all]
... existing queue styling, up to three preview rows ...

[             Desk       Notes       Statistics          ]
```

The subtitle is optional if it adds crowding; the Library button is not. Reading/listening breakdown appears only when trustworthy attribution exists. A disconnected or uncertain source must not be rendered as a measured zero.

### Section priorities

1. Header and Library access.
2. Today goal summary, unless the user previously disabled the Today card.
3. Active timer/recoverable stopped-session card, shown independently of the goal card and format filter.
4. All currently reading books.
5. Read Next preview and existing finish-by information where applicable.
6. Compact review shortcuts for words/highlights, reusing existing behavior. Do not force users through them before reaching books.

The first current-reading card should remain reachable without a wall of charts or promotional hero content. Statistics owns the full history/heatmap experience. No automatically rotating hero or oversized single-book spotlight.

### Current reading card

Use the existing cover renderer and generated-cover fallback. Cover, title, author, format chip, progress, last activity, one primary format-specific action, and overflow are the core content. Card title/cover open details; the clearly labeled primary button resumes/logs reading. Avoid conflicting nested click handlers. Metadata may use two title lines by default, more at large font scale; author and status wrap before controls shrink.

Optional supporting line: finish-by target and required pages/minutes per day from the existing planner. Label rate-derived time estimates with **Estimated**; omit them when there is insufficient history. Borrowed physical books may show the existing due-date status. Do not add percentages, chapter names, or listening duration unless the relevant source supplies them.

| Book capability | Primary action | Secondary action and display |
| --- | --- | --- |
| Local readable digital source | Continue reading | Details; progress from real locator. Existing TTS remains a reader feature. |
| Cloud-only digital source | Download to read | Use existing download progress/retry and storage errors; do not open a nonexistent file. |
| Missing local source | Locate file / existing recovery action | Preserve active membership and progress. |
| Physical | Start timer; Resume timer if this book owns it | Log reading; page progress when total is known. Existing Home Library catalog metadata remains read-only. |
| Audiobook entry | Log listening | Update progress; labeled Audiobook and Read outside Vayana. No play button or fabricated player state. |
| Other-device ebook | Log reading | Update pages/progress using supported external-book controls. |

Overflow contains Details, Change reading status, relevant progress/history, and finish-by planning. Source editing, deletion, file sharing, and bulk organization remain in catalog/details. Current-reading selection is not a hidden long-press-only feature.

### Add to desk

Open Library with an explicit, restorable `ADD_TO_DESK` mode; preserve the ordinary catalog filter/sort/scroll snapshot. Show searchable eligible books, format filters, and the existing add/import entry points. Already-current books show **On desk** and cannot be added twice. Selecting an eligible book shows **Start reading**, not an immediate reader launch. A committed add returns to Desk, reveals the card, and announces success. Cancel restores the prior screen without mutations. Starting a finished book delegates to the existing restart confirmation; never silently erase statistics. Add-mode UI state belongs in navigation/SavedStateHandle, not global catalog preferences.

### Goal and recent activity

Reuse `DailyReadingGoalMinutes`, including its existing validation/range and zero/off semantics. Edit goal opens the existing setting control in a sheet/dialog. Do not create a second desk-only goal. When no goal is set, show today's logged time and **Set daily goal**. When reached, show **Daily goal reached**, actual total, and a clamped visual progress indicator; excess time still appears in text. No confetti or automatic modal.

Tapping Details opens Statistics in the daily context if supported, otherwise its existing landing screen; adding a typed daily focus parameter is preferable to a new statistics screen. A small optional activity list shows recent saved sessions, format, source and duration, with a View all action. Do not display unsaved timer time as a completed session.

### Empty, loading and error states

- Empty library: **Your desk is ready** with Add a book and Library; no invented goal progress. Existing goal setting remains available.
- Nonempty library, no active books: **Choose what you’re reading** and Browse Library. Show saved today totals even if the completed book has left the desk.
- Empty format filter: **No audiobooks on your desk** and Add audiobook; retain other format tabs and counts.
- Loading: stable header/Library button and restrained placeholders; E-Ink uses static Loading text. Do not briefly show an empty state before first database emission.
- Repository failure: retain last successful content, mark it unavailable/stale where necessary, provide Retry. Never treat failure as an empty catalog or zero minutes.
- Sync/source failure: show local data and existing per-source status; retry targets the failed operation. Do not block every book for one failed download or unavailable Home Library provider.
- Finished book: remove after commit and offer existing rating flow without forcibly navigating away. Keep active filter and focus sensible.

### Larger windows and accessibility

Use the actual content width after rail/insets, not a device name. Compact widths use one lazy list. At existing medium/expanded breakpoints use a two-column reading-card grid and a bounded supporting column for Today/Read Next where room permits; preserve reading order and avoid a second giant catalog. Honor the current portrait single-pane and enabled landscape list/detail policy. Do not introduce automatic portrait detail panes.

Use `Paddings`, `Spacing`, `Radii`, `Sizes`, existing density and cover-size conventions. Baseline screen/card padding is the existing 16dp token, gaps use 8/12/16/24dp tokens. Use `surfaceContainerHigh` for Today as its current code does, existing neutral card surfaces, primary accents on actions/progress, secondary container for format/status chips. Theme changes must come through `VayanaTheme`, including dynamic color, softer dark, true black and color intensity. Do not hard-code a paper color from the older brief.

Support 200% font scale, long/localized titles, RTL, TalkBack and keyboard focus. Touch targets at least 48dp, or the established 56dp E-Ink treatment. Name every progress indicator and action with the book title where needed. Keep focus on a neighboring card or section header when a card disappears. Use labels/icons as well as color for format, errors and completion. The Library button and final card must clear fixed/floating navigation and system insets using the existing inset helpers.

## 6. Motion specification

Use `MotionExtensions.kt` and the current expressive `MotionScheme`; do not add independent animation libraries or raw infinite transitions. `Durations.short/medium/long` currently mean 120/220/350ms. Existing helpers adapt these for reduced motion, Motion Off and E-Ink.

| Interaction | Full motion | Reduced motion | Off or E-Ink |
| --- | --- | --- | --- |
| Primary tab change | Existing `vayanaNavTabEnter/Exit`, preserving directional order | Existing effects-only fade | Immediate replacement |
| Desk → Library/details and Back | Existing `vayanaNavEnter/Exit` and pop helpers | Existing reduced transition | Immediate |
| Book cover → details/reader | Existing shared-cover infrastructure and source identity; only when both endpoints support it | Fade without spatial travel | No overlay animation |
| Add/pause/finish card | Stable-key item placement, restrained fade/size transition around 220ms; no whole-list cascade | Fade only, no reorder travel | Immediate layout update |
| Filter change | Preserve header, replace list via existing content transform; no large lateral slide | Short crossfade | Immediate |
| Goal progress | `vayanaTween` from last rendered value; no replay from zero after recomposition | Short non-bouncy change | Set final value |
| Goal reached | One local badge color/check change; no full-card flood | Small effects transition | Static reached state |
| Timer controls | Reuse controller card's content transform; button state changes after acknowledgment | Fade | Static |
| Sheets/menus | Existing expressive sheet/menu behavior | Existing reduced behavior | Static appearance |
| Press feedback | Existing `vayanaPressScale` where used, ripple per theme | Existing helper behavior | E-Ink has no ripple or animated press |

Do not animate numerical time every second through rolling digits. Timers may update visible text using the existing cadence, but surrounding layout stays stable. Motion does not trigger persistence, infer completion, or delay a committed action. Ignore late animation completions after navigation; business state belongs to repositories.

Extend `BookOpenTransitionSource` with a desk source as needed, and give shared elements an identity including origin plus stable book identity. The same book may appear in Library, Desk and Read Next, so an ID-only key can collide. Compose only the participating shared endpoint; use ordinary navigation if a counterpart is absent or a cover fails to load. Profile item-placement and shared transitions against large active lists; never animate a full-library measurement.

E-Ink uses existing monochrome surfaces, outlines, static progress and visible nav labels. No shimmer, wavy continuous animation, translucent motion trail, or second-by-second full-card invalidation. Respect the existing audio-features setting when offering audio-specific integrations; the tracked audiobook metadata remains visible even without a player.

## 7. Code architecture

### Keep the first implementation within the existing feature module

Add `ReadingDeskRoute.kt`, `ReadingDeskScreen.kt`, `ReadingDeskViewModel.kt`, `ReadingDeskModels.kt`, and small reusable card/section files under `feature/library`. This avoids a new feature module that must depend back on library internals. Separate route orchestration from stateless screen rendering. Module extraction can follow later when shared book actions have a clean API; it is not a prerequisite.

Proposed responsibilities:

```text
ReadingDeskRoute
  lifecycle-aware state collection + navigation callbacks + snackbar/sheets
ReadingDeskViewModel
  combines narrow book/session/settings/timer flows; dispatches commands
ReadingDeskScreen
  immutable render state + callbacks; no repository or filesystem calls
ReadingDeskSelector
  pure membership, format filters, capability mapping and stable order
ReadingActivitySummary (shared domain service)
  local-day clipping, persisted totals, breakdown, coverage/source state
BookReadingActions (small injectable action service where needed)
  shared start/pause/resume/finish and external log validation
```

Use `ResolvedBooks`/existing resolved availability for card capabilities and covers. Prefer narrow projections as the data set grows; don't read source files or parse whole ebooks to render a desk card. Retain lightweight book progress updates while active; do not construct the catalog's bulk/sync/import machinery just to show Desk.

### State and event contract

Suggested state, illustrative rather than a required API signature:

```kotlin
data class ReadingDeskUiState(
    val loadState: DeskLoadState,
    val today: TodayReadingUi?,
    val timer: DeskTimerUi?,
    val currentBooks: List<DeskBookUi>,
    val currentCount: Int,
    val selectedFormat: DeskFormatFilter,
    val formatCounts: Map<DeskFormatFilter, Int>,
    val readNext: List<DeskBookUi>,
    val pendingBookIds: Set<Long>,
    val notices: List<DeskNotice>,
)
```

Model loading/error/empty distinctly. `TodayReadingUi` carries saved seconds, optional unsaved timer seconds, goal, date/zone, optional truthful breakdown and freshness; never encode all these states in zero. Keep full selection data separate from the filtered list. Persist selected format, scroll anchors, expanded cards and sheet draft identity with SavedStateHandle/rememberSaveable as appropriate. Resolve Book IDs against fresh repository state when executing actions.

Expose state with `stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), ...)`, following current code, and collect with `collectAsStateWithLifecycle`. Run grouping/sorting and time reduction on `DispatcherProvider.default`; IO goes through repository dispatchers. Cancel subscriptions when not visible. Use one shared local-day clock/change flow, not a minute loop per card. Timer UI cadence must not cause a book-list sort or database write.

Use explicit commands such as StartReading, PauseBook, ResumeBook, FinishBook, LogExternalSession, RetryDownload and ChangeGoal. Suppress duplicate taps per book/action; catch failures, rethrow coroutine cancellation, and retain drafts on errors. Navigation fires only when the associated mutation succeeds. One-shot messages need an acknowledged event contract so recomposition neither repeats a toast nor loses a failed-save indication.

### Share book-detail actions without hidden Library dependencies

`VayanaNavHost.libraryEntryOr` / `sharedLibraryViewModel` currently look for a Library entry and otherwise fall back. A desk-origin detail must not instantiate a second heavyweight LibraryViewModel with duplicate sync/launch observers accidentally. Introduce a desk-owned reading graph scope for shared book operations, or extract the narrow action services and make detail dependencies explicit. Prefer the latter where practical; keep catalog view state scoped to the catalog. Test cold deep links, desk-origin details and two-pane details separately.

### All-format progress and logging

Preserve `recordPhysicalReadingSession` and its atomic/idempotent behavior. Add a general repository operation for externally read books rather than calling `updateLocator` with a fake reader locator:

```kotlin
// Proposed API; adapt concrete types to existing repository conventions.
suspend fun recordExternalReadingSession(
    bookId: Long,
    sessionSyncId: String,
    startedAt: Long,
    endedAt: Long,
    activeSeconds: Long,
    activeIntervals: String?,
    listenedSeconds: Long,
    progressUpdate: ExternalProgressUpdate?,
)
```

Validate that the book still exists and `format.isOffline`; positive duration, ordered timestamps, no future-completed logs, bounded duration within the supplied interval, and consistent activity intervals. Pages apply only to `tracksPages`. Audiobooks accept optional user-entered percentage using existing `readingPercent`; they do not require invented page totals. A dedicated `updateOfflineProgress` action should update that percentage without changing a digital locator. Validate finite 0–1 values. No progress entry means leave existing progress unchanged.

Save session and book time/start/activity/progress in one database transaction. Reusing the same session sync ID cannot increment totals twice. Do not rewind a newer progress checkpoint when entering an older session; mirror `ManualPhysicalReadingSession.updatesProgressByDefault`. Audio manual logs set listening attribution; total session duration already includes it, so never add listened seconds again to total time. External-ebook and physical manual logs record reading time. When a format/source lacks a reliable split, show total only.

Generalize validation/storage internals behind the existing physical API, keeping its existing callers and watch protocol stable. The desk reuses the physical timer for physical books only in this release. Audiobooks and external ebooks have manual logging and progress updates; a general multi-format timer is a separate future feature.

The log sheet has book/format, date, start or end time, duration, optional appropriate progress, and a clear Save. Let users log time without entering pages. Provide a review step for a log overlapping an existing timer/session so the user can correct it rather than unknowingly double-log. Session history must allow correction/deletion for newly supported formats with the same tombstone/idempotency rules as physical sessions; do not launch an external-log feature whose mistakes cannot be corrected.

No new persisted audiobook duration or playback-position columns are required for this scope. If implementation adds those later, it must include Room migration, entity/domain mapping, sync record/version compatibility and backup round-trip tests; the UI must not assume those fields already exist.

## 8. Daily goal accounting and live timer accounting

The current Today dashboard uses `observeSecondsSince(day.start)`, whose documented boundary is session start time. It can miss a session that began yesterday. Build a shared daily summary over overlapping sessions and the existing `ReadingIntervals` clipping convention, not a second desk-specific sum.

1. Compute half-open `[local midnight, next local midnight)` using the same injected Clock and ZoneId; never assume every day has 24 hours.
2. Observe overlapping sessions; include deduplicated synced records. Clip `activeIntervals` where present. For legacy rows without them, prorate duration by temporal overlap as `WearDailyProgress.clippedSeconds` does and identify that legacy attribution as approximate in detailed history.
3. Preserve existing counted-session semantics: deduplicate by stable session identity, then sum the clipped saved durations. This feature does not silently redefine historical totals as the wall-clock union of different books' sessions. Warn about possible duplicate manual entries before save; a later overlap-normalization policy would require a separate cross-surface migration decision.
4. Listening is a subset of session duration, not additional time. An attributed breakdown must sum to the total or include an explicitly unclassified remainder. Do not prorate listening across active intervals more precisely than the data supports.
5. Show live/unsaved timer time separately, labeled **In progress** or **Not saved**. It does not count toward achieved-goal notifications or saved streaks until committed. If a combined progress preview is shown, distinguish the provisional segment and retain numeric saved time.
6. On save, reconcile by the same timer/session sync ID so the provisional segment disappears as the persisted segment appears. No frame may count both. The existing watch included-ID/receipt logic remains authoritative for delivered watch sessions.
7. On date/zone change or foreground resume, rebuild the window and resubscribe. No polling while the desk is stopped just to maintain an invisible daily total.

Extract the clipping/summary logic into a layer available to the current consumers without a database → Wear dependency. `core/common/ReadingIntervals` is the existing low-level candidate; repository-dependent aggregation can live in `core/database`. Use a compatibility wrapper from Wear if extracting its function. Migrate Today/Desk and the relevant Statistics/widget daily totals to the same accounting helper where they claim the same metric. Keep metric differences explicit where Statistics intentionally groups by session start date. Add midnight tests before changing any totals.

## 9. Settings, migration, sync and external compatibility

- No new current-reading table or destructive Room migration. Existing book dispositions and progress populate Desk immediately on upgrade, including physical and audiobook entries.
- Keep `TodayCardEnabled` as the existing preference identity; reword/move its settings UI to **Show Today on reading desk**. A previously disabled card stays disabled. Library stops rendering the dashboard regardless, while timer recovery remains visible on Desk.
- Keep daily goal, Read Next capacity/order/pins, plans, metadata ownership, library filters/density/cover choices, notes and deleted records intact.
- Use session/book stable sync IDs for cross-device references; local database IDs are navigation references only. Keep existing disposition conflict timestamps and merge semantics. Do not rewrite last-read timestamps to influence card order.
- Existing Home Library catalog metadata remains owned by its provider. Vayana reading/session overlays can be edited only through already permitted repository paths. Verify add/pause/log on mirrored physical titles without writing back catalog fields.
- Preserve ongoing timer preferences, boot recovery, unsaved stop logs and watch receipt state. A UI refactor must not clear `physical_reading_timer`.
- Keep `observeContinueReading()` semantics for existing local-reader consumers. Add a shared all-format desk selector; do not change a public local-reader helper to return an audiobook that cannot open.
- Preserve the BatteryWidget provider v1 shape, security, sharing setting, snapshot freshness, covers and invalidation. Its single `currentBook` remains the documented compatibility projection; do not serialize an arbitrary array under it. If an all-format continuation projection is later desired, version it independently. Library aggregate counts should use compatible shared state rules.
- Update backup/import settings validation for `READING_DESK`, preserving unknown-value fallback. Use a fresh restore fixture plus an older backup fixture. No user-data resets to test this feature.

## 10. Implementation sequence and concrete completion gates

### Phase 1 — Characterize and extract shared reading rules

Read the files in section 2 and current repository instructions. Record the worktree state and preserve unrelated edits. Add membership/ordering/capability tests before extracting duplicated predicates. Identify current queue consumption, completion threshold, re-read behavior, session mutation transactions and settings enum serialization. Extract `isCurrentlyReading` and the pure desk selector; leave existing widget-specific continuation behavior intact.

Gate: All-format membership tests pass, existing Library Reading selection remains compatible, and no session/book data changes occur merely by observing the selector.

### Phase 2 — Shared daily summaries and external logging

Implement local-day clipping with Clock/Zone injection, idempotent external-log transaction, applicable progress changes and external-session correction/deletion. Keep the physical wrapper/controller/watch protocol stable. Add history/log sheet reuse and error recovery before connecting cards.

Gate: Midnight/DST, saved-versus-unsaved, retries, older-session progress, sync deduplication and external-session correction tests pass. Existing physical timer tests still pass unchanged or with justified additive assertions.

### Phase 3 — Stateless desk UI and focused ViewModel

Implement immutable models, selector, lifecycle flows, Today section, all-current list, format cards, active timer, queue preview, review shortcuts, and empty/error states. Use fake previews for zero, one, four mixed-format, and fifty active books. Wire actions through repositories and the existing timer controller, not catalog UI callbacks with hidden side effects.

Gate: Desk works directly from a test route without creating LibraryViewModel, all formats have truthful actions, and every active book is reachable.

### Phase 4 — Navigation split and catalog separation

Add Desk route/registry entry; retain Library route. Update start defaults, back behavior, selected-tab ownership, floating/rail/bar branches, long-press actions, add flow, import routing, shortcuts and external links. Remove Today/physical-home/queue dashboard duplication from Library while keeping catalog filters, existing reading-status filters and tools. Make detail action dependencies explicit.

Gate: Desk → Library → details → Back returns correctly; existing Library deep links still open the catalog; reader return paths, imports, process recreation, rail and floating-bar actions all work.

### Phase 5 — Motion, adaptive layout and accessibility

Connect existing motion helpers, collision-safe shared-cover source IDs, inset handling and landscape pane behavior. Verify reduced/off/E-Ink states and large fonts. Fix card movement/focus issues before enabling animations broadly.

Gate: No continuous animation or ripple on E-Ink, no hidden book/action at 200% font, no unstable list order during checkpoints, no overlap with navigation, and normal/slow-animation captures show correct transitions.

### Phase 6 — Compatibility, tests and handoff

Run affected module tests/build/lint and targeted app navigation tests. Test an in-place upgrade with existing mixed books, goal settings, queue, notes, paused/DNF/completed books, timer state and sync fixtures. Update `docs/PRODUCT_SPEC.md`, `docs/DECISIONS.md`, README navigation description and relevant design notes to describe Desk/Library ownership. Keep older mocks clearly subordinate to implemented behavior.

Gate: Acceptance checklist below is satisfied, validation results and any limitations are recorded, no destructive setup was used, and no unrelated widget/app behavior was changed.

## 11. Verification matrix

| Area | Required cases |
| --- | --- |
| Membership | Explicit READING at 0%; ACTIVE before/after five-minute threshold; physical date/page/session; audiobook with zero/unknown progress; external ebook; PAUSED; DNF; finished; deleted; synced progress; configured threshold; explicit restart. |
| Many books | 0/1/4/50/200 current books; no hidden cap; mixed filters/counts; duplicate queue suppression; no movement during active interaction; deterministic sort ties. |
| Actions | Add twice, pause/resume, finish, external log, correction/delete, failed write/retry, stale selected book, remote deletion, download fail/retry, missing source, source ownership. |
| Time | Midnight-crossing sessions, 23/25-hour DST days, time-zone change, zero goal, goal overrun, partial-minute rounding, paused intervals, legacy prorating, listening subset, duplicate synced session. |
| Timer | Active timer visible outside filter; second book start does not overwrite it; navigation/background/process death; reboot recovery; stopped-unsaved save failure; phone/watch ownership; delayed acknowledgment; no double count on save. |
| Navigation | Fresh launch, explicit Library start preference, LAST_BOOK fallback, all three nav presentations, reselect behavior, system Back/predictive Back, details/reader return origin, cold/warm external links, import result and add-mode restoration. |
| Visual/accessibility | Light/dark/softer dark/true black/dynamic color; density settings; 320dp narrow phone; landscape/tablet/foldable resizing; 200% font; RTL; long title; absent cover; TalkBack, keyboard focus and reduced/off/E-Ink motion. |
| Continuity | Old/new backup restore, existing IDs/queue/plans/goal/card visibility, reading-progress sync, Home Library mirror, widget provider schema/security/deep links, unaffected local continue-reading shortcut. |

Add meaningful pure tests near `feature/library/src/test`, core model/summary tests near their owning modules, repository transaction tests using the existing Room/Robolectric fixtures, and navigation/UI tests using the app's supported setup. Reuse `LibraryReadingToolsTest`, `ManualPhysicalReadingSessionTest`, `ReadingSessionSyncTest`, `NarrowLibraryObserversTest`, `ReadingSessionCheckpointSyncTest`, and widget snapshot/time-chart tests as regression anchors. Verify exact existing Gradle task names and test infrastructure rather than assuming every module supports the same instrumentation runner.

Suggested initial commands, subject to that task check:

```powershell
.\gradlew.bat :feature:library:testDebugUnitTest :core:database:testDebugUnitTest :core:datastore:testDebugUnitTest :app:testDebugUnitTest
.\gradlew.bat :app:assembleDebug :app:lintDebug
```

Install updates in place with `adb install -r`; never uninstall or clear app data. Build test APKs separately and run targeted `adb shell am instrument` tests rather than connected-device tasks that uninstall on cleanup. Use isolated fixtures/hosts and do not alter existing user widgets or books. Compare preserved data/settings before and after the upgrade without exporting private content into logs.

Performance checks should compare observer/query counts, recomposition frequency and frame timing under the same seeded dataset/device conditions. Expect no per-card clocks, no parsing during list composition, and no duplicate launch sync merely from visiting Desk. Report measurements; do not claim battery or speed improvements from structure alone.

## 12. Acceptance checklist for the implementing session

- [ ] Desk replaces Library in bottom, floating and rail navigation; Notes/Statistics remain.
- [ ] Library is one labeled tap away from every desk state and retains its full catalog capabilities.
- [ ] Multiple books across all supported formats appear concurrently without replacing one another.
- [ ] Every displayed book has an honest primary action; audiobook tracking does not imply a new player.
- [ ] Membership, Library Reading filtering and counts follow documented compatible rules.
- [ ] Daily goal reuses existing settings; saved and provisional time are distinguishable; midnight attribution is tested.
- [ ] Existing physical timer/watch recovery remains intact; external manual sessions can be saved and corrected safely.
- [ ] Start preferences, reader/detail back paths, imports, shortcuts and Library deep links remain coherent.
- [ ] Current-reading cards, Today, queue and timer sections follow existing Vayana tokens and all motion profiles.
- [ ] Empty/loading/failure states, large text, E-Ink and large/narrow layouts are verified.
- [ ] Upgrade/backup/sync fixtures preserve all existing data and settings; no resets or uninstall-based testing occurred.
- [ ] Affected tests, lint/build results, screenshots/motion captures and remaining limitations are attached to the implementation handoff.

## 13. Prompt to begin the next Codex session

> Work in `C:\Projects\Vayana`. Read repository instructions and `docs/VAYANA_READING_DESK_IMPLEMENTATION_PLAN.md` (or the supplied copy) before editing. Implement the Reading Desk / Library split described there, using current Vayana UI components and motion helpers. Desk becomes the primary navigation destination; Library remains the full catalog one tap away. Support multiple concurrently active books across digital, physical, external-ebook and audiobook formats. Preserve existing progress, sessions, sync, timers/watch ownership, settings, backups and external routes. Inspect the current worktree and preserve unrelated work. Follow the phased gates and test matrix, keeping application updates in place with `adb install -r`. Do not introduce an audiobook player or a separate source of current-reading truth. Start by characterizing membership, queue consumption and daily/session accounting; then implement shared rules and focused desk state before navigation/UI changes. Record validation and concrete limitations in the final handoff.
