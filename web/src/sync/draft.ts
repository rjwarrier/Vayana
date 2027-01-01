/**
 * Changes made in this browser, applied to the raw records of a library (DESIGN.md 5 and 6.4). The same functions show
 * a change at once and publish it later. Each is safe to apply twice, and to records that changed in the meantime.
 */
import { detailIn, finishThreshold, type DetailField } from '../library/books.ts'
import { lookupGrave } from '../library/lookups.ts'
import { offlineFields, OfflineFormats, withFormat, type OfflineState } from '../library/offline.ts'
import { assetPath, type AssetReference } from '../crypto/envelope.ts'
import { resetMark, settleBook } from './graves.ts'
import { overlayProgress, progressStamp, readNextStamp } from './overlay.ts'
import { SliceKinds, isRecord, type JsonRecord, type Manifest, type Parts } from './snapshot.ts'

export type Disposition = 'READING' | 'PAUSED' | 'DNF' | 'NOT_READING'

/** [at] is when the user did it, always later than what it replaced. [hash] is the book's file at that time. */
export type Change =
  | { kind: 'position'; at: number; book: string; hash: string; locator: string; fraction: number }
  | { kind: 'session'; at: number; session: JsonRecord }
  | { kind: 'status'; at: number; book: string; hash: string; status: Disposition | 'FINISHED' }
  /** A highlight, note or bookmark as it is now, or its deletion. It is not sent before [hold], so that it can be undone. */
  | { kind: 'annotation'; at: number; record: JsonRecord; hold?: number }
  /** In the queue or not. [place] and [pinned], always both, put the book there: a later change replaces one that was not sent yet, so each says it all. */
  | { kind: 'readNext'; at: number; book: string; queued: boolean; place?: number; pinned?: boolean }
  | { kind: 'rating'; at: number; book: string; rating: number }
  /** One field of a book, changed [from] what the user saw. Empty means that the book has none. */
  | { kind: 'detail'; at: number; book: string; field: DetailField; from: string; to: string }
  /** To Recently deleted, or back from there. */
  | { kind: 'deletion'; at: number; book: string; deleted: boolean }
  /** A new shelf, or a new name for one. Null deletes it. */
  | { kind: 'shelf'; at: number; shelf: string; name: string | null }
  | { kind: 'shelfBook'; at: number; shelf: string; book: string; on: boolean }
  /** A new book. [blobs]: its files, by the path that a commit gives them. Those not named there are not on GitHub yet. */
  | { kind: 'book'; at: number; book: string; record: JsonRecord; blobs: Blobs }
  | { kind: 'cover'; at: number; book: string; asset: AssetReference & { uploadedAt: number }; blobs: Blobs }
  /** Pages, dates and loan of a book that is read outside the app, and what kind of book it is if that changed. */
  | { kind: 'offline'; at: number; book: string; state: OfflineState; format?: string }
  /** A saved word as it is now: new, or just reviewed. Or its deletion. */
  | { kind: 'word'; at: number; record: JsonRecord; deleted?: boolean }
  /** How often a word was looked up on [device]. A [count] of 0 removes the word everywhere. */
  | { kind: 'lookup'; at: number; word: string; device: string; count: number }
  /** Reading time entered by hand for a book that is read outside the app, or [removed] again. [moves]: the book is now there. */
  | { kind: 'log'; at: number; book: string; session: JsonRecord; pages: number | null; percent: number | null; moves: boolean; removed?: boolean }
type Blobs = Record<string, string>
export type ChangeKind = Change['kind']

/** A later change with the same key takes the place of an earlier one that was not sent yet. */
export function keyOf(change: Change): string {
  switch (change.kind) {
    case 'session': return `session:${change.session.syncId}`
    case 'log': return `log:${change.session.syncId}`
    case 'lookup': return `lookup:${change.word}`
    case 'annotation': return `annotation:${change.record.syncId}`
    case 'word': return `word:${change.record.syncId}`
    case 'detail': return `detail:${change.book}:${change.field}`
    case 'shelf': return `shelf:${change.shelf}`
    case 'shelfBook': return `shelfBook:${change.book}:${change.shelf}`
    default: return `${change.kind}:${change.book}`
  }
}

