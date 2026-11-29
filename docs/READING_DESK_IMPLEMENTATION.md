# Reading Desk implementation

Implemented in Vayana on 29 November 2026. The detailed product plan is in `VAYANA_READING_DESK_IMPLEMENTATION_PLAN.md`; this file records the delivered implementation and verification scope.

## Delivered behavior

Desk is the first primary navigation destination. Library remains the full catalog, with its existing serialized route and launcher/widget links, and is available from the fixed Desk toolbar. Existing explicit Library launch choices still open the catalog; new or unset preferences default to Desk. Notes and Statistics remain primary destinations.

Current reading uses existing book state across digital, physical, audiobook and other-device ebook formats. It has no three-book cap. Explicit Reading joins immediately, while automatic digital membership retains the existing five-minute start threshold and completion-threshold rules. Paused, DNF, finished and deleted books are excluded. Starting a book consumes its Read Next entry atomically without inventing reading time.

Book cards have a larger cover, readable title/author, localized format, applicable page/percentage progress, last-read date, and one compact inline primary action. Details, history, pause and finish are in an accessible overflow menu. Physical cards additionally offer manual logging through the overflow menu. The existing durable physical timer and watch ownership protocol remain authoritative; its active controls stay visible independently of format filtering.

The UI reuses Vayana theme roles, fonts, shape/spacing tokens, motion helpers and E-Ink progress rendering. It uses an adaptive card grid, wrapping controls, per-format counts, a compact Today menu, and a fixed Library action. The toolbar avoids duplicating the app shell's status-bar inset. Cover transitions use a distinct Desk source identity.

Manual audiobook/other-ebook logs use Material date/time controls and numeric duration/progress fields. The repository commits sessions, totals and optional progress together, deduplicates retries, respects reading-reset tombstones, and does not rewind a newer progress checkpoint for an older log. Listening is included in duration rather than added to it again. Session deletion requires confirmation and writes a sync tombstone; corrections can be made by deleting and re-recording a log. Physical logs retain their existing date/page controls.

The daily goal retains its existing settings key and 0–180 minute range in five-minute steps. Today now observes overlapping sessions and uses the existing interval-clipping helper for local-day boundaries, including legacy prorating. Audiobooks remain externally read entries; no audio player was added.

## Code map

- `feature/library/.../ReadingDesk.kt`: focused ViewModel, desk composition, filters, logging/history/goal dialogs and timer integration.
- `feature/library/.../ReadingDeskBookCard.kt`: reusable card layout, primary action, metadata and overflow.
- `feature/library/.../ReadingDashboard.kt`: reused Today/queue components and midnight-aware day totals.
- `core/database/.../model/Book.kt`: shared `isCurrentlyReading` predicate, also used by the catalog Reading filter.
- `core/database/.../repository/BookRepositoryImpl.kt`: atomic external session writes and explicit reading-state updates.
- `app/.../navigation/`: Desk route, primary destination registry, catalog return action and shared cover transitions.
- `core/datastore/.../settings/SettingsModel.kt`: additive Reading Desk start preference, preserving existing values.

The existing shared Library ViewModel is scoped to Library when available, or to the Desk entry for desk-origin details, so repeated detail visits reuse its operations. The new Desk screen itself has its own ViewModel.

## Verification

- Library: 306 tests, zero failures/errors.
- Database: 38 tests, zero failures/errors.
- Settings: 9 tests, zero failures/errors.
- Total: 353 tests; database/settings tasks reused valid up-to-date results.
- Debug APK assembled successfully and installed with `adb install -r`.
- Phone preview confirmed five existing mixed-format current books, the fixed toolbar and optimized card actions.
- No books or sessions were edited during the phone check. Repository tests use isolated in-memory Room fixtures.
- Additional on-device navigation checks were stopped because another instrumentation run was using the phone; no exhaustive tablet, E-Ink, large-font or light/dark device matrix is claimed.
- Lint passed on the final source: 0 errors, 44 warnings and 1 hint. Report: app/build/reports/lint-results-debug.html.

Lint also exposed an existing Overview widget API-level check that was implicit through a nullable layout value. The call now has an explicit Android 12 guard, preserving its intended older-device behavior.

## Follow-up verification

Run the remaining navigation and adaptive/accessibility matrix from the detailed plan when the device is available without competing instrumentation. In particular, exercise cold/warm catalog links, saved catalog scroll/back behavior, all navigation presentations, shared-cover transitions and timer recovery under process recreation. Keep all app updates in place and use isolated fixtures rather than changing existing user books or widgets.

## Not reading status

The book-card overflow now offers Not reading. It saves the explicit NOT_READING disposition and removes the book from Currently reading without deleting its Library record, progress, dates or sessions. The status is also available in the book status editor and preserved by portable progress/backup parsing. It does not trigger percentage-based automatic completion; actual completion history remains intact. An unsaved timer belonging to the book must be resolved before its status changes.

