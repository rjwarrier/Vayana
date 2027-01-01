/** The library kept in this browser, and bringing it up to date (DESIGN.md 5, 6.3 and 6.4). */
import { assetPath, encryptAsset, isEnvelope } from '../crypto/envelope.ts'
import type { Store, Waiting } from '../store/db.ts'
import { applyChanges, Draft, filesOf, type Change, type ChangeKind } from './draft.ts'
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
export interface Sending { deviceName: string; kinds: ReadonlySet<ChangeKind>; /** For books that were added before sync was set up. */ passphrase?: CryptoKey }

export const libraryOf = (commit: string, manifest: Manifest, parts: Parts): Library => ({
  commit, manifest, parts, snapshot: assembleSnapshot(manifest, parts),
  settings: isRecord(manifest.document.settings) ? manifest.document.settings : {},
})

/**
 * Which device a place that was set at [placeAt] came from, and when it was synced. [reader] is the device whose session
 * ended there, if known. Any device that writes the reading positions puts its name on all of them, also this one ([own]),
 * so [syncedAt] is null when the last to do so is not the one the place came from.
 */
export function originOf({ parts }: Pick<Library, 'parts'>, placeAt: number, reader: string, own: string): { device: string; syncedAt: number | null } {
  const { deviceLabel, exportedAt } = parts.get('readingProgress') ?? {}
  const writer = typeof deviceLabel === 'string' ? deviceLabel.trim() : ''
  const wrote = writer && writer !== own && (!reader || writer === reader) && typeof exportedAt === 'number' && exportedAt >= placeAt
  return wrote ? { device: writer, syncedAt: exportedAt } : { device: reader, syncedAt: null }
}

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
  return libraryOf(saved.commit, manifest, parseParts(manifest, texts))
}

/** The library as it will be once [changes] are sent. */
export function withChanges(base: Library, changes: readonly Change[], now = Date.now()): Library {
  if (!changes.length) return base
  const draft = new Draft(base.manifest, base.parts, now)
  applyChanges(draft, changes)
  return libraryOf(base.commit, base.manifest, draft.result())
}

/** GitHub clears away uploaded files that no commit names, and does not say when. */
const BlobsKept = 7 * 24 * 60 * 60_000

/** Whether the user can still take it back. */
export const isHeld = ({ change }: Waiting, now = Date.now()) => change.kind === 'annotation' && Boolean(change.hold && change.hold > now)
export const canSend = (kinds: ReadonlySet<ChangeKind>, now = Date.now()) => (waiting: Waiting) => kinds.has(waiting.change.kind) && !isHeld(waiting, now)

const isLate = ({ change }: Waiting) => 'blobs' in change && Object.keys(change.blobs).length > 0 &&
  filesOf(change).some(({ uploadedAt }) => (uploadedAt || change.at) < Date.now() - BlobsKept)

/** Uploads the files of [missing], one after the other. Each is stored as uploaded at once, so stopping loses little. */
async function uploadFiles(store: Store, github: GitHub, passphrase: CryptoKey, waiting: readonly Waiting[], missing: readonly Change[], onStep: OnStep) {
  const uploaded = new Map<Change, Change>()
  for (const [done, change] of missing.entries()) {
    onStep({ stage: 'send', done, total: missing.length, files: true })
    const { id } = waiting.find(one => one.change === change)!
    const blobs: Record<string, string> = {}
    const assets = new Map<string, object>()
    for (const old of filesOf(change)) {
      const here = await store.file(old.id)
      if (!here) {
        await store.dropChanges(github.id, [{ id, change }])
        throw new PublishError('expired')
      }
      const { asset, envelope } = isEnvelope(here) ? { asset: old, envelope: here } : await encryptAsset(here, passphrase)
      blobs[assetPath(asset)] = await github.upload(envelope, () => undefined, new AbortController().signal)
      assets.set(old.id, { ...asset, uploadedAt: Date.now() })
      if (asset === old) continue
      await store.putFile(github.id, asset.id, envelope)
      const cover = await store.cover(old.id)
      if (cover) await store.putCover(github.id, asset.id, cover)
    }
    const renamed = (record: JsonRecord) => Object.fromEntries((['fileAsset', 'coverAsset'] as const).flatMap(field =>
      isRecord(record[field]) ? [[field, assets.get(String(record[field].id))]] : []))
    const next = change.kind === 'book' ? { ...change, blobs, record: { ...change.record, ...renamed(change.record) } }
      : { ...change, blobs, asset: assets.get(filesOf(change)[0]!.id) } as Change
    await store.replaceChange(github.id, { id, change: next })
    uploaded.set(change, next)
  }
  return uploaded
}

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
    const here = waiting.some(isLate) ? await store.fileIds() : null
    // What is still in this browser is uploaded once more. Left in, the others could make every later sync fail.
    const isHere = ({ change }: Waiting) => Boolean(sending!.passphrase) && filesOf(change).every(({ id }) => here!.has(id))
    const lost = waiting.filter(one => isLate(one) && !isHere(one))
    if (lost.length) {
      await store.dropChanges(github.id, lost)
      throw new PublishError('expired')
    }
    for (const one of waiting) if (isLate(one)) one.change = { ...one.change, blobs: {} } as Change
    // With nothing to show, "not changed" would be no answer: the stored library may be missing or unreadable.
    const saved = shown && head
    const pulled = waiting.length
      ? await publish(github, cache, waiting.map(({ change }) => change), sending!.deviceName, Date.now, onStep,
        sending!.passphrase && (missing => uploadFiles(store, github, sending!.passphrase!, waiting, missing, onStep)))
      : await pull(github, cache, saved?.etag, onStep)
    if (!pulled) return saved!.commit === shown!.commit ? null : loadLibrary(store)
    const { commit, etag, manifest, manifestText, parts } = pulled
    onStep({ stage: 'save' })
    await store.saveLibrary(github.id, { commit, etag, manifest: manifestText }, new Set(manifest.paths.values()), waiting)
    return libraryOf(commit, manifest, parts)
  })
}
