/** Smart shelves, finish-by dates and reading presets. Android keeps them in its settings, which this app only reads. */
import type { ReaderSettings } from '../reader/style.ts'
import { isRecord, type JsonRecord } from '../sync/snapshot.ts'
import { hasStarted, hasStatus, matches, type Book, type LibraryView } from './books.ts'

const Day = 86_400_000
const Most = 50
const text = (value: unknown, most: number) => typeof value === 'string' ? value.trim().slice(0, most) : ''

function parsed(settings: JsonRecord, key: string): unknown {
  try {
    return JSON.parse(String(settings[key]))
  } catch {
    return null
  }
}
function listed(settings: JsonRecord, key: string): JsonRecord[] {
  const list = parsed(settings, key)
  return Array.isArray(list) ? list.filter(isRecord).slice(0, Most) : []
}

const Statuses = { UNREAD: 'notStarted', READING: 'reading', FINISHED: 'finished', PAUSED: 'paused', DNF: 'dnf' } as const

/** The books of each, by title, with the rules of LibraryReadingTools.kt. */
export function smartShelves({ books, notes, finishedFrom }: Pick<LibraryView, 'books' | 'notes' | 'finishedFrom'>, settings: JsonRecord, now: number): { id: string; name: string; books: Book[] }[] {
  const noted = new Set(notes.map(({ bookId }) => bookId))
  const byTitle = [...books].sort((a, b) => a.title.localeCompare(b.title))
  return listed(settings, 'library.smart_shelves').flatMap(rule => {
    const [id, name] = [text(rule.id, 160), text(rule.name, 80)]
    if (!id || !name) return []
    const [query, author, tag] = [text(rule.query, 500), text(rule.author, 160), text(rule.tag, 160).toLowerCase()]
    const status = Statuses[rule.status as keyof typeof Statuses]
    const days = Math.min(Math.max(Number(rule.dormantDays) || 0, 0), 3650)
    return [{ id, name, books: byTitle.filter(book =>
      (!status || hasStatus[status](book, finishedFrom)) && (rule.withNotes !== true || noted.has(book.id)) &&
      matches(author, book.author) && (!tag || book.tags.some(one => one.toLowerCase() === tag)) &&
      matches(query, book.title, book.author, book.description, book.series, book.tags.join(',')) &&
      // Books that were started and left, not those that were never opened.
      (!days || (hasStarted(book) && book.lastReadAt > 0 && now - book.lastReadAt >= days * Day))) }]
  })
}

/** The day each book should be finished by, as "2026-12-31", by the id of the book. */
export function finishDates(settings: JsonRecord): Map<string, string> {
  const plans = parsed(settings, 'goals.finish_by')
  return new Map(isRecord(plans) ? Object.entries(plans).filter((one): one is [string, string] =>
    /^\d{4}-\d\d-\d\d$/.test(String(one[1])) && Number.isFinite(Date.parse(String(one[1])))) : [])
}

export type Plan = { kind: 'finished' | 'overdue' } | { kind: 'pages' | 'minutes' | 'percent'; amount: number; days: number }
/** What has to be read each day, today included. */
export function finishPlan(book: Book, date: string, finishedFrom: number, now: Date): Plan {
  if (book.percent >= 1 || (book.finishedAt > 0 && hasStatus.finished(book, finishedFrom))) return { kind: 'finished' }
  // Whole days, whatever the clocks did in between.
  const days = Math.round((Date.parse(date) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / Day) + 1
  if (days < 1) return { kind: 'overdue' }
  const [kind, left] = book.pages > 0 ? ['pages', book.pages * (1 - book.percent)] as const
    : book.percent >= 0.01 && book.readSeconds >= 60 ? ['minutes', book.readSeconds / 60 * (1 - book.percent) / book.percent] as const
    : ['percent', 100 * (1 - book.percent)] as const
  return { kind, amount: Math.max(Math.ceil(left / days), 1), days }
}

export interface Preset { id: string; name: string; style: Partial<Record<keyof ReaderSettings, unknown>> }
/** Their values are checked when they are used, as those of any other setting. */
export const readingPresets = (settings: JsonRecord): Preset[] => listed(settings, 'reader.named_presets').flatMap(one => {
  const [id, name] = [text(one.id, 160), text(one.name, 80)]
  return id && name ? [{ id, name, style: {
    fontSize: one.fontSize, lineHeight: one.lineHeight, font: one.fontFamily, margin: one.margin, theme: one.theme, bold: one.bold === true,
    align: one.align, hyphens: one.hyphenation, bookFonts: one.publisher !== false,
  } }] : []
})
