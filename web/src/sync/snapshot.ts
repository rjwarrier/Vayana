/**
 * Reading a snapshot (DESIGN.md 6.1 and 6.3), as PortableSnapshotJson.kt does. Records are kept as the JSON they
 * came in: a field this app does not know must survive when the record is published again.
 */
import { MaxSliceBytes } from './zip.ts'
import { isSessionGone, settleBook } from './graves.ts'
import { overlayProgress } from './overlay.ts'

export type JsonRecord = Record<string, unknown>
export type RecordArray =
  'books' | 'annotations' | 'shelves' | 'shelfMemberships' | 'readingSessions' | 'vocabularyCards' |
  'wordLookupCounters' | 'bookAliases' | 'tombstones'

interface SliceKind { array: RecordArray; file: string }

const quoteShards = Array.from({ length: 16 }, (_, shard) => shard.toString(16))

/** Every slice this version understands. The manifest may name others, which are left where they are. */
export const SliceKinds: ReadonlyMap<string, SliceKind> = new Map<string, SliceKind>([
  ['annotations', { array: 'annotations', file: 'annotations' }],
  ['communityQuotes', { array: 'annotations', file: 'community-quotes' }],
  ...quoteShards.map((shard): [string, SliceKind] =>
    [`communityQuotes.${shard}`, { array: 'annotations', file: `community-quotes-${shard}` }]),
  ['shelves', { array: 'shelves', file: 'shelves' }],
  ['shelfMemberships', { array: 'shelfMemberships', file: 'shelf-memberships' }],
  ['readingSessions', { array: 'readingSessions', file: 'reading-sessions' }],
  ['vocabularyCards', { array: 'vocabularyCards', file: 'vocabulary-cards' }],
  ['wordLookupCounters', { array: 'wordLookupCounters', file: 'word-lookup-counters' }],
  ['bookAliases', { array: 'bookAliases', file: 'book-aliases' }],
  ['tombstones', { array: 'tombstones', file: 'tombstones' }],
  ['books', { array: 'books', file: 'books' }],
  ['readingProgress', { array: 'books', file: 'reading-progress' }],
])

const MaxRecords: Record<RecordArray, number> = {
  books: 20_000, annotations: 100_000, shelves: 20_000, shelfMemberships: 100_000, readingSessions: 200_000,
  vocabularyCards: 100_000, wordLookupCounters: 100_000, bookAliases: 20_000, tombstones: 100_000,
}

export class SnapshotError extends Error {
  readonly reason: 'newer' | 'damaged'

  constructor(reason: 'newer' | 'damaged', message: string) {
    super(message)
    this.name = 'SnapshotError'
    this.reason = reason
  }
}

export const isRecord = (value: unknown): value is JsonRecord =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

function parseObject(text: string, what: string): JsonRecord {
  if (text.length > MaxSliceBytes) throw new SnapshotError('damaged', `The ${what} is too large`)
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    throw new SnapshotError('damaged', `The ${what} could not be read`)
  }
  if (!isRecord(value)) throw new SnapshotError('damaged', `The ${what} could not be read`)
  return value
}

export interface Manifest {
  document: JsonRecord
  /** The files to fetch, for the slices this version understands. */
  paths: Map<string, string>
}

export function parseManifest(text: string): Manifest {
  const document = parseObject(text, 'library index')
  const sliceVersion = document.sliceVersion ?? 0
  if (document.formatVersion !== 1 || ![0, 1, 2].includes(sliceVersion as number)) {
    throw new SnapshotError('newer', 'This library was saved by a newer Vayana. Update the web app to open it')
  }
  const paths = new Map<string, string>()
  const slices = isRecord(document.slices) ? document.slices : {}
  for (const [key, { file }] of SliceKinds) {
    const path = slices[key]
    if (path === undefined || path === null) continue
    if (typeof path !== 'string' || path.length > 240 ||
      !new RegExp(`^vayana/snapshot-slices/[1-9][0-9]*/${file}\\.(?:json|zip)$`).test(path)) {
      throw new SnapshotError('damaged', `The library index has a bad path for ${key}`)
    }
    paths.set(key, path)
  }
  if (!paths.has('books') && !Array.isArray(document.books)) {
    throw new SnapshotError('damaged', 'The library index has no book list')
  }
  return { document, paths }
}

