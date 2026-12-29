/**
 * What the screens show: the synced records in a safe shape, with the status, search and sorting rules of Android's
 * Book.kt and LibraryViewModel.kt. A book must not be "Reading" on one device and "Not started" on another.
 */
import type { AssetReference } from '../crypto/envelope.ts'
import type { Library } from '../sync/library.ts'
import { progressStamp } from '../sync/overlay.ts'
import { isRecord, type JsonRecord } from '../sync/snapshot.ts'
import { toLookups, type LookedUp } from './lookups.ts'
import { finishDates, smartShelves } from './plans.ts'
import { toCards, type Card } from './words.ts'

export interface Book {
  id: string
  title: string
  author: string
  series: string
  seriesNumber: string
  description: string
  tags: string[]
  format: string
  fileHash: string
  file: AssetReference | null
  cover: AssetReference | null
  percent: number
  rating: number
  pages: number
  createdAt: number
  /** Where the user is in the book: a CFI, or something only the device that wrote it understands. */
  locator: string
  lastReadAt: number
  /** When the place was last decided, on any device. */
  placeAt: number
  /** The newest time in the record. A change must be later to count. */
  changedAt: number
  startedAt: number
  finishedAt: number
  readSeconds: number
  disposition: string
  dispositionReason: string
  readNextAt: number
  readNextPinned: boolean
  /** Home Library owns the title, author, series and tags of the books it shares. */
  mirrored: boolean
  /** A printed book that has to go back, and when. */
  borrowed: boolean
  returnAt: number
}

export interface Shelf { id: string; name: string; books: Book[]; changedAt: number }
export type NoteType = 'HIGHLIGHT' | 'UNDERLINE' | 'BOOKMARK' | 'NOTE'
export interface Note {
  id: string
  bookId: string
  type: NoteType
  color: string
  locator: string
  chapter: string
  chapterHref: string
  text: string
  note: string
  /** For Android's flashcards. */
  question: string
  createdAt: number
  updatedAt: number
  /** Imported from Goodreads, not made by the user. */
  popular: boolean
}
export interface ReadingSession { id: string; bookId: string; startedAt: number; endedAt: number; seconds: number; listened: number; device: string; /** When it was not paused, if that is known: `start:end,…` */ intervals?: string; /** Of a printed book. */ startPage?: number; endPage?: number }

export interface LibraryView {
  books: Book[]
  /** Books in Recently deleted, the last one first, with the time from which Android removes them for good, if it does. */
  deleted: { book: Book; at: number; until: number }[]
  byId: ReadonlyMap<string, Book>
  shelves: Shelf[]
  notes: Note[]
  sessions: ReadingSession[]
  cards: Card[]
  /** Words that were looked up, the most often first. */
  lookups: LookedUp[]
  /** The fraction of a book from which it counts as finished. */
  /** How many books may wait in Read next. */
  readNextLimit: number
  finishedFrom: number
  /** 0 when there is no goal. */
  goalMinutes: number
  yearGoal: number
  /** 0 for Sunday, 1 for Monday. */
  weekStart: number
  /** Whether reading in Kelvi counts towards the daily goal. */
  countKelvi: boolean
  /** The book beside the list before another is chosen, and whether the user wants one there. */
  lastRead: Book | undefined
  sideBySide: boolean
  /** Shelves that fill themselves. */
  smart: { id: string; name: string; books: Book[] }[]
  /** The day a book should be finished by, by its id. */
  finishBy: ReadonlyMap<string, string>
  /** What the user chose to see on the Desk. */
  desk: { today: boolean; week: boolean; next: boolean; nextCount: number }
}

const words = (value: unknown) => typeof value === 'string' ? value.trim() : ''
const count = (value: unknown) => typeof value === 'number' && value > 0 ? value : 0
const asset = (value: unknown) => isRecord(value) ? value as unknown as AssetReference : null

