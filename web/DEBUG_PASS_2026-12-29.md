# Web debug and optimization pass — 29 December 2026

Version name remains **0.97.4**, matching the Android release.

## Changes

- Dictionary installation now parses and compresses entries in a dedicated worker. Input and result buffers are transferred instead of copied, and the worker is terminated after success or failure. The worker is included in the offline app cache.
- Closing or locking the library settles queued cover loads and prevents in-flight loads from retaining new object URLs after cleanup. Already-cancelled requests do not read storage.
- Offline app/PDF installation runs at most six file requests concurrently. Concurrent requests to keep the PDF reader share the same download.

## Validation

- Type checking and production build pass.
- All 199 unit tests pass, including new cover-lifecycle and offline-download regression tests.
- The Kindle companion test suite passes.
- Initial Chromium baseline: all 147 browser tests pass. After the changes, all nine affected Chromium checks pass: covers, the 2,000-book library, offline EPUB/PDF reopening, updates, dictionary import, lookup, ordering and language selection. The offline test now imports a dictionary through the worker for the first time after the server has stopped.
- All nine published dictionary packs parse and return a lookup for `book`, including E.K. Kurup, Olam and WordNet. This checks the real files rather than just fixtures.
- On this desktop, full WordNet installation through the worker took about 1.85 seconds. A 16 ms page heartbeat continued throughout (115 ticks, longest gap about 26 ms), with no page errors. This is not a phone benchmark.
- Updated 2,000-book Chromium check: approximately 96 ms to open, 21 ms to search and a 20 ms median scroll frame. Results vary with machine load.
- Main production app JavaScript decreased from about 343.60 kB to 337.49 kB (before gzip); the 10.77 kB dictionary worker is separate.

## Limits

Firefox does not finish starting in this Windows environment, including a separate seven-second launch probe. WebKit cannot start because Windows Application Control blocks a bundled DLL; Playwright reports missing dependencies. These runs do not establish compatibility or app failures in those browsers. Physical phones and Safari were not tested.

Hosting output keeps the existing default read-only GitHub mode. No sync write flags were enabled, no real library was used, and the shared Android reader engine was not changed.
