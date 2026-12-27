/** Sends the changes made in this browser to GitHub, all in one commit (DESIGN.md 6.4). */
import { applyChanges, Draft, identity, type Change } from './draft.ts'
import { GitHubError, type GitHub } from './github.ts'
import { ManifestPath, pull, type OnStep, type Pulled, type SliceCache } from './pull.ts'
import { isRecord, parseManifest, SliceKinds, type JsonRecord, type Manifest } from './snapshot.ts'
import { MaxSliceBytes } from './zip.ts'

const Attempts = 3

const Messages = {
  clock: 'Another device’s clock, or the one of this computer, is wrong. Correct it, and the changes will be sent',
  'old-format': 'Update the Android app and run a full sync there, then changes made here can be sent',
  damaged: 'The changes were not sent, because they would have altered something else. Please report this',
  expired: 'A book or cover that was added here waited too long to be sent. GitHub may no longer have its file, so add it again',
  busy: 'Other devices are syncing at the moment. The changes will be sent later',
}
export class PublishError extends Error {
  readonly reason: keyof typeof Messages

  constructor(reason: keyof typeof Messages) {
    super(Messages[reason])
    this.name = 'PublishError'
    this.reason = reason
  }
}

/**
 * The library with [changes] in it, once the branch has them. When this throws, they may or may not have arrived:
 * keep them and call this again. A change that is there already, or came too late, is not written a second time.
 */
export async function publish(
  github: GitHub, cache: SliceCache, changes: readonly Change[], deviceName: string, now = Date.now, onStep: OnStep = () => undefined,
  /** Uploads the files of these changes, and gives the changes that name them. */
  upload?: (missing: readonly Change[]) => Promise<ReadonlyMap<Change, Change>>,
): Promise<Pulled> {
  let unknown: unknown
  for (let attempt = 0; attempt < Attempts; attempt++) {
    const pulled = (await pull(github, cache, null, onStep))!
    const { document } = pulled.manifest
    if (document.sliceVersion !== 2 || !pulled.manifest.paths.has('books')) throw new PublishError('old-format')
    const draft = new Draft(pulled.manifest, pulled.parts, now())
    applyChanges(draft, changes)
    if (draft.clockIsWrong) throw new PublishError('clock')
    if (draft.touched.size === 0) return pulled
    if (draft.missing.size) {
      if (!upload) throw new PublishError('expired')
      const uploaded = await upload([...draft.missing])
      changes = changes.map(change => uploaded.get(change) ?? change)
      attempt-- // That can take many minutes, so the library is read again.
      continue
    }

    onStep({ stage: 'send', done: 0, total: 2 })
    const files = write(pulled.manifest, draft, deviceName, now())
    check(pulled, draft, files)
    const commit = await github.commit(pulled.commit, files, `Sync ${deviceName}`, draft.blobs)
    onStep({ stage: 'send', done: 1, total: 2 })
    try {
      if (!await github.advance(commit)) continue
    } catch (error) {
      if (!(error instanceof GitHubError) || (error.reason !== 'offline' && error.reason !== 'server')) throw error
      // The branch may have moved all the same. Starting again finds out: if it did, nothing is left to change.
      unknown = error
      continue
    }
    const manifestText = files.get(ManifestPath)!
    const manifest = parseManifest(manifestText)
    const texts = new Map(pulled.texts)
    for (const key of draft.touched.keys()) {
      const path = manifest.paths.get(key)!
      texts.set(key, files.get(path)!)
      await cache.put(path, files.get(path)!)
    }
    return { commit, etag: null, manifest, manifestText, texts, parts: draft.result() }
  }
  throw unknown ?? new PublishError('busy')
}

/** The changed slices, in a folder of their own, and the index that points to them. */
export function write({ document }: Manifest, draft: Draft, deviceLabel: string, now: number): Map<string, string> {
  const slices = { ...document.slices as JsonRecord }
  const newest = Math.max(...Object.values(slices).map(path => Number(/\/(\d+)\//.exec(String(path))?.[1] ?? 0)))
  const exportedAt = Math.max(now, newest + 1)
  const files = new Map<string, string>()
  const parts = draft.result()
  for (const key of draft.touched.keys()) {
    const { file } = SliceKinds.get(key)!
    // As plain text, like the Kindle's: GitHub takes that along with the list of files, so nothing is uploaded apart.
    const path = `vayana/snapshot-slices/${exportedAt}/${file}.json`
    slices[key] = path
    files.set(path, JSON.stringify({ formatVersion: 1, ...parts.get(key), exportedAt, deviceLabel }))
  }
  const { appBuild: _, ...rest } = document // no Android build wrote this
  files.set(ManifestPath, JSON.stringify({ ...rest, slices, exportedAt: Math.max(Number(document.exportedAt) || 0, exportedAt), deviceLabel }))
  for (const text of files.values()) if (new Blob([text]).size > MaxSliceBytes) throw new GitHubError('too-large')
  return files
}

const OwnFields = new Set(['formatVersion', 'exportedAt', 'deviceLabel', 'appBuild', 'slices'])

/**
 * Compares what is about to be sent with what was read, both as text, so that a mistake in a patch cannot damage a
 * library: apart from the records the changes are about, everything must still be there, unchanged and in order.
 */
function check({ manifestText, texts }: Pulled, draft: Draft, files: Map<string, string>): void {
  const same = (before: JsonRecord, after: JsonRecord, except: ReadonlySet<string>) => {
    const rest = (record: JsonRecord) => JSON.stringify(Object.entries(record).filter(([field]) => !except.has(field)))
    if (rest(before) !== rest(after)) throw new PublishError('damaged')
  }
  const before = JSON.parse(manifestText) as JsonRecord
  const after = JSON.parse(files.get(ManifestPath)!) as JsonRecord
  const changed = new Set(draft.touched.keys())
  same(before, after, OwnFields)
  same(before.slices as JsonRecord, after.slices as JsonRecord, changed)
  for (const [key, ids] of draft.touched) {
    const { array } = SliceKinds.get(key)!
    const old = JSON.parse(texts.get(key) ?? '{}') as JsonRecord
    const next = JSON.parse(files.get((after.slices as JsonRecord)[key] as string)!) as JsonRecord
    same(old, next, new Set([...OwnFields, array]))
    const others = (document: JsonRecord) => ((document[array] ?? []) as unknown[])
      .filter(record => !isRecord(record) || !ids.has(identity(key, record))).map(record => JSON.stringify(record))
    const [left, right] = [others(old), others(next)]
    if (left.length !== right.length || left.some((record, index) => record !== right[index])) throw new PublishError('damaged')
  }
}
