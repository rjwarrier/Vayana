# Vayana Kindle companion 0.9.5-preview

This archive contains a KOReader plugin for compatible jailbroken Kindles. It is not an Android APK or a replacement for KOReader.

## Install or update

1. Exit KOReader before entering USB storage mode.
2. Copy `vayana.koplugin/` into the Kindle's `koreader/plugins/` directory. When updating, replace the existing plugin files; keep your `koreader/settings/` directory.
3. Safely eject the Kindle and start KOReader.
4. Open **Tools → Vayana → Check companion**. Sending reading changes is held until this check passes for the installed companion.

## Connect to Android Vayana

1. In Android Vayana, open **Settings → Sync → Transfer sync setup → Export**.
2. Copy the encrypted export file onto the Kindle.
3. Open **Tools → Vayana → Import Android sync setup**, choose the file and enter your sync passphrase.
4. Refresh the Vayana library, download a book and open it from there.

Sync on one device before switching to the other. EPUB position sync needs a KOReader build with `getEPubCFI` and `getPageEPubCFI`. See the guide below for the tested setup and details of saved connection credentials.

## Optional home-screen tile

For an existing compatible KOReader Scriptlets setup, copy `launcher/Vayana.sh` into the Kindle's `documents/` folder beside `KOReader.sh`. The Vayana tile starts KOReader and opens Desk. Keep the script's Unix line endings. An existing tile also opens Desk after this plugin update.

## Desk and Library

Desk opens with Continue Reading, today's reading time, the current session, a seven-day reading chart, Read Next and sync status. Tap **Library** for the full book grid; **Home · Desk** returns to Desk. Both pages are also available under Tools → Vayana and as KOReader gesture actions.

The times and chart are **on this Kindle**, not combined Android/Kindle totals. Tap **Sync library** to backfill earlier days from synced reading sessions matching this Kindle's device name. Deleted sessions and reading resets are respected, and local and synced copies of a session are counted once. Active intervals place reading time on the right dates; older sessions without them are spread proportionally across their recorded span. Renamed devices' earlier names are not automatically matched. A dash means there is no saved total for that day. Short or landscape screens omit the queue and then the chart to keep the main controls visible. No animation or periodic screen refresh is used.

The Connection dialog has a **Close** button in its first row. It returns to the page it was opened from.

Desk's **Library** and **Connection** buttons are fixed at the bottom of the screen, below the reading cards and sync row.

## More information

- [Full Kindle guide and compatibility notes](https://github.com/rjwarrier/Vayana/blob/v0.97/kindle/README.md)
- [Vayana 0.97 release notes](https://github.com/rjwarrier/Vayana/releases/tag/v0.97)

The companion version is independent of the Android app version. Android 0.97 is required to apply ratings set on the Kindle.
