/** Reading time entered by hand for books read outside the app, with the rules of ManualPhysicalReadingSession.kt. */
import type { Change } from '../sync/draft.ts'
import type { JsonRecord } from '../sync/snapshot.ts'
import type { Book } from './books.ts'

/** As it was typed. [date] and [time] are the values of such fields, in this time zone. */
export interface TypedLog {
  date: string; time: string; hours: string; minutes: string
  startPage: string; endPage: string; pages: string
  /** Of an audiobook or an ebook elsewhere, if the user knows. */
  percent: string
}
export interface Log {
  startedAt: number; endedAt: number; seconds: number
  /** Null for a book without pages here. */
  startPage: number | null; endPage: number | null; pages: number | null
  /** 0 to 1. */
  percent: number | null
}

/** Null for anything that cannot have happened. */
export function readLog(typed: TypedLog, format: string, now: number): Log | null {
  const whole = (value: string, most: number) => /^\d{1,7}$/.test(value.trim()) && Number(value) <= most ? Number(value) : null
  const hours = whole(typed.hours || '0', 23)
  const minutes = whole(typed.minutes || '0', 59)
  const startedAt = /^\d{4}-\d\d-\d\d$/.test(typed.date) && /^\d\d:\d\d/.test(typed.time) ? new Date(`${typed.date}T${typed.time}`).getTime() : NaN
  if (hours === null || minutes === null || hours + minutes === 0 || !(startedAt > 0)) return null
  const seconds = hours * 3600 + minutes * 60
  const endedAt = startedAt + seconds * 1000
  if (endedAt > now) return null
  const time = { startedAt, endedAt, seconds }
  if (format !== 'PHYSICAL') {
    const percent = typed.percent.trim() ? whole(typed.percent, 100) : null
    return typed.percent.trim() && percent === null ? null : { ...time, startPage: null, endPage: null, pages: null, percent: percent === null ? null : percent / 100 }
  }
  const pages = typed.pages.trim() ? whole(typed.pages, 100_000) : null
  const most = pages ?? 100_000
  const [startPage, endPage] = [whole(typed.startPage, most), whole(typed.endPage, most)]
  if (startPage === null || endPage === null || typed.pages.trim() && !pages) return null
  return { ...time, startPage, endPage, pages, percent: null }
}

/** Reading that goes past the current page, or is the latest, moves the book. An older session never moves it back. */
export const movesBook = (log: Log, lastReadAt: number, page: number) => (log.endPage ?? 0) > page || !lastReadAt || log.endedAt >= lastReadAt

type LogChange = Extract<Change, { kind: 'log' }>
export function logChange(book: Book, log: Log, moves: boolean, device: string, at: number): LogChange {
  const session: JsonRecord = {
    syncId: `session-${crypto.randomUUID()}`, bookSyncId: book.id, bookFileHash: book.fileHash, startedAt: log.startedAt, endedAt: log.endedAt,
    durationSeconds: log.seconds, deviceName: device,
  }
  if (log.startPage !== null) Object.assign(session, { startPage: log.startPage, endPage: log.endPage })
  if (book.format === 'AUDIOBOOK') session.listenedSeconds = log.seconds
  return { kind: 'log', at, book: book.id, session, pages: log.pages, percent: log.percent, moves }
}
export const unlogChange = (book: Book, sessionId: string, at: number): LogChange =>
  ({ kind: 'log', at, book: book.id, session: { syncId: sessionId }, pages: null, percent: null, moves: false, removed: true })