/** The files that a change puts in the library. */
export const filesOf = (change: Change): (AssetReference & { uploadedAt?: number })[] =>
  change.kind === 'cover' ? [change.asset]
    : change.kind === 'book' ? [change.record.fileAsset, change.record.coverAsset].filter(isRecord) as unknown as AssetReference[] : []

const StartedSeconds = 300
/** How far another device's clock may be ahead before nothing is sent any more. */
const ClockTolerance = 5 * 60_000

export const time = (value: unknown) => typeof value === 'number' && value > 0 ? value : 0

/** What tells one record of a slice from the others. */
export function identity(key: string, record: JsonRecord): string {
  switch (key) {
    case 'readingProgress': return String(record.fileHash)
    case 'shelfMemberships': return `${record.bookSyncId}:${record.shelfSyncId}`
    case 'tombstones': return `${record.entityType}:${record.syncId}`
    case 'wordLookupCounters': return lookupId(record.word, record.writerOrigin)
    default: return String(record.syncId)
  }
}

const lookupId = (word: unknown, device: unknown) => `${word}\n${device}`

export class Draft {
  readonly manifest: Manifest
  /** The slices that differ from the library, and the records in them that a change was about. */
  readonly touched = new Map<string, Set<string>>()
  /** Uploaded files that the changes put in the library, by path. */
  readonly blobs = new Map<string, string>()
  /** Changes whose files have to be uploaded before they can be sent. */
  readonly missing = new Set<Change>()
  /** New books that turned out to be there already, and which ones they are. */
  readonly same = new Map<string, string>()
  /** Another device's clock is so far ahead that nothing written here could count as newer. */
  clockIsWrong = false
  private readonly parts: Parts
  /** Copies of the lists that differ, made once. */
  private readonly lists = new Map<string, JsonRecord[]>()
  /** Where each record is in its list. A library that is carried to a repository is thousands of changes at once. */
  private readonly places = new Map<string, Map<string, number>>()
  private readonly now: number

  constructor(manifest: Manifest, parts: Parts, now: number) {
    this.manifest = manifest
    this.parts = parts
    this.now = now
  }

  /** The records of a slice, with the changes so far. */
  list(key: string): readonly JsonRecord[] {
    const changed = this.lists.get(key)
    if (changed) return changed
    const { array } = SliceKinds.get(key)!
    const records = this.parts.get(key)?.[array] ?? (this.parts.has(key) || key === 'readingProgress' ? [] : this.manifest.document[array])
    return Array.isArray(records) ? records : []
  }

  /** Puts [record] where one with the same identity is, or at the end. The records that were read are never changed. */
  put(key: string, record: JsonRecord): void {
    const id = identity(key, record)
    const places = this.placesIn(key)
    const list = this.lists.get(key) ?? [...this.list(key)]
    const index = places.get(id) ?? list.length
    places.set(id, index)
    list[index] = record
    this.lists.set(key, list)
    this.touch(key, id)
  }

  remove(key: string, id: string): void {
    const list = this.list(key)
    const rest = list.filter(record => !isRecord(record) || identity(key, record) !== id)
    if (rest.length === list.length) return
    this.lists.set(key, rest)
    this.places.delete(key)
    this.touch(key, id)
  }

  find(key: string, id: string): JsonRecord | undefined {
    const index = this.placesIn(key).get(id)
    return index === undefined ? undefined : this.list(key)[index]
  }

  private placesIn(key: string): Map<string, number> {
    let places = this.places.get(key)
    if (places) return places
    this.places.set(key, places = new Map())
    for (const [index, record] of this.list(key).entries()) {
      if (!isRecord(record)) continue
      const id = identity(key, record)
      if (!places.has(id)) places.set(id, index) // the first one, should there be two
    }
    return places
  }

  /** The slices with the changes in them. */
  result(): Map<string, JsonRecord> {
    const parts = new Map(this.parts)
    for (const [key, list] of this.lists) parts.set(key, { ...parts.get(key), [SliceKinds.get(key)!.array]: list })
    return parts
  }