export function toBook(record: JsonRecord): Book {
  return {
    id: words(record.syncId),
    title: words(record.title),
    author: words(record.author),
    series: words(record.series),
    seriesNumber: words(record.seriesNumber),
    description: words(record.description),
    tags: words(record.tagsCsv).split(',').map(tag => tag.trim()).filter(Boolean),
    format: words(record.format) || 'EPUB',
    fileHash: words(record.fileHash),
    file: asset(record.fileAsset),
    cover: asset(record.coverAsset),
    percent: Math.min(count(record.readingPercent), 1),
    rating: Math.min(count(record.rating), 5),
    pages: count(record.pageEstimate),
    createdAt: count(record.createdAt),
    locator: words(record.lastLocator),
    lastReadAt: count(record.lastReadAt),
    placeAt: progressStamp(record),
    changedAt: Math.max(...['updatedAt', 'lastReadAt', 'dispositionUpdatedAt', 'readNextUpdatedAt', 'ratingUpdatedAt', 'deletionUpdatedAt'].map(field => count(record[field]))),
    startedAt: count(record.startedReadingAt),
    finishedAt: count(record.finishedReadingAt),
    readSeconds: count(record.totalReadingSeconds),
    disposition: words(record.readingDisposition) || 'ACTIVE',
    dispositionReason: words(record.dispositionReason),
    readNextAt: count(record.readNextAddedAt),
    readNextPinned: record.readNextPinned === true,
    mirrored: record.source === 'home_library',
    borrowed: record.physicalOwnership === 'BORROWED',
    returnAt: count(record.borrowReturnAt),
  }
}

/** Makes something of each record only once. Records are never changed, only replaced, and what is made of them is not changed either. */
function once<T extends object>(make: (record: JsonRecord) => T): (record: JsonRecord) => T {
  const made = new WeakMap<JsonRecord, T>()
  return record => {
    let one = made.get(record)
    if (!one) made.set(record, one = make(record))
    return one
  }
}

const toNote = once((record: JsonRecord): Note => {
  const type = words(record.type) as NoteType
  const color = words(record.colorKey)
  const locator = words(record.locator)
  return {
    id: words(record.syncId),
    bookId: words(record.bookSyncId),
    type,
    color,
    locator,
    chapter: words(record.chapterTitle),
    chapterHref: words(record.chapterHref),
    text: words(record.selectedText),
    note: words(record.readerNote),
    question: words(record.reviewQuestion),
    createdAt: count(record.createdAt),
    updatedAt: count(record.updatedAt),
    popular: type === 'UNDERLINE' && color === 'popular' && /^(goodreads-)?quote:/.test(locator),
  }
})

const toSession = once((record: JsonRecord): ReadingSession => ({
  id: words(record.syncId),
  bookId: words(record.bookSyncId),
  startedAt: count(record.startedAt),
  endedAt: count(record.endedAt),
  seconds: count(record.durationSeconds),
  listened: count(record.listenedSeconds),
  device: words(record.deviceName),
  ...typeof record.activeIntervals === 'string' && { intervals: record.activeIntervals },
  ...typeof record.startPage === 'number' && typeof record.endPage === 'number' && { startPage: record.startPage, endPage: record.endPage },
}))

// ---- Details the user can change ----

/** With the longest value Android takes. It would drop a longer one, and with a longer title the whole book. */
export const Details = { title: 512, author: 512, series: 512, seriesNumber: 512, tagsCsv: 1024, description: 16_384 } as const
export type DetailField = keyof typeof Details

/** The rules of normalizedBookTagsCsv in BookTags.kt. */
export function normalTags(csv: string): string {
  const tags = new Map<string, string>()
  for (const part of csv.split(',')) {
    const tag = part.replace(/\p{Cc}/gu, ' ').trim().replace(/\s+/g, ' ').slice(0, 40).trim()
    const key = tag.toLowerCase()
    if (tag && key !== 'null' && !tags.has(key)) tags.set(key, tag)
  }
  return [...tags.values()].slice(0, 32).join(', ').slice(0, Details.tagsCsv).replace(/[, ]+$/, '')
}
/** One field of a book's record as the user sees and edits it. */
export function detailIn(record: JsonRecord, field: DetailField): string {
  const value = words(record[field])
  return field === 'tagsCsv' ? normalTags(value) : value.replaceAll('\r\n', '\n').trim()
}
export const detailOf = ({ tags, ...book }: Book, field: DetailField): string => detailIn({ ...book, tagsCsv: tags.join(',') }, field)

