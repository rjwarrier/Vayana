/**
 * Changes made in this browser, applied to the raw records of a library (DESIGN.md 5 and 6.4). The same functions show
 * a change at once and publish it later. Each is safe to apply twice, and to records that changed in the meantime.
 */
import { finishThreshold } from '../library/books.ts'
import { overlayProgress, progressStamp } from './overlay.ts'
import { SliceKinds, isRecord, type JsonRecord, type Manifest, type Parts } from './snapshot.ts'

export type Disposition = 'READING' | 'PAUSED' | 'DNF' | 'NOT_READING'

/** [at] is when the user did it, always later than what it replaced. [hash] is the book's file at that time. */
export type Change =
  | { kind: 'position'; at: number; book: string; hash: string; locator: string; fraction: number }
  | { kind: 'session'; at: number; session: JsonRecord }
  | { kind: 'status'; at: number; book: string; hash: string; status: Disposition | 'FINISHED' }
export type ChangeKind = Change['kind']

/** A later change with the same key takes the place of an earlier one that was not sent yet. */
export const keyOf = (change: Change): string =>
  `${change.kind}:${change.kind === 'session' ? change.session.syncId : change.book}`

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
    default: return String(record.syncId)
  }
}

export class Draft {
  readonly manifest: Manifest
  /** The slices that differ from the library, and the records in them that a change was about. */
  readonly touched = new Map<string, Set<string>>()
  /** Another device's clock is so far ahead that nothing written here could count as newer. */
  clockIsWrong = false
  private readonly parts: Parts
  private readonly lists = new Map<string, JsonRecord[]>()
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
    const list = [...this.list(key)]
    const index = list.findIndex(other => isRecord(other) && identity(key, other) === id)
    if (index < 0) list.push(record)
    else list[index] = record
    this.lists.set(key, list)
    this.touch(key, id)
  }

  remove(key: string, id: string): void {
    const list = this.list(key)
    const rest = list.filter(record => !isRecord(record) || identity(key, record) !== id)
    if (rest.length === list.length) return
    this.lists.set(key, rest)
    this.touch(key, id)
  }

  find(key: string, id: string): JsonRecord | undefined {
    return this.list(key).find(record => isRecord(record) && identity(key, record) === id)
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
    const hash = this.find('bookAliases', id)?.fileHash
    if (!hash) return id
    const target = this.list('books').find(book => isRecord(book) && book.fileHash === hash && book.isDeleted !== true)
    return target ? String(target.syncId) : id
  }

  /** A copy of a live book with its reading position laid over it, or null when it is gone or has another file now. */
  book(id: string, hash?: string): JsonRecord | null {
    const record = this.find('books', this.bookId(id))
    if (!record || record.isDeleted === true || (hash !== undefined && record.fileHash !== hash)) return null
    const book = { ...record }
    overlayProgress([book], this.list('readingProgress').filter(entry => isRecord(entry) && entry.fileHash === book.fileHash))
    return book
  }

  /** When the reading statistics of a book were last cleared. What was read before that does not come back. */
  resetAt(bookId: unknown): number {
    return time(this.find('tombstones', `reading_progress_reset:reset:${bookId}`)?.deletedAt)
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

/** Applies changes in an order in which the time read is known before a position decides whether the book is finished. */
export function applyChanges(draft: Draft, changes: readonly Change[]): void {
  const first = (change: Change) => change.kind === 'session' ? 0 : 1
  for (const change of [...changes].sort((a, b) => first(a) - first(b) || a.at - b.at)) {
    switch (change.kind) {
      case 'position': applyPosition(draft, change); break
      case 'session': applySession(draft, change); break
      case 'status': applyStatus(draft, change); break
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

/** Writes what [changes] says into the book's entry of the progress slice. Undefined clears a field. */
export function putProgress(draft: Draft, book: JsonRecord, changes: JsonRecord): void {
  const entry: JsonRecord = { ...draft.find('readingProgress', String(book.fileHash)) }
  for (const field of [...EntryFields, ...PlaceFields]) entry[field] = book[field]
  Object.assign(entry, changes)
  for (const [field, value] of Object.entries(entry)) if (value === undefined || value === null) delete entry[field]
  draft.put('readingProgress', entry)
}

function applyPosition(draft: Draft, { at, book: id, hash, locator, fraction }: Of<'position'>): void {
  const book = draft.book(id, hash)
  if (!book) return
  draft.checkClock(progressStamp(book))
  if (at <= progressStamp(book) || at <= draft.resetAt(book.syncId)) return
  const sessions = draft.list('readingSessions').filter(session => session.bookSyncId === book.syncId)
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
