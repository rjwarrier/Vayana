/** Timing reading in a printed book, as PhysicalReadingTimer.kt does it. It runs on while the app is closed. */
import type { Book, ReadingSession } from './books.ts'

export interface Timer {
  book: string
  startPage: number
  startedAt: number
  /** Since when it runs. Null while it is paused. */
  since: number | null
  /** What was read before that, in milliseconds. */
  before: number
  /** Set once it is stopped, and only waits to be logged. */
  stoppedAt?: number
}
const Key = 'vayana.timer'

export function savedTimer(): Timer | null {
  try {
    const timer = JSON.parse(localStorage.getItem(Key)!)
    return typeof timer?.book === 'string' && timer.startedAt > 0 && timer.before >= 0 ? timer : null
  } catch {
    return null
  }
}
export function saveTimer(timer: Timer | null): void {
  if (timer) localStorage.setItem(Key, JSON.stringify(timer))
  else localStorage.removeItem(Key)
}

export const startTimer = (book: string, startPage: number, now: number): Timer => ({ book, startPage, startedAt: now, since: now, before: 0 })
export const elapsed = ({ since, before }: Timer, now: number) => before + (since === null ? 0 : Math.max(now - since, 0))
export const pauseTimer = (timer: Timer, now: number): Timer => ({ ...timer, since: null, before: elapsed(timer, now) })
export const resumeTimer = (timer: Timer, now: number): Timer => ({ ...timer, since: now })
export const stopTimer = (timer: Timer, now: number): Timer => ({ ...pauseTimer(timer, now), stoppedAt: now })

/** Pages per hour in the last five timed sessions that went forward, and how long the rest will take. */
export function printedPace(sessions: readonly ReadingSession[], { id, pages, percent }: Book): { perHour: number; left: number | null; pages: number; sessions: number } | null {
  const recent = sessions.filter(({ bookId, seconds, startPage, endPage }) => bookId === id && seconds > 0 && startPage !== undefined && endPage !== undefined && endPage > startPage)
    .sort((a, b) => b.startedAt - a.startedAt).slice(0, 5)
  if (!recent.length) return null
  const seconds = recent.reduce((sum, session) => sum + session.seconds, 0)
  const read = recent.reduce((sum, { startPage, endPage }) => sum + endPage! - startPage!, 0)
  return { perHour: read * 3600 / seconds, left: pages > 0 ? Math.ceil(Math.max(pages - Math.round(percent * pages), 0) * seconds / read) : null, pages: read, sessions: recent.length }
}
