# Kelvi listening statistics

The `:core:kelvi` module reads usage from Kelvi on the same device.
The provider is `content://com.mj.kelvi.usage/snapshot`, with JSON schema version 1.
Both APKs must share a signing key.
The signature permission is `com.mj.kelvi.permission.READ_USAGE_STATS`.
Kelvi also checks that the caller is `com.vayana.app`.

Vayana checks on launch, foreground entry, and Kelvi database notifications.
WorkManager also checks every 15 minutes, subject to Android scheduling.
Missing Kelvi installs and denied permissions do not interrupt Vayana.
`KelviSync.status` reports the latest connection result.

Imported books use the `AUDIOBOOK` format and `kelvi` source.
Books and sessions use identifiers scoped to Kelvi's source identifier.
Vayana never matches books by title alone.
Existing ebook entries remain separate from their audiobook editions.

Sessions count actual listening seconds as both total time and listening time.
Audio time can be longer when playback is faster.
Repeated snapshots update existing sessions without increasing totals twice.
Older snapshots cannot rewind imported progress.
Deleted entries and reading resets in Vayana are respected.

The complete latest snapshot from each source is stored in private `files/kelvi-usage/<sourceId>.json`.
This includes playback events, daily counters, audio time, time zone offsets, and playback settings.
The existing statistics views show listening time and completed books.
Detailed Kelvi counters and events have no dedicated charts yet.
The archive is local integration data; it is not added to Vayana's portable backup format.

Validation:

```powershell
.\gradlew.bat :core:kelvi:testDebugUnitTest :app:compileDebugKotlin
```

Install signed builds of both apps and listen in Kelvi.
Open Vayana and confirm that the audiobook and listening time appear.
Open it again and confirm that totals stay unchanged.
Listen longer, then check that only the extra time is added.