  /** A duplicate import was joined with another book: its id then stands for the one with that file. */
  bookId(id: string): string {
    if (this.find('books', id)) return id
    const same = this.same.get(id)
    if (same) return same
    const hash = this.find('bookAliases', id)?.fileHash
    if (!hash) return id
    const target = this.withFile(hash)
    return target ? String(target.syncId) : id
  }

  /** A copy of a live book with its reading position laid over it, or null when it is gone or has another file now. */
  book(id: string, hash?: string): JsonRecord | null {
    const record = this.find('books', this.bookId(id))
    if (!record || (hash !== undefined && record.fileHash !== hash)) return null
    const book = { ...record }
    overlayProgress([book], this.list('readingProgress').filter(entry => isRecord(entry) && entry.fileHash === book.fileHash))
    const settled = settleBook(book, this.deletedAt)
    return settled?.isDeleted === true ? null : settled
  }

  /** The live book with this file. */
  withFile(hash: unknown): JsonRecord | undefined {
    return this.list('books').find(book => isRecord(book) && book.fileHash === hash && !this.isGone(book))
  }

  private isGone(book: JsonRecord): boolean {
    const settled = settleBook(book, this.deletedAt)
    return !settled || settled.isDeleted === true
  }

  readonly deletedAt = (mark: string): number => time(this.find('tombstones', mark)?.deletedAt)

  /** When the reading statistics of a book were last cleared. What was read before that does not come back. */
  resetAt(bookId: unknown): number {
    return this.deletedAt(resetMark(bookId))
  }

  checkClock(stamp: number): void {
    if (stamp > this.now + ClockTolerance) this.clockIsWrong = true
  }

  private touch(key: string, id: string): void {
    const ids = this.touched.get(key)
    if (ids) ids.add(id)
    else this.touched.set(key, new Set([id]))
  }
}

/** Applies changes in an order in which books and shelves are there before what is about them, and the time read is known before a position decides whether the book is finished. */
export function applyChanges(draft: Draft, changes: readonly Change[]): void {
  const first = (change: Change) => change.kind === 'book' ? 0 : change.kind === 'session' || change.kind === 'shelf' ? 1 : 2
  for (const change of [...changes].sort((a, b) => first(a) - first(b) || a.at - b.at)) {
    switch (change.kind) {
      case 'position': applyPosition(draft, change); break
      case 'session': applySession(draft, change); break
      case 'status': applyStatus(draft, change); break
      case 'annotation': applyAnnotation(draft, change); break
      case 'readNext': applyReadNext(draft, change); break
      case 'rating': applyRating(draft, change); break
      case 'detail': applyDetail(draft, change); break
      case 'deletion': applyDeletion(draft, change); break
      case 'shelf': applyShelf(draft, change); break
      case 'shelfBook': applyShelfBook(draft, change); break
      case 'book': applyBook(draft, change); break
      case 'cover': applyCover(draft, change); break
      case 'offline': applyOffline(draft, change); break
      case 'word': applyWord(draft, change); break
      case 'lookup': applyLookup(draft, change); break
      case 'log': applyLog(draft, change); break
    }
  }
}

type Of<Kind extends ChangeKind> = Extract<Change, { kind: Kind }>

/** The fields that P.progressDocument of the Kindle takes from the newest state of the book. */
const EntryFields = [
  'syncId', 'fileHash', 'startedReadingAt', 'finishedReadingAt', 'totalReadingSeconds', 'readNextAddedAt', 'readNextUpdatedAt',
  'readNextPinned', 'readingDisposition', 'dispositionReason', 'dispositionUpdatedAt',
]
const PlaceFields = ['lastLocator', 'readingPercent', 'lastReadAt', 'updatedAt']

const defined = (record: JsonRecord): JsonRecord =>
  Object.fromEntries(Object.entries(record).filter(([, value]) => value !== undefined && value !== null))

