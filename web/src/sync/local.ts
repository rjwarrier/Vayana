/**
 * A library that is only in this browser, until sync is set up (DESIGN.md 5.1). It is kept in the same form as one from
 * GitHub, and changed by the same rules. What a synced library sends, this one saves here.
 */
import type { Store } from '../store/db.ts'
import { applyChanges, Draft, time, type Change } from './draft.ts'
import { GitHubError } from './github.ts'
import { isHeld, libraryOf, loadLibrary, type Library } from './library.ts'
import { ManifestPath } from './pull.ts'
import { write } from './publish.ts'
import { isRecord, parseManifest, type JsonRecord } from './snapshot.ts'

/** In place of the repository that the storage belongs to. Those have a slash in their name. */
export const Here = 'local'

export interface LocalSession {
  local: true
  connection: { deviceName: string }
  github: { id: typeof Here; file: () => Promise<never> }
  passphrase: null
}
export const localSession = (deviceName: string): LocalSession => ({
  local: true, connection: { deviceName }, passphrase: null,
  // What is not in this browser is nowhere.
  github: { id: Here, file: () => Promise.reject(new GitHubError('missing')) },
})

export const emptyLibrary = (): Library =>
  libraryOf(Here, parseManifest(JSON.stringify({ formatVersion: 1, sliceVersion: 2, exportedAt: 0, slices: {}, books: [] })), new Map())

/** Makes what is waiting a part of the library. Null when it is still the one [shown]. */
export function saveLocally(store: Store, shown: Library | null, now = Date.now()): Promise<Library | null> {
  return navigator.locks.request('vayana-sync', async () => {
    const head = await store.head(Here)
    const saved = shown && head?.commit === shown.commit ? shown : await loadLibrary(store) ?? emptyLibrary()
    const waiting = (await store.outbox()).filter(one => !isHeld(one, now))
    const draft = new Draft(saved.manifest, saved.parts, now)
    applyChanges(draft, waiting.map(({ change }) => change))
    if (!draft.touched.size) {
      if (waiting.length) await store.dropChanges(Here, waiting)
      return shown?.commit === saved.commit ? null : saved
    }
    const files = write(saved.manifest, draft, 'Web', now)
    const manifestText = files.get(ManifestPath)!
    files.delete(ManifestPath)
    const library = libraryOf(crypto.randomUUID(), parseManifest(manifestText), draft.result())
    await store.saveLibrary(Here, { commit: library.commit, etag: null, manifest: manifestText }, new Set(library.manifest.paths.values()), waiting,
      { texts: files, assets: new Set(library.snapshot.books.flatMap(({ fileAsset, coverAsset }) => [fileAsset, coverAsset]).filter(isRecord).map(({ id }) => String(id))) })
    return library
  })
}

/**
 * Everything in [local] as changes to [library], the one that this browser is about to connect to. The rules for changes
 * then do the rest: a book with a file that is there already is joined with it. What was deleted here stays behind.
 */
export function carry(local: Library, library: Library, deviceName: string): Change[] {
  const { books, readingSessions, annotations, shelves, shelfMemberships, vocabularyCards, wordLookupCounters } = local.snapshot
  const kept = books.filter(book => book.isDeleted !== true)
  const ids = new Set(kept.map(({ syncId }) => syncId))
  const ofKept = ({ bookSyncId }: JsonRecord) => ids.has(bookSyncId)
  const there = new Map(library.snapshot.books.filter(book => book.isDeleted !== true).map(book => [book.fileHash, book]))
  const names = new Map(library.snapshot.shelves.map(({ name, syncId }) => [String(name).trim().toLowerCase(), String(syncId)]))
  const shelfIds = new Map(shelves.map(({ name, syncId }) => [syncId, names.get(String(name).trim().toLowerCase()) ?? String(syncId)]))
  const counts = new Map<string, { count: number; at: number }>()
  for (const { word, count, lastLookedUpAt } of wordLookupCounters) {
    const old = counts.get(String(word))
    counts.set(String(word), { count: (old?.count ?? 0) + time(count), at: Math.max(old?.at ?? 0, time(lastLookedUpAt)) })
  }
  return [
    ...kept.flatMap(record => carryBook(record, there.get(record.fileHash))),
    ...readingSessions.filter(ofKept).map((session): Change => ({ kind: 'session', at: time(session.endedAt), session })),
    ...annotations.filter(note => ofKept(note) && note.isDeleted !== true).map((record): Change => ({ kind: 'annotation', at: time(record.updatedAt), record })),
    ...shelves.filter(({ syncId }) => shelfIds.get(syncId) === syncId)
      .map((shelf): Change => ({ kind: 'shelf', at: time(shelf.updatedAt) || time(shelf.createdAt), shelf: String(shelf.syncId), name: String(shelf.name) })),
    ...shelfMemberships.filter(ofKept)
      .map((member): Change => ({ kind: 'shelfBook', at: time(member.createdAt), shelf: shelfIds.get(member.shelfSyncId)!, book: String(member.bookSyncId), on: true })),
    ...vocabularyCards.map((record): Change => ({ kind: 'word', at: time(record.lastReviewedAt) || time(record.createdAt), record })),
    ...[...counts].map(([word, { count, at }]): Change => ({ kind: 'lookup', at, word, device: deviceName, count })),
  ]
}

/**
 * The record has all of it, so what follows only counts for a book that is [there] already. A few pages read here must
 * not take back a place much further on.
 */
function carryBook(record: JsonRecord, there: JsonRecord | undefined): Change[] {
  const [book, hash] = [String(record.syncId), String(record.fileHash)]
  const changes: Change[] = [{ kind: 'book', at: time(record.createdAt), book, record, blobs: {} }]
  if (time(record.ratingUpdatedAt)) changes.push({ kind: 'rating', at: time(record.ratingUpdatedAt), book, rating: Number(record.rating) })
  if (time(record.readNextAddedAt)) {
    // Its place in the queue here, unless it has one there.
    changes.push({ kind: 'readNext', at: time(record.readNextUpdatedAt) || time(record.readNextAddedAt), book, queued: true,
      ...!time(there?.readNextAddedAt) && { place: time(record.readNextAddedAt), pinned: record.readNextPinned === true } })
  }
  const fraction = Number(record.readingPercent) || 0
  if (!there || fraction <= Number(there.readingPercent ?? 0)) return changes
  const finishedAt = time(record.finishedReadingAt)
  const status = record.readingDisposition
  if (finishedAt) changes.push({ kind: 'status', at: finishedAt, book, hash, status: 'FINISHED' })
  else if (status === 'READING' || status === 'PAUSED' || status === 'DNF' || status === 'NOT_READING') {
    changes.push({ kind: 'status', at: time(record.dispositionUpdatedAt), book, hash, status })
  }
  if (time(record.lastReadAt) && typeof record.lastLocator === 'string') {
    changes.push({ kind: 'position', at: time(record.lastReadAt), book, hash, locator: record.lastLocator, fraction })
  }
  return changes
}
