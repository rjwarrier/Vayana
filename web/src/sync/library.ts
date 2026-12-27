/** The library kept in this browser, and bringing it up to date (DESIGN.md 5 and 6.3). */
import type { Store } from '../store/db.ts'
import type { GitHub } from './github.ts'
import { pull } from './pull.ts'
import { assembleSnapshot, isRecord, parseManifest, type JsonRecord, type Manifest, type Snapshot } from './snapshot.ts'

export interface Library {
  commit: string
  snapshot: Snapshot
  /** The settings Android shares between devices, such as the daily goal. */
  settings: JsonRecord
}

const settingsOf = ({ document }: Manifest) => isRecord(document.settings) ? document.settings : {}

/** The library as it was last synced, without the network. Null when there is none. */
export async function loadLibrary(store: Store): Promise<Library | null> {
  const saved = await store.library()
  if (!saved) return null
  const manifest = parseManifest(saved.manifest)
  const texts = new Map<string, string>()
  for (const [key, path] of manifest.paths) {
    const text = saved.documents.get(path)
    if (text !== undefined) texts.set(key, text)
  }
  return { commit: saved.commit, snapshot: assembleSnapshot(manifest, texts), settings: settingsOf(manifest) }
}

/**
 * The newest library, or null when it is the one [shown] already. Any failure throws and leaves what is stored alone.
 * Tabs take turns: one that waited finds the other's result in the storage and only asks GitHub if it is still current.
 */
export async function syncLibrary(store: Store, github: GitHub, shown: Library | null): Promise<Library | null> {
  return navigator.locks.request('vayana-sync', async () => {
    const head = await store.head(github.id)
    // With nothing to show, "not changed" would be no answer: the stored library may be missing or unreadable.
    const saved = shown && head
    const pulled = await pull(github, {
      get: path => store.document(path),
      put: (path, text) => store.putDocument(github.id, path, text),
    }, saved?.etag)
    if (!pulled) return saved!.commit === shown!.commit ? null : loadLibrary(store)
    const { commit, etag, manifest, manifestText, snapshot } = pulled
    await store.saveLibrary(github.id, { commit, etag, manifest: manifestText }, new Set(manifest.paths.values()))
    return { commit, snapshot, settings: settingsOf(manifest) }
  })
}