/** Writes what [changes] says into the book's entry of the progress slice. Undefined clears a field. */
export function putProgress(draft: Draft, book: JsonRecord, changes: JsonRecord): void {
  const entry: JsonRecord = { ...draft.find('readingProgress', String(book.fileHash)) }
  for (const field of [...EntryFields, ...PlaceFields]) entry[field] = book[field]
  Object.assign(entry, changes)
  draft.put('readingProgress', defined(entry))
}

function applyPosition(draft: Draft, { at, book: id, hash, locator, fraction }: Of<'position'>): void {
  const book = draft.book(id, hash)
  if (!book) return
  draft.checkClock(progressStamp(book))
  if (at <= progressStamp(book) || at <= draft.resetAt(book.syncId)) return
  const sessions = draft.list('readingSessions').filter(session => isRecord(session) && session.bookSyncId === book.syncId)
  const seconds = Math.max(time(book.totalReadingSeconds), sessions.reduce((sum, session) => sum + time(session.durationSeconds), 0))
  const counts = seconds >= StartedSeconds
  const settings = isRecord(draft.manifest.document.settings) ? draft.manifest.document.settings : {}
  const finished = counts && fraction >= (book.readingDisposition === 'READING' ? 1 : finishThreshold(settings))
  putProgress(draft, book, {
    lastLocator: locator, readingPercent: fraction, lastReadAt: at, updatedAt: Math.max(at, time(book.updatedAt)),
    totalReadingSeconds: seconds,
    startedReadingAt: time(book.startedReadingAt) || (counts
      ? sessions.reduce((first, session) => Math.min(first, time(session.startedAt) || first), at) : undefined),
    finishedReadingAt: time(book.finishedReadingAt) || (finished ? at : undefined),
  })
}

/** The rules of T.merge in readingtime.lua and mergeReadingSessions in Kotlin: a session only ever grows. */
function applySession(draft: Draft, { session }: Of<'session'>): void {
  const book = draft.book(String(session.bookSyncId), String(session.bookFileHash))
  if (!book || time(session.startedAt) <= draft.resetAt(book.syncId) || draft.find('tombstones', `reading_session:${session.syncId}`)) return
  const old = draft.find('readingSessions', String(session.syncId))
  if (old && (old.startedAt !== session.startedAt || time(old.durationSeconds) >= time(session.durationSeconds) ||
    time(old.endedAt) > time(session.endedAt))) return
  draft.put('readingSessions', { ...old, ...session, bookSyncId: book.syncId })
}

/** What updateDisposition and markFinished of BookRepositoryImpl.kt do. */
function applyStatus(draft: Draft, { at, book: id, hash, status }: Of<'status'>): void {
  const book = draft.book(id, hash)
  if (!book) return
  draft.checkClock(time(book.dispositionUpdatedAt))
  if (at <= time(book.dispositionUpdatedAt)) return
  const changes: JsonRecord = {
    readingDisposition: status === 'FINISHED' ? 'ACTIVE' : status, dispositionReason: undefined, dispositionUpdatedAt: at,
    updatedAt: Math.max(at, time(book.updatedAt)),
  }
  // Someone who read on after this was chosen here is further than it says.
  if (at >= time(book.lastReadAt)) {
    if (status === 'FINISHED') {
      Object.assign(changes, {
        readingPercent: 1, startedReadingAt: time(book.startedReadingAt) || at, finishedReadingAt: time(book.finishedReadingAt) || at,
      })
    } else if (status === 'READING') {
      const again = Number(book.readingPercent) >= 1
      Object.assign(changes, {
        startedReadingAt: time(book.startedReadingAt) || at, finishedReadingAt: undefined,
        readingPercent: again ? 0 : book.readingPercent ?? 0, lastLocator: again ? undefined : book.lastLocator,
        readNextAddedAt: undefined, readNextPinned: false, readNextUpdatedAt: Math.max(at, time(book.readNextUpdatedAt) + 1),
      })
    }
  }
  putProgress(draft, book, changes)
}

