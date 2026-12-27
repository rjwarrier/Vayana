/**
 * Lays the reading-progress slice over the books, field group by field group, each with its own clock (DESIGN.md 6.5).
 * The same rules as P.overlay in kindle/vayana.koplugin/protocol.lua and patchPortableReadingProgressOnly in Kotlin.
 */
import type { JsonRecord } from './snapshot.ts'

const Dispositions = new Set(['ACTIVE', 'READING', 'PAUSED', 'DNF', 'NOT_READING'])
const ProgressFields = [
  'lastLocator', 'readingPercent', 'lastReadAt', 'startedReadingAt', 'finishedReadingAt', 'totalReadingSeconds',
]

const time = (value: unknown) => typeof value === 'number' && value > 0 ? value : 0
const within = (value: unknown, max: number) => typeof value === 'number' && value >= 0 && value <= max

/** Copies fields, removing one the source does not have: that is how a finish or a queue place is cleared. */
function take(book: JsonRecord, from: JsonRecord, fields: string[]): void {
  for (const field of fields) {
    if (from[field] === undefined || from[field] === null) delete book[field]
    else book[field] = from[field]
  }
}

/** When the book's position was last decided: by reading it, or by marking it as being read again. */
export const progressStamp = (book: JsonRecord): number =>
  Math.max(time(book.lastReadAt), book.readingDisposition === 'READING' ? time(book.dispositionUpdatedAt) : 0)

export const readNextStamp = (book: JsonRecord): number => time(book.readNextUpdatedAt) || time(book.readNextAddedAt)

export function overlayProgress(books: JsonRecord[], entries: JsonRecord[]): void {
  const byHash = new Map<unknown, JsonRecord[]>()
  for (const book of books) {
    if (typeof book.fileHash !== 'string' || !book.fileHash || book.isDeleted === true) continue
    const same = byHash.get(book.fileHash)
    if (same) same.push(book)
    else byHash.set(book.fileHash, [book])
  }
  for (const entry of entries) for (const book of byHash.get(entry.fileHash) ?? []) overlayBook(book, entry)
}

function overlayBook(book: JsonRecord, entry: JsonRecord): void {
  let updatedAt = time(book.updatedAt)

  const nextStamp = readNextStamp(entry)
  if (nextStamp > readNextStamp(book)) {
    take(book, entry, ['readNextAddedAt'])
    book.readNextUpdatedAt = nextStamp
    book.readNextPinned = entry.readNextPinned === true
    updatedAt = Math.max(updatedAt, nextStamp)
  }

  const validPercent = within(entry.readingPercent, 1)
  const dispositionStamp = time(entry.dispositionUpdatedAt)
  if (dispositionStamp > time(book.dispositionUpdatedAt) && Dispositions.has(entry.readingDisposition as string)) {
    take(book, entry, ['readingDisposition', 'dispositionReason'])
    book.dispositionUpdatedAt = dispositionStamp
    updatedAt = Math.max(updatedAt, dispositionStamp)
    if ((entry.readingDisposition === 'READING' || time(entry.finishedReadingAt)) && validPercent &&
      dispositionStamp >= time(book.lastReadAt)) {
      take(book, entry, ['startedReadingAt', 'finishedReadingAt', 'lastLocator', 'readingPercent'])
      book.lastReadAt = Math.max(time(entry.lastReadAt), dispositionStamp)
    }
  }

  // updatedAt stays: it also decides whose title and tags win, which a rating says nothing about.
  if (time(entry.ratingUpdatedAt) > time(book.ratingUpdatedAt) && within(entry.rating, 5)) {
    take(book, entry, ['rating', 'ratingUpdatedAt'])
  }

  const { lastLocator } = entry
  if (time(entry.lastReadAt) > progressStamp(book) && validPercent &&
    typeof lastLocator === 'string' && lastLocator && lastLocator.length <= 16_384) {
    take(book, entry, ProgressFields)
    updatedAt = Math.max(updatedAt, time(entry.lastReadAt), time(entry.updatedAt))
  }
  book.updatedAt = updatedAt
}
