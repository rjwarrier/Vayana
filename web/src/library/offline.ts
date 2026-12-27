/** Books read outside the app: printed ones, audiobooks and ebooks on other devices (OfflinePages and updateOfflinePages in Kotlin). */
import type { JsonRecord } from '../sync/snapshot.ts'

export const OfflineFormats = ['PHYSICAL', 'AUDIOBOOK', 'OTHER_EBOOK'] as const
export const tracksPages = (format: unknown) => format === 'PHYSICAL' || format === 'OTHER_EBOOK'

/** Where the user is in such a book. Zero stands for nothing given; [page] is null for that, as 0 is the start. */
export interface OfflineState { pages: number; page: number | null; startedAt: number; finishedAt: number; borrowed: boolean; returnAt: number }

const time = (value: unknown) => typeof value === 'number' && value > 0 ? value : 0
/** The page a book is on, which is only kept as a part of the whole. */
export const pageOf = (record: JsonRecord) => Math.round(Number(record.readingPercent ?? 0) * time(record.pageEstimate))

/** Libraries are closed on a Sunday: Android moves a loan's return to the day before. */
export function normalReturn(at: number): number {
  const day = new Date(at)
  if (day.getDay() === 0) day.setDate(day.getDate() - 1)
  return day.getTime()
}

/** The fields of [record] that change when the user sets it to [state]. Undefined clears a field. */
export function offlineFields(record: JsonRecord, { pages, page, startedAt, finishedAt, borrowed, returnAt }: OfflineState, at: number): JsonRecord {
  const paged = tracksPages(record.format)
  const total = paged ? Math.floor(pages) : 0
  const old = Number(record.readingPercent ?? 0)
  const wasFinished = time(record.finishedReadingAt) > 0
  let percent = old
  const samePage = page === pageOf(record)
  // Rounding must not move a book whose page the user left alone, and more pages do not make a finished one unfinished.
  if (total > 0 && page !== null && !(samePage && (total === time(record.pageEstimate) || (wasFinished && finishedAt)))) {
    percent = Math.min(Math.max(Math.floor(page), 0), total) / total
  }
  // A finish that was just given puts the book at its end, one that was taken away puts it back, and so does another page.
  if (finishedAt && !(wasFinished && percent < 1)) percent = 1
  else if (!finishedAt && wasFinished && percent >= 1) percent = 0
  const finished = percent >= 1 ? finishedAt || at : 0
  const loan = record.format === 'PHYSICAL' && borrowed
  const moved = record.format === 'PHYSICAL' && total > 0 && percent !== old && Math.round(percent * total) !== pageOf(record)
  return {
    readingPercent: percent,
    ...paged && { pageEstimate: total || undefined },
    startedReadingAt: startedAt || (percent > 0 && percent < 1 ? at : undefined),
    finishedReadingAt: finished || undefined,
    ...moved && { lastReadAt: Math.max(at, time(record.lastReadAt)) },
    ...record.format === 'PHYSICAL' && {
      physicalOwnership: borrowed ? 'BORROWED' : 'OWNED', borrowReturnAt: loan && returnAt ? normalReturn(returnAt) : undefined,
    },
  }
}

/** The same book as another kind (updateOfflineFormat in Kotlin). Only a printed one can be borrowed. */
export function withFormat(record: JsonRecord, format: string): JsonRecord {
  if (format === record.format || !OfflineFormats.some(one => one === format)) return record
  const printed = format === 'PHYSICAL'
  const { physicalOwnership, borrowReturnAt } = record
  return {
    ...record, format, physicalOwnership: printed ? physicalOwnership ?? 'OWNED' : undefined,
    borrowReturnAt: printed && physicalOwnership === 'BORROWED' ? borrowReturnAt : undefined,
  }
}

const pad = (value: number, length = 2) => String(value).padStart(length, '0')
/** A time as the value of a date field, here in this time zone. */
export function toDay(at: number): string {
  if (!at) return ''
  const day = new Date(at)
  return `${pad(day.getFullYear(), 4)}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`
}
/** The day of a date field at the time of day of [previous], or at noon. The same day gives the same time back. */
export function fromDay(value: string, previous = 0): number {
  const [year, month, date] = value.split('-').map(Number)
  if (!year || !month || !date) return 0
  if (previous && toDay(previous) === value) return previous
  const day = previous ? new Date(previous) : new Date(2000, 0, 1, 12)
  day.setFullYear(year, month - 1, date)
  return Math.max(day.getTime(), 0)
}