/** The rules of H.publish in highlights.lua: the later edit wins, and nothing that was deleted elsewhere comes back. */
function applyAnnotation(draft: Draft, { at, record }: Of<'annotation'>): void {
  const id = String(record.syncId)
  const book = draft.book(String(record.bookSyncId))
  if (!book) return
  const old = draft.find('annotations', id)
  const deletedAt = time(draft.find('tombstones', `annotation:${id}`)?.deletedAt)
  if (old && time(old.updatedAt) >= at) return
  if (record.isDeleted === true) {
    if (old && old.isDeleted !== true) draft.put('annotations', { ...old, isDeleted: true, updatedAt: at })
    if (deletedAt < at) draft.put('tombstones', { syncId: id, entityType: 'annotation', deletedAt: at })
  } else if (deletedAt < at && old?.isDeleted !== true) {
    draft.put('annotations', defined({ ...old, ...record, bookSyncId: book.syncId }))
  }
}

/** The rules of P.readNextDocument in protocol.lua. A book that is in the queue already keeps its place, unless it is given another. */
function applyReadNext(draft: Draft, { at, book: id, queued, place, pinned = false }: Of<'readNext'>): void {
  const book = draft.book(id)
  if (!book) return
  draft.checkClock(readNextStamp(book))
  if (at <= readNextStamp(book) || (place === undefined && queued === time(book.readNextAddedAt) > 0)) return
  putProgress(draft, book, {
    readNextAddedAt: queued ? place ?? at : undefined, readNextUpdatedAt: at, readNextPinned: queued && pinned, updatedAt: Math.max(at, time(book.updatedAt)),
  })
}

/** Into the book itself: Android 0.97.2 and older do not read a rating from the progress slice, where the Kindle writes it. */
function applyRating(draft: Draft, { at, book: id, rating }: Of<'rating'>): void {
  const book = draft.book(id)
  if (!book) return
  draft.checkClock(time(book.ratingUpdatedAt))
  if (at <= time(book.ratingUpdatedAt)) return
  // updatedAt stays: a rating says nothing about the title.
  draft.put('books', { ...draft.find('books', String(book.syncId)), rating, ratingUpdatedAt: at })
}

/**
 * Reading raises updatedAt as well, so a later time alone does not mean that somebody else changed this field. Only when
 * it no longer has the value that the user saw do the times decide.
 */
function applyDetail(draft: Draft, { at, book: id, field, from, to }: Of<'detail'>): void {
  const book = draft.find('books', draft.bookId(id))
  if (!book || book.isDeleted === true || book.source === 'home_library') return
  const now = detailIn(book, field)
  const updatedAt = time(book.updatedAt)
  if (now === to || (now !== from && at < updatedAt)) return
  draft.put('books', defined({ ...book, [field]: to || undefined, updatedAt: at >= updatedAt ? at : updatedAt + 1 }))
}

/** What softDelete and restore of BookRepositoryImpl.kt do. A book that was deleted for good stays gone. */
function applyDeletion(draft: Draft, { at, book: id, deleted }: Of<'deletion'>): void {
  const book = draft.find('books', draft.bookId(id))
  const settled = book && settleBook(book, draft.deletedAt)
  if (!settled || (settled.isDeleted === true) === deleted) return
  const grave = `book:${book.syncId}`
  const decidedAt = Math.max(time(book.deletionUpdatedAt), time(draft.find('tombstones', grave)?.deletedAt))
  draft.checkClock(decidedAt)
  if (at <= decidedAt) return
  draft.put('books', { ...book, isDeleted: deleted, deletionUpdatedAt: at, updatedAt: Math.max(at, time(book.updatedAt)) })
  if (deleted) draft.put('tombstones', { syncId: book.syncId, entityType: 'book', deletedAt: at })
  else draft.remove('tombstones', grave)
}