Follow-up validation passed: 309 Library tests and 48 backup tests, plus debug APK assembly. The update was installed with adb install -r. Tests cover all-format Desk exclusion, retained progress/session data, completion-threshold classification and portable status parsing. No existing book was changed during the on-device menu check.

## Expressive Desk styling

The Desk now follows Statistics' extra-large surface shapes, stronger section/value typography and tonal icon treatment. Format selection uses the same M3 Expressive connected-toggle shapes as Statistics, with a static outlined chip alternative for E-Ink. Book cards retain compact inline actions, add tonal format badges and role-based progress accents, and reuse the app's grouped VayanaDropdownMenu for actions and reading states. Today uses a stronger value hierarchy, a tappable goal badge and the same grouped menu pattern. Dialogs reuse the tonal icon treatment from Settings and book details.

Card placement/fades and cover press feedback use the shared motion helpers. Reduced motion removes placement travel, while Motion Off and E-Ink omit these animations. No decorative background loops or new polling were added.

Validation: debug APK and 309 Library tests passed. Phone screenshots reviewed; the Physical filter showed one matching card, the grouped menu retained Not reading/Pause/Finish, and the All filter was restored without changing book records. The refined build was installed with adb install -r.


## Hero card design update

The hero now uses a tappable Goal text label, equally sized Watch/options circles, a large minutes-read headline and the M3 wavy daily-target line. The previous progress ring is removed. Last 7 days shows the same oldest-to-today reading totals as a line graph, bar graph or seven-circle heatmap; tapping the chart or its labeled view button cycles modes. The view choice uses saved UI state, and every day has a visible minutes label and an accessible full-date summary.

The existing session subscription now covers seven local calendar days. Each day clips active intervals at its local midnight boundaries, including DST changes; Today uses the final day's total. No additional polling or session writes were added. Chart crossfades follow app motion settings, snapping on E-Ink and Motion Off. Monochrome E-Ink uses fill area rather than translucent color to distinguish heatmap levels.

Validation: 26 targeted tests passed, including five new tests for empty days, year boundaries, midnight splitting, paused intervals, window clipping and DST. Debug build installed on the Pixel, and all three chart views were checked with identical seven-day totals. No reading records or goals were modified during verification.

Line and bar views now use an edge-to-edge graph-paper grid inside one rounded border, with stronger day guides and thin subdivisions. The line uses straight segments. A dotted tertiary guide and legend show the average of all seven days, including zero-reading days; the vertical range leaves room above the maximum for labels. Numeric labels sit beside points/above bars, while heatmap numbers are unboxed and choose contrasting text colors. Heatmap keeps its filled, borderless surface. The goal label is plain tappable text.


## Compact hero layout

The minutes-read headline and plain goal label now share the left side of one header, with the matched Watch/options circles on the right. The full text block remains a goal-editing target of at least 48dp (56dp on E-Ink). The wavy daily-progress line stays directly below this header.

The seven-day chart title, current view name and tertiary average legend share one wrapping row. The dedicated view button and bottom legend row are removed; tapping the chart still cycles all three saved views, with the same accessible state and tap hint. The chart is 96dp at normal text size and grows for large font scales. Vertical card padding is 8dp. Data, graph-paper styling and motion/E-Ink policies are unchanged. Debug build and installation passed.

Pixel screenshot comparison at the same display settings measured the hero at 579px before and 391px after (about 32% shorter). The compact chart was verified cycling through Line, Bars and Heatmap.

## Hero card editor

The hero options menu includes Edit hero card. Its dialog offers Show Last 7 Days Graphic and a Material 3 spacing slider from 0 to 24dp in 2dp increments. Save applies both preferences in one settings transaction; Cancel leaves the saved layout unchanged. Failed saves retain the dialog draft for retry.

The defaults retain the chart and the compact 4dp gap. Spacing applies to the reading-total/goal block, the main hero sections and the chart elements. Hiding the chart preserves its selected view, and keeps the reading total and daily-target line visible. Both preferences use the existing settings snapshot and backup/import registry. Layout changes continue to honor the shared motion and E-Ink policies.

Heatmap now also uses a transparent chart surface with the same rounded outline as the line/bar views. Validation passed: 11 datastore tests and 26 targeted library tests, plus debug installation. On-device checks confirmed the editor menu/dialog, saved chart visibility, retained spacing, slider adjustment, and restoration of the selected heatmap view after showing the chart again.

The editor also has four independent Material 3 content-margin sliders (top, bottom, left, right), each 0–32dp in 2dp steps. Defaults preserve the existing 8dp vertical and 16dp horizontal insets. These settings are persisted/backed up through the internal registry and saved in the same transaction as chart visibility and element spacing. The dialog scrolls when its controls exceed the available height.