/** When a change to [book] made now happened: later than everything that is known of the book. */
export const stampFor = (book: Book, now = Date.now()) => Math.max(now, book.changedAt + 1)

function group<T>(items: T[], key: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>()
  for (const item of items) {
    const same = groups.get(key(item))
    if (same) same.push(item)
    else groups.set(key(item), [item])
  }
  return groups
}

/** The fraction of a book from which it counts as finished, from the settings Android shares. */
export function finishThreshold(settings: JsonRecord): number {
  const percent = Number(settings['library.finished_percent'])
  return percent >= 90 && percent <= 100 ? percent / 100 : 0.98
}

/** A whole number from the settings. Android stores them as text, and 0 can be a choice. */
function setting(settings: JsonRecord, key: string, fallback: number, most: number): number {
  const value = Number(settings[key] ?? NaN)
  return Number.isInteger(value) && value >= 0 ? Math.min(value, most) : fallback
}

export function viewLibrary({ snapshot, settings }: Pick<Library, 'snapshot' | 'settings'>, now = Date.now()): LibraryView {
  const books = snapshot.books.filter(record => record.isDeleted !== true && words(record.syncId)).map(toBook)
  const byId = new Map(books.map(book => [book.id, book]))
  const purged = new Set(snapshot.tombstones.filter(({ entityType }) => entityType === 'book_purge').map(({ syncId }) => syncId))
  const keepDays = Number(/^DAYS_(\d+)$/i.exec(words(settings['library.recently_deleted_retention']))?.[1] ?? 0)
  const members = group(snapshot.shelfMemberships, record => words(record.shelfSyncId))
  const notes = snapshot.annotations.filter(record => record.isDeleted !== true).map(toNote).filter(note => byId.has(note.bookId))
  const finishedFrom = finishThreshold(settings)
  return {
    books,
    byId,
    smart: smartShelves({ books, notes, finishedFrom }, settings, now),
    finishBy: finishDates(settings),
    shelves: snapshot.shelves.map(record => ({
      id: words(record.syncId),
      name: words(record.name),
      changedAt: count(record.updatedAt),
      books: (members.get(words(record.syncId)) ?? []).flatMap(member => byId.get(words(member.bookSyncId)) ?? []),
    })).sort((a, b) => compare(a.name.toLowerCase(), b.name.toLowerCase())),
    notes,
    sessions: snapshot.readingSessions.map(toSession),
    cards: toCards(snapshot.vocabularyCards),
    lookups: toLookups(snapshot.wordLookupCounters, snapshot.tombstones),
    deleted: snapshot.books.filter(record => record.isDeleted === true && words(record.syncId) && !purged.has(`purge:${words(record.syncId)}`))
      .map(record => {
        const at = count(record.deletionUpdatedAt) || count(record.updatedAt)
        return { book: toBook(record), at, until: keepDays ? at + keepDays * 24 * 60 * 60 * 1000 : 0 }
      }).sort((a, b) => b.at - a.at),
    readNextLimit: Math.min(Math.max(Math.floor(Number(settings['library.read_next_capacity'])) || 10, 2), 50),
    finishedFrom,
    goalMinutes: setting(settings, 'goals.daily_reading_minutes', 20, 180),
    yearGoal: setting(settings, 'goals.yearly_books', 12, 100),
    weekStart: settings['goals.week_start'] === 'MONDAY' ? 1 : 0,
    countKelvi: String(settings['reading.include_kelvi_in_daily_time']) === 'true',
    lastRead: books.reduce<Book | undefined>((last, book) => book.lastReadAt > (last?.lastReadAt ?? 0) ? book : last, undefined),
    sideBySide: String(settings['appearance.landscape_two_column_layout']) !== 'false',
    desk: {
      today: String(settings['library.today_card']) !== 'false',
      week: String(settings['library.today_card_show_week']) !== 'false',
      next: String(settings['library.read_next_enabled']) !== 'false',
      nextCount: Math.max(setting(settings, 'library.read_next_recommendation_count', 3, 5), 1),
    },
  }
}

// ---- Status, as in Book.kt ----

const StartedReadingSeconds = 300
const RereadGrace = 60 * 60 * 1000

