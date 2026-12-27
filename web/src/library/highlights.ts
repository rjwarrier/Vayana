/** Bringing highlights back to be read again, with the rules of HighlightReview.kt and the waiting times of saved words. */
import type { Note } from './books.ts'
import { schedule, type Grade, type Schedule } from './words.ts'

/** When each highlight comes back, by its id. Android does not sync this either: every device has its own. */
export type Reviews = Record<string, Schedule>
const Key = 'vayana.highlights'
const Session = 10
const Practice = 5
const Day = 24 * 60 * 60_000

export function savedReviews(): Reviews {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(Key)!)
    if (typeof saved === 'object' && saved && !Array.isArray(saved)) return saved as Reviews
  } catch {
    // Damaged. Every highlight is then a new one again.
  }
  return {}
}
/** Forgets highlights that are gone. */
export function saveReview(note: Note, grade: Grade, notes: readonly Note[], now = Date.now()): void {
  const reviews = savedReviews()
  const next = schedule(reviews[note.id] ?? { repetitions: 0, intervalDays: 0, ease: 2.5 }, grade, now)
  const kept = Object.fromEntries(notes.flatMap(({ id }) => reviews[id] ? [[id, reviews[id]]] : []))
  localStorage.setItem(Key, JSON.stringify({ ...kept, [note.id]: next }))
}

/** The user's own, with text. */
export const reviewable = (notes: readonly Note[]) => notes.filter(({ text, locator }) => text && !/^(goodreads-)?quote:/.test(locator))
const byAge = (a: Note, b: Note) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1)

/** The longest overdue first, then those that were never reviewed. */
export function dueHighlights(notes: readonly Note[], reviews: Reviews, now: number, most = Session): Note[] {
  const all = reviewable(notes).sort(byAge)
  const due = (note: Note) => reviews[note.id]?.dueAt ?? Infinity
  return [...all.filter(note => due(note) <= now).sort((a, b) => due(a) - due(b)), ...all.filter(({ id }) => !reviews[id])].slice(0, most)
}

/** The same few all day, and further along the next day, until each has come round. */
export function dailyHighlights(notes: readonly Note[], today: Date, count = Practice): Note[] {
  const all = reviewable(notes).sort(byAge)
  if (all.length <= count) return all
  const start = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()) / Day * count % all.length
  return Array.from({ length: count }, (_, index) => all[(start + index) % all.length]!)
}
