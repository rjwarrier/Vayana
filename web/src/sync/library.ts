/** The library kept in this browser, and bringing it up to date (DESIGN.md 5, 6.3 and 6.4). */
import type { Store, Waiting } from '../store/db.ts'
import { applyChanges, Draft, type Change, type ChangeKind } from './draft.ts'
import type { GitHub } from './github.ts'
import { publish, PublishError } from './publish.ts'
import { pull, type OnStep } from './pull.ts'
import { assembleSnapshot, isRecord, parseManifest, parseParts, type JsonRecord, type Manifest, type Parts, type Snapshot } from './snapshot.ts'

export interface Library {
  commit: string
  manifest: Manifest
  parts: Parts
  snapshot: Snapshot
  /** The settings Android shares between devices, such as the daily goal. */
  settings: JsonRecord
}

/** What to send, and as whom. Without it a sync only reads. */
export interface Sending { deviceName: string; kinds: ReadonlySet<ChangeKind> }

const library = (commit: string, manifest: Manifest, parts: Parts): Library => ({
  commit, manifest, parts, snapshot: assembleSnapshot(manifest, parts),
  settings: isRecord(manifest.document.settings) ? manifest.document.settings : {},
})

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
  return library(saved.commit, manifest, parseParts(manifest, texts))
}

/** The library as it will be once [changes] are sent. */
export function withChanges(base: Library, changes: readonly Change[], now = Date.now()): Library {
  if (!changes.length) return base
  const draft = new Draft(base.manifest, base.parts, now)
  applyChanges(draft, changes)
  return library(base.commit, base.manifest, draft.result())
}

/** GitHub clears away uploaded files that no commit names, and does not say when. */
const BlobsKept = 7 * 24 * 60 * 60_000

export const canSend = (kinds: ReadonlySet<ChangeKind>, now = Date.now()) => ({ change }: Waiting) =>
  kinds.has(change.kind) && !(change.kind === 'annotation' && change.hold && change.hold > now)

/**
 * Sends what is waiting and brings the newest library, or null when it is the one [shown] already. Any failure throws
 * and leaves what is stored alone, the waiting changes included.
 * Tabs take turns: one that waited finds the other's result in the storage and only asks GitHub if it is still current.
 */
export async function syncLibrary(store: Store, github: GitHub, shown: Library | null, sending?: Sending, onStep: OnStep = () => undefined): Promise<Library | null> {
  onStep({ stage: 'prepare' })
  return navigator.locks.request('vayana-sync', async () => {
    const head = await store.head(github.id)
    const cache = {
      get: (path: string) => store.document(path),
      put: (path: string, text: string) => store.putDocument(github.id, path, text),
    }
    const waiting = sending ? (await store.outbox()).filter(canSend(sending.kinds)) : []
    const late = waiting.filter(({ change }) => 'blobs' in change && Object.keys(change.blobs).length > 0 && change.at < Date.now() - BlobsKept)
    if (late.length) {
      // Left in, they could make every later sync fail.
      await store.dropChanges(github.id, late)
      throw new PublishError('expired')
    }
    // With nothing to show, "not changed" would be no answer: the stored library may be missing or unreadable.
    const saved = shown && head
    const pulled = waiting.length
      ? await publish(github, cache, waiting.map(({ change }) => change), sending!.deviceName, Date.now, onStep)
      : await pull(github, cache, saved?.etag, onStep)
    if (!pulled) return saved!.commit === shown!.commit ? null : loadLibrary(store)
    const { commit, etag, manifest, manifestText, parts } = pulled
    onStep({ stage: 'save' })
    await store.saveLibrary(github.id, { commit, etag, manifest: manifestText }, new Set(manifest.paths.values()), waiting)
    return library(commit, manifest, parts)
  })
}