export const isOffline = (book: Book) => ['PHYSICAL', 'AUDIOBOOK', 'OTHER_EBOOK'].includes(book.format)
/** The formats whose files the reader makes safe before showing them (DESIGN.md 4.4). */
export const canOpen = (book: Book) => book.file !== null && (book.format === 'EPUB' || book.format === 'PDF')
const isActive = (book: Book) => book.disposition === 'ACTIVE' || book.disposition === 'READING'

/** Opening an ebook does not start it, five minutes of reading do. A book read outside the app counts from any record. */
export const hasStarted = (book: Book) => book.disposition === 'READING' || book.finishedAt > 0 || (isOffline(book)
  ? book.startedAt > 0 || book.percent > 0 || book.lastReadAt > 0 || book.readSeconds > 0
  : book.readSeconds >= StartedReadingSeconds)

export const shownPercent = (book: Book) => hasStarted(book) ? book.percent : 0

const isBeingReread = (book: Book, finishedFrom: number) => book.finishedAt > 0 &&
  book.lastReadAt > book.finishedAt + RereadGrace && book.percent < finishedFrom

const isFinishedNow = (book: Book, finishedFrom: number) =>
  (book.finishedAt > 0 || (book.percent >= 1 && hasStarted(book))) && !isBeingReread(book, finishedFrom)

export const isCurrentlyReading = (book: Book, finishedFrom: number) =>
  isActive(book) && hasStarted(book) && !isFinishedNow(book, finishedFrom) &&
  (book.disposition === 'READING' || book.percent < finishedFrom)

export const Statuses = ['reading', 'notStarted', 'finished', 'paused', 'dnf'] as const
export type Status = typeof Statuses[number]

/** Android's library filters. A book can match two of them, such as finished and later paused. */
export const hasStatus: Record<Status, (book: Book, finishedFrom: number) => boolean> = {
  reading: isCurrentlyReading,
  finished: (book, finishedFrom) => isFinishedNow(book, finishedFrom) ||
    (book.disposition !== 'READING' && book.disposition !== 'NOT_READING' && shownPercent(book) >= finishedFrom),
  paused: book => book.disposition === 'PAUSED',
  dnf: book => book.disposition === 'DNF',
  notStarted: book => isActive(book) && !hasStarted(book),
}

/** The one status to show on a book. What the user chose comes before what the numbers say. */
export function statusOf(book: Book, finishedFrom: number): Status | 'notReading' {
  return (['paused', 'dnf', 'finished', 'reading', 'notStarted'] as const)
    .find(status => hasStatus[status](book, finishedFrom)) ?? 'notReading'
}

// ---- Search, filters and sorting, as in LibraryViewModel.kt ----

export const Sorts = ['added', 'title', 'author', 'lastRead', 'progress'] as const
export type Sort = typeof Sorts[number]

export interface Selection {
  query: string
  status: Status | ''
  shelf: string
  tag: string
  format: string
  /** As seriesKey makes it. */
  series: string
  sort: Sort
  descending: boolean
}
export const everything: Selection = {
  query: '', status: '', shelf: '', tag: '', format: '', series: '', sort: 'added', descending: true,
}

export const compare = <T extends string | number>(a: T, b: T) => a < b ? -1 : a > b ? 1 : 0
const sameTag = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

export function matches(query: string, ...fields: string[]): boolean {
  const wanted = query.trim().toLowerCase()
  return !wanted || fields.some(field => field.toLowerCase().includes(wanted))
}

const SortKeys: Record<Sort, (book: Book) => string | number> = {
  added: book => book.createdAt,
  title: book => book.title.toLowerCase(),
  author: book => book.author.toLowerCase(),
  lastRead: book => book.lastReadAt,
  progress: book => book.percent,
}

export function selectBooks({ books, shelves, finishedFrom }: LibraryView, selection: Selection): Book[] {
  const { query, status, shelf, tag, format, series, sort, descending } = selection
  const onShelf = shelf && new Set(shelves.find(({ id }) => id === shelf)?.books)
  const key = SortKeys[sort]
  return books.filter(book =>
    (!status || hasStatus[status](book, finishedFrom)) &&
    (!onShelf || onShelf.has(book)) &&
    (!tag || book.tags.some(other => sameTag(other, tag))) &&
    (!format || book.format === format) &&
    (!series || seriesKey(book.series) === series) &&
    matches(query, book.title, book.author, book.series, book.seriesNumber, book.tags.join(','), book.description),
  ).map(book => ({ book, key: key(book), title: book.title.toLowerCase() })).sort((a, b) =>
    (descending ? compare(b.key, a.key) : compare(a.key, b.key)) ||
    (sort === 'title' ? b.book.createdAt - a.book.createdAt : compare(a.title, b.title)),
  ).map(({ book }) => book)
}