/** What ShelfRepositoryImpl.kt does. */
function applyShelf(draft: Draft, { at, shelf: id, name }: Of<'shelf'>): void {
  const shelf = draft.find('shelves', id)
  const grave = `shelf:${id}`
  if (time(shelf?.updatedAt) >= at || time(draft.find('tombstones', grave)?.deletedAt) >= at) return
  if (name !== null) {
    if (shelf?.name === name) return
    draft.put('shelves', { createdAt: at, ...shelf, syncId: id, name, updatedAt: at })
    draft.remove('tombstones', grave)
  } else if (shelf) {
    draft.remove('shelves', id)
    for (const { bookSyncId, shelfSyncId } of draft.list('shelfMemberships').filter(member => isRecord(member) && member.shelfSyncId === id)) {
      draft.remove('shelfMemberships', `${bookSyncId}:${shelfSyncId}`)
    }
    draft.put('tombstones', { syncId: id, entityType: 'shelf', deletedAt: at })
  }
}

function applyShelfBook(draft: Draft, { at, shelf, book: id, on }: Of<'shelfBook'>): void {
  const book = draft.find('books', draft.bookId(id))
  if (!book || book.isDeleted === true || !draft.find('shelves', shelf)) return
  const key = `${book.syncId}:${shelf}`
  const member = draft.find('shelfMemberships', key)
  const syncId = `shelf_membership:${key}`
  const grave = `shelf_membership:${syncId}`
  if (on) {
    if (member || time(draft.find('tombstones', grave)?.deletedAt) >= at) return
    draft.put('shelfMemberships', { bookSyncId: book.syncId, shelfSyncId: shelf, createdAt: at })
    draft.remove('tombstones', grave)
  } else if (member && time(member.createdAt) < at) {
    draft.remove('shelfMemberships', key)
    draft.put('tombstones', { syncId, entityType: 'shelf_membership', deletedAt: at })
  }
}

const setBlobs = (draft: Draft, change: Of<'book' | 'cover'>) => {
  if (filesOf(change).some(file => !change.blobs[assetPath(file)])) draft.missing.add(change)
  for (const [path, sha] of Object.entries(change.blobs)) draft.blobs.set(path, sha)
}

/** Not when it was sent before. If another device added the same file, what was done with this book counts for that one. */
function applyBook(draft: Draft, change: Of<'book'>): void {
  const { book: id, record } = change
  if (draft.find('books', id)) return
  const same = draft.withFile(record.fileHash)
  if (same) return void draft.same.set(id, String(same.syncId))
  draft.put('books', record)
  setBlobs(draft, change)
}

/** What updateCover of BookRepositoryImpl.kt does. A phone takes any cover that is not the one it has. */
function applyCover(draft: Draft, change: Of<'cover'>): void {
  const { at, book: id, asset } = change
  const book = draft.find('books', draft.bookId(id))
  if (!book || book.isDeleted === true) return
  const old = isRecord(book.coverAsset) ? time(book.coverAsset.uploadedAt) : 0
  draft.checkClock(old)
  if (at <= old) return
  draft.put('books', { ...book, coverAsset: asset, coverAvailableLocally: true, updatedAt: Math.max(at, time(book.updatedAt)) })
  setBlobs(draft, change)
}

const isOfflineRecord = (book: JsonRecord) => OfflineFormats.some(format => format === book.format)

/** What updateOfflinePages, updateReadingDates and updatePhysicalBookLoan of BookRepositoryImpl.kt do. The later change wins. */
function applyOffline(draft: Draft, { at, book: id, state, format }: Of<'offline'>): void {
  const old = draft.book(id)
  if (!old || !isOfflineRecord(old)) return
  const book = format ? withFormat(old, format) : old
  draft.checkClock(time(book.updatedAt))
  if (at <= time(book.updatedAt)) return
  draft.put('books', defined({ ...book, ...offlineFields(book, state, at), updatedAt: at }))
}

/** The rules of mergeCloudCard in VocabularyCardRepositoryImpl.kt: the later review wins, and a deleted word stays gone. */
function applyWord(draft: Draft, { at, record, deleted }: Of<'word'>): void {
  const id = String(record.syncId)
  const old = draft.find('vocabularyCards', id)
  const stamp = old ? time(old.lastReviewedAt) || time(old.createdAt) : 0
  draft.checkClock(stamp)
  if (at <= stamp || time(draft.find('tombstones', `vocabulary_card:${id}`)?.deletedAt) >= at) return
  if (deleted) {
    if (!old) return
    draft.remove('vocabularyCards', id)
    draft.put('tombstones', { syncId: id, entityType: 'vocabulary_card', deletedAt: at })
    return
  }
  // Saved on two devices: the card that is there already keeps its reviews.
  const word = String(record.word).toLowerCase()
  if (!old && draft.list('vocabularyCards').some(card => isRecord(card) && String(card.word).toLowerCase() === word)) return
  draft.put('vocabularyCards', defined({ ...old, ...record, ...record.bookSyncId ? { bookSyncId: draft.bookId(String(record.bookSyncId)) } : {} }))
}

