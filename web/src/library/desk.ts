/** The rules of the Desk, as in ReadingDesk.kt, DeskReadingWeek.kt and ReadNext.kt. */
import { compare, continueReading, countsToday, hasStarted, isOffline, readNext, type Book, type LibraryView, type ReadingSession } from './books.ts'

export interface DeskDay { date: Date; seconds: number }

/** The seconds of [session] between [start] and [end]. Pauses do not count where it is known when they were. */
function secondsWithin({ startedAt, endedAt, seconds, intervals }: ReadingSession, start: number, end: number): number {
  const overlap = (from: number, to: number) => Math.max(Math.min(to, end) - Math.max(from, start), 0)
  if (intervals !== undefined && /^(\d+:\d+(,\d+:\d+)*)?$/.test(intervals)) {
    const spans = intervals ? intervals.split(',').map(span => span.split(':').map(Number) as [number, number]) : []
    return Math.floor(spans.reduce((total, span) => total + overlap(...span), 0) / 1000)
  }
  return endedAt <= startedAt ? 0 : Math.floor(seconds * overlap(startedAt, endedAt) / (endedAt - startedAt))
}

/** The minutes at which a graph up to [most] minutes gets its lines: round ones, never more than five, and whole hours from two hours on. */
export function gridMinutes(most: number): number[] {
  const step = [5, 10, 15, 20, 30, 60, 120, 240, 480].find(step => most / step < 5 && (step >= 60 || most < 120))!
  return Array.from({ length: Math.floor(most / step) + 1 }, (_, index) => index * step)
}

/** The last seven days with today at the end. Reading past midnight is divided between the days. */
export function readingWeek(view: LibraryView, now: Date): DeskDay[] {
  const midnight = (offset: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset)
  const recent = view.sessions.filter(session => session.endedAt > midnight(-6).getTime() && countsToday(session, view))
  return [-6, -5, -4, -3, -2, -1, 0].map(offset => {
    const [start, end] = [midnight(offset), midnight(offset + 1)]
    return { date: start, seconds: recent.reduce((total, session) => total + secondsWithin(session, start.getTime(), end.getTime()), 0) }
  })
}

/** What was read today, on every device, the first one first. */
export function sessionsToday({ sessions }: LibraryView, now: Date): ReadingSession[] {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime()
  return sessions.filter(({ startedAt, seconds }) => startedAt >= start && startedAt < end && seconds > 0)
    .sort((a, b) => a.startedAt - b.startedAt || compare(a.id, b.id))
}

export const DeskFormats = ['ebooks', 'audio', 'printed'] as const
export type DeskFormat = typeof DeskFormats[number]
export const deskFormat = ({ format }: Book): DeskFormat => format === 'AUDIOBOOK' ? 'audio' : format === 'PHYSICAL' ? 'printed' : 'ebooks'

/** Keeps books where they are while the page is open, also when one of them is read on elsewhere. New ones come last. */
export function inOrder(books: Book[], order: readonly string[]): Book[] {
  const place = (book: Book) => order.includes(book.id) ? order.indexOf(book.id) : Infinity
  return [...books].sort((a, b) => place(a) === place(b) ? 0 : place(a) - place(b))
}

const isActive = ({ disposition }: Book) => disposition === 'ACTIVE' || disposition === 'READING'
const isFinished = (book: Book) => book.finishedAt > 0 || (book.percent >= 1 && hasStarted(book))
const key = (name: string) => name.trim().toLowerCase()
const numberOf = ({ seriesNumber }: Book) => seriesNumber.trim() && Number.isFinite(Number(seriesNumber)) ? Number(seriesNumber) : null

/** The next book of the series that is being read, else another one of its author. */
function following(books: Book[], current: Book): Book | undefined {
  const series = key(current.series)
  if (!series || !isActive(current) || !hasStarted(current) || current.finishedAt) return undefined
  const after = numberOf(current)
  const others = books.filter(book => book.id !== current.id && isActive(book) && !isOffline(book) && !isFinished(book))
  const later = (book: Book) => numberOf(book) !== null && (after === null || numberOf(book)! > after)
  const next = others.filter(book => key(book.series) === series && later(book))
    .sort((a, b) => numberOf(a)! - numberOf(b)! || compare(key(a.title), key(b.title)))[0]
  const author = key(current.author)
  return next ?? others.filter(book => author && key(book.author) === author && (key(book.series) !== series || (after !== null && later(book))))
    .sort((a, b) => compare(key(a.series), key(b.series)) || (numberOf(a) ?? Infinity) - (numberOf(b) ?? Infinity) || compare(key(a.title), key(b.title)))[0]
}

/** Books nobody has begun, for when Read next is empty. */
export function suggested(books: Book[], current: Book[], limit: number): Book[] {
  const unread = books.filter(book => !current.includes(book) && isActive(book) && !hasStarted(book) && !isFinished(book))
  const related = current.flatMap(book => following(books, book) ?? []).filter(book => unread.includes(book))
  const rest = [...unread].sort((a, b) => b.rating - a.rating || b.createdAt - a.createdAt || compare(a.id, b.id))
  return [...new Set([...related, ...rest])].slice(0, limit)
}

export interface Desk { current: Book[]; next: Book[]; suggestions: Book[] }
export function desk(view: LibraryView): Desk {
  const current = continueReading(view)
  const next = view.desk.next ? readNext(view).filter(book => !current.includes(book)) : []
  return { current, next, suggestions: view.desk.next && !next.length ? suggested(view.books, current, view.desk.nextCount) : [] }
}

/** Books that can be put on the Desk. */
export const canStart = (view: LibraryView, current: Book[]) => view.books.filter(book => book.fileHash && !isFinished(book) && !current.includes(book))