export const seriesKey = (series: string) => series.trim().toLowerCase()
/** The books of a series one after the other, those without a number last. */
export function inSeries(books: Book[]): Book[] {
  const place = ({ seriesNumber }: Book) => seriesNumber && Number.isFinite(Number(seriesNumber)) ? Number(seriesNumber) : Infinity
  return [...books].sort((a, b) => compare(place(a), place(b)) || compare(a.title.toLowerCase(), b.title.toLowerCase()) || compare(a.id, b.id))
}
export interface Series { key: string; name: string; books: Book[] }
/** [books] with each series of two or more as one, where its first book was. */
export function withSeries(books: Book[]): (Book | Series)[] {
  const all = group(books.filter(({ series }) => seriesKey(series)), ({ series }) => seriesKey(series))
  const seen = new Set<string>()
  return books.flatMap((book): (Book | Series)[] => {
    const key = seriesKey(book.series)
    const members = all.get(key)
    if (!members || members.length < 2) return [book]
    if (seen.has(key)) return []
    seen.add(key)
    return [{ key, name: members[0]!.series, books: inSeries(members) }]
  })
}

export function allTags(books: Book[]): string[] {
  const tags = new Map<string, string>()
  for (const book of books) for (const tag of book.tags) if (!tags.has(tag.toLowerCase())) tags.set(tag.toLowerCase(), tag)
  return [...tags].sort(([a], [b]) => compare(a, b)).map(([, tag]) => tag)
}

// ---- Home ----

export const continueReading = ({ books, finishedFrom }: LibraryView) =>
  books.filter(book => isCurrentlyReading(book, finishedFrom))
    .sort((a, b) => (b.lastReadAt || b.startedAt) - (a.lastReadAt || a.startedAt) || compare(a.id, b.id))

export const readNext = ({ books }: LibraryView) => books.filter(book => book.readNextAt > 0)
  .sort((a, b) => Number(b.readNextPinned) - Number(a.readNextPinned) || a.readNextAt - b.readNextAt || compare(a.id, b.id))

export const recentlyAdded = ({ books }: LibraryView, limit: number) =>
  [...books].sort((a, b) => b.createdAt - a.createdAt || compare(a.id, b.id)).slice(0, limit)

/** Time in Kelvi counts towards the day only if the user chose that. It always counts in the totals. */
export const countsToday = ({ id }: ReadingSession, { countKelvi }: LibraryView) => countKelvi || !id.startsWith('kelvi-')

// ---- Notebook ----

export const Colors = ['yellow', 'green', 'blue', 'pink'] as const
export interface NoteSelection { query: string; type: NoteType | ''; color: string; book: string; popular: boolean }
export const allNotes: NoteSelection = { query: '', type: '', color: '', book: '', popular: false }

/** Notes by book, the book with the newest note first, each in the order they were made. */
export function selectNotes({ notes, byId }: LibraryView, { query, type, color, book: only, popular }: NoteSelection): { book: Book; notes: Note[]; newest: number }[] {
  const wanted = notes.filter(note => {
    const book = byId.get(note.bookId)!
    return note.popular === popular && (!type || note.type === type) && (!only || note.bookId === only) &&
      (!color || (note.color === color && note.type !== 'BOOKMARK')) &&
      matches(query, note.text, note.note, note.question, note.chapter, book.title, book.author)
  })
  return [...group(wanted, note => note.bookId)]
    .map(([id, found]) => ({
      book: byId.get(id)!, notes: found.sort((a, b) => a.createdAt - b.createdAt),
      newest: found.reduce((latest, note) => Math.max(latest, note.updatedAt), 0),
    }))
    .sort((a, b) => b.newest - a.newest)
}