/** The rules of mergeCloudCounter and removeWord in WordLookupStatRepositoryImpl.kt: a count only ever grows. */
function applyLookup(draft: Draft, { at, word, device, count }: Of<'lookup'>): void {
  const syncId = lookupGrave(word)
  if (time(draft.find('tombstones', `word_lookup:${syncId}`)?.deletedAt) >= at) return
  if (!count) {
    const counters = draft.list('wordLookupCounters').filter(record => isRecord(record) && record.word === word && time(record.lastLookedUpAt) <= at)
    for (const counter of counters) draft.remove('wordLookupCounters', identity('wordLookupCounters', counter))
    if (counters.length) draft.put('tombstones', { syncId, entityType: 'word_lookup', deletedAt: at })
    return
  }
  const old = draft.find('wordLookupCounters', lookupId(word, device))
  draft.checkClock(time(old?.lastLookedUpAt))
  if (old && time(old.count) >= count && time(old.lastLookedUpAt) >= at) return
  draft.put('wordLookupCounters', {
    word, writerOrigin: device, ...old, count: Math.max(time(old?.count), count), lastLookedUpAt: Math.max(time(old?.lastLookedUpAt), at),
  })
}

/** What recordPhysicalReadingSession and recordExternalReadingSession of BookRepositoryImpl.kt do, and deletePhysicalSession. */
function applyLog(draft: Draft, { at, book: id, session, pages, percent, moves, removed }: Of<'log'>): void {
  const book = draft.book(id)
  if (!book || !isOfflineRecord(book)) return
  const grave = `reading_session:${session.syncId}`
  const old = draft.find('readingSessions', String(session.syncId))
  draft.checkClock(time(book.updatedAt))
  // The time is added to the newest state of the book, so it counts even if the book was changed elsewhere after it.
  const updatedAt = Math.max(at, time(book.updatedAt) + 1)
  const total = time(book.totalReadingSeconds)
  if (removed) {
    if (!old) return
    draft.remove('readingSessions', String(session.syncId))
    draft.put('tombstones', { syncId: session.syncId, entityType: 'reading_session', deletedAt: at })
    draft.put('books', { ...book, totalReadingSeconds: Math.max(total - time(old.durationSeconds), 0), updatedAt })
    return
  }
  const [startedAt, endedAt] = [time(session.startedAt), time(session.endedAt)]
  if (old || startedAt <= draft.resetAt(book.syncId) || draft.find('tombstones', grave)) return
  draft.put('readingSessions', { ...session, bookSyncId: book.syncId })
  const next: JsonRecord = {
    ...book, totalReadingSeconds: total + time(session.durationSeconds), startedReadingAt: Math.min(time(book.startedReadingAt) || startedAt, startedAt),
    lastReadAt: Math.max(time(book.lastReadAt), endedAt), updatedAt,
  }
  if (book.format === 'PHYSICAL' ? moves : percent !== null && endedAt >= time(book.lastReadAt)) {
    const all = pages ?? time(book.pageEstimate)
    const there = percent ?? (all ? Math.min(Number(session.endPage) / all, 1) : Number(book.readingPercent ?? 0))
    next.readingPercent = there
    if (book.format === 'PHYSICAL' && all) next.pageEstimate = all
    // Reading a printed book again takes its finish back, as on Android.
    next.finishedReadingAt = there >= 1 ? time(book.finishedReadingAt) || endedAt : book.format === 'PHYSICAL' ? undefined : book.finishedReadingAt
  }
  draft.put('books', defined(next))
}