export type Snapshot = Record<RecordArray, JsonRecord[]>

/** The documents of the slices, by slice. */
export type Parts = ReadonlyMap<string, JsonRecord>

/**
 * [sliceTexts] must hold every slice of the manifest: a slice that failed to load must stop the sync, as treating it
 * as empty would look like a deletion.
 */
export function parseParts(manifest: Manifest, sliceTexts: ReadonlyMap<string, string>): Parts {
  return new Map([...manifest.paths].map(([key, path]) => {
    const text = sliceTexts.get(key)
    if (text === undefined) throw new SnapshotError('damaged', `A part of the library is missing (${path})`)
    return [key, parseObject(text, `file for ${key}`)]
  }))
}

/**
 * What was worked out from lists that have not changed since. A change replaces the lists it is about and leaves the
 * others as they are, so that showing it need not go through all of a large library. Held only as long as the lists.
 */
const joined = new WeakMap<object, { lists: readonly unknown[]; records: JsonRecord[] }>()
const marksIn = new WeakMap<JsonRecord[], Map<string, number>>()
const sessionsLeft = new WeakMap<JsonRecord[], { marks: Map<string, number>; records: JsonRecord[] }>()

function join(lists: readonly unknown[][]): JsonRecord[] {
  const [first] = lists
  if (!first) return []
  const last = joined.get(first)
  if (last && last.lists.length === lists.length && last.lists.every((list, index) => list === lists[index])) return last.records
  const records = lists.flatMap(list => list.filter(isRecord))
  joined.set(first, { lists, records })
  return records
}

/** Every record of the library, with the reading positions laid over the books and without what was deleted. The records in [parts] stay as they are, and nobody may change the lists of the result. */
export function assembleSnapshot(manifest: Manifest, parts: Parts): Snapshot {
  const snapshot = {} as Snapshot
  const lists = new Map<RecordArray, unknown[][]>()
  const append = (array: RecordArray, records: unknown) => {
    if (!Array.isArray(records)) throw new SnapshotError('damaged', `The library has no list of ${array}`)
    const same = lists.get(array)
    if (same) same.push(records)
    else lists.set(array, [records])
  }
  const progress: JsonRecord[] = []
  for (const [key, document] of parts) {
    const { array } = SliceKinds.get(key)!
    const records = document[array]
    if (key === 'readingProgress') progress.push(...(Array.isArray(records) ? records.filter(isRecord) : []))
    else append(array, records)
  }
  // Snapshots from before slices keep their records in the manifest itself.
  for (const array of Object.keys(MaxRecords) as RecordArray[]) {
    if (!lists.has(array)) append(array, manifest.document[array] ?? [])
    snapshot[array] = join(lists.get(array)!)
    if (snapshot[array].length > MaxRecords[array]) throw new SnapshotError('damaged', `The library has too many ${array}`)
  }
  snapshot.books = snapshot.books.map(book => ({ ...book }))
  overlayProgress(snapshot.books, progress)
  let marks = marksIn.get(snapshot.tombstones)
  if (!marks) marksIn.set(snapshot.tombstones, marks = new Map(snapshot.tombstones.map(({ entityType, syncId, deletedAt }) => [`${entityType}:${syncId}`, Number(deletedAt) || 0])))
  const deletedAt = (mark: string) => marks!.get(mark) ?? 0
  snapshot.books = snapshot.books.map(book => settleBook(book, deletedAt)).filter(book => book !== null)
  const all = snapshot.readingSessions
  const left = sessionsLeft.get(all)
  if (left?.marks === marks) snapshot.readingSessions = left.records
  else {
    snapshot.readingSessions = all.filter(session => !isSessionGone(session, deletedAt))
    sessionsLeft.set(all, { marks, records: snapshot.readingSessions })
  }
  return snapshot
}
