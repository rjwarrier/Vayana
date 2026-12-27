/**
 * Reading statistics, with the rules of StatisticsViewModel.kt, PeriodStats.kt and YearInBooks.kt: the same library must
 * give the same totals on every device. Days are those of this device's time zone, by when a session started.
 */
import { countsToday, shownPercent, type Book, type LibraryView, type ReadingSession } from './books.ts'

/** A shorter session is a book opened by accident. */
const CountedSeconds = 60
const PaceDays = 7
const MostDaysLeft = 365
const [FewestWeeks, MostWeeks] = [4, 53]
const TopBooks = 3
const DayMillis = 24 * 60 * 60_000

export const Periods = ['week', 'month', 'year', 'all'] as const
export type Period = typeof Periods[number]
/** Morning from 5, afternoon from 12, evening from 17, night from 21. */
export const DayParts = ['morning', 'afternoon', 'evening', 'night'] as const

const midnight = (at: number | Date) => new Date(new Date(at).setHours(0, 0, 0, 0))
const plusDays = (day: Date, days: number) => new Date(day.getFullYear(), day.getMonth(), day.getDate() + days)
const firstOfMonth = (day: Date, months = 0) => new Date(day.getFullYear(), day.getMonth() + months, 1)
/** Rounded, as a day on which the clock changes has 23 or 25 hours. */
const daysBetween = (from: Date, to: Date) => Math.round((to.getTime() - from.getTime()) / DayMillis)
const startOfWeek = (day: Date, weekStart: number) => plusDays(day, -((day.getDay() - weekStart + 7) % 7))
const sum = (values: Iterable<number>) => [...values].reduce((total, value) => total + value, 0)
const secondsOf = (sessions: ReadingSession[]) => sum(sessions.map(({ seconds }) => seconds))
const listened = (sessions: ReadingSession[]) => sum(sessions.map(session => Math.min(session.listened, session.seconds)))

/** Seconds per group. */
function tally<K>(sessions: ReadingSession[], key: (session: ReadingSession) => K): Map<K, number> {
  const totals = new Map<K, number>()
  for (const session of sessions) totals.set(key(session), (totals.get(key(session)) ?? 0) + session.seconds)
  return totals
}
const dayOf = (session: ReadingSession) => midnight(session.startedAt).getTime()

export interface Bucket { start: Date; seconds: number; future: boolean }
export interface PeriodStats {
  period: Period
  seconds: number
  listened: number
  /** In the period before, up to the same day of it. Null for all time. */
  before: number | null
  sessions: number
  activeDays: number
  finished: number
  /** Days for a week or month, otherwise months. */
  buckets: Bucket[]
  dayParts: number[]
  /** From the first day of the week. [day] counts from Sunday. */
  weekdays: { day: number; seconds: number }[]
  average: number
  longest: number
  books: { book: Book; seconds: number }[]
  /** Empty unless at least two devices are named. */
  devices: { name: string; seconds: number }[]
  /** Read on a device that is not named. Only told along with [devices]. */
  unnamed: number
}

export function periodStats({ sessions, books, byId, weekStart }: LibraryView, period: Period, now: Date): PeriodStats {
  const today = midnight(now)
  const counted = sessions.filter(({ seconds }) => seconds >= CountedSeconds)
  const within = (from: Date, to: Date) => counted.filter(({ startedAt }) => startedAt >= from.getTime() && startedAt < plusDays(to, 1).getTime())
  const yearAgo = firstOfMonth(today, -11)
  const starts: Record<Period, () => Date> = {
    week: () => startOfWeek(today, weekStart),
    month: () => firstOfMonth(today),
    year: () => new Date(today.getFullYear(), 0, 1),
    // At least twelve months, so that a young library has a chart as well.
    all: () => firstOfMonth(new Date(counted.reduce((first, { startedAt }) => Math.min(first, startedAt), yearAgo.getTime()))),
  }
  const start = starts[period]()
  const before: Date | null = period === 'all' ? null : period === 'week' ? plusDays(start, -7)
    : period === 'month' ? firstOfMonth(start, -1) : new Date(start.getFullYear() - 1, 0, 1)
  // 31 March has no 31 February to compare with.
  const beforeEnd = before && new Date(Math.min(plusDays(before, daysBetween(start, today)).getTime(), plusDays(start, -1).getTime()))

  const read = within(start, today)
  const byDay = tally(read, dayOf)
  const months = period === 'year' || period === 'all'
  const byMonth = tally(read, session => firstOfMonth(new Date(session.startedAt)).getTime())
  const length = period === 'week' ? 7 : period === 'month' ? new Date(start.getFullYear(), start.getMonth() + 1, 0).getDate()
    : period === 'year' ? 12 : (today.getFullYear() - start.getFullYear()) * 12 + today.getMonth() - start.getMonth() + 1
  const parts = tally<number>(read, ({ startedAt }) => {
    const hour = new Date(startedAt).getHours()
    return hour >= 5 && hour < 12 ? 0 : hour >= 12 && hour < 17 ? 1 : hour >= 17 && hour < 21 ? 2 : 3
  })
  const byWeekday = tally(read, ({ startedAt }) => new Date(startedAt).getDay())
  const devices = [...tally(read.filter(({ device }) => device), ({ device }) => device)]
    .map(([name, seconds]) => ({ name, seconds })).sort((a, b) => b.seconds - a.seconds)
  const named = devices.length >= 2
  const seconds = secondsOf(read)
  return {
    period, seconds, listened: listened(read),
    before: before && secondsOf(within(before, beforeEnd!)),
    sessions: read.length,
    activeDays: byDay.size,
    finished: books.filter(({ finishedAt }) => finishedAt >= start.getTime() && finishedAt > 0 && finishedAt < plusDays(today, 1).getTime()).length,
    buckets: Array.from({ length }, (_, index) => {
      const at = months ? firstOfMonth(start, index) : plusDays(start, index)
      return { start: at, seconds: (months ? byMonth : byDay).get(at.getTime()) ?? 0, future: at > today }
    }),
    dayParts: DayParts.map((_, part) => parts.get(part) ?? 0),
    weekdays: Array.from({ length: 7 }, (_, index) => (weekStart + index) % 7).map(day => ({ day, seconds: byWeekday.get(day) ?? 0 })),
    average: read.length ? Math.floor(seconds / read.length) : 0,
    longest: read.reduce((most, session) => Math.max(most, session.seconds), 0),
    books: [...tally(read, ({ bookId }) => bookId)].sort(([, a], [, b]) => b - a)
      .flatMap(([id, seconds]) => byId.has(id) ? [{ book: byId.get(id)!, seconds }] : []).slice(0, TopBooks),
    devices: named ? devices : [],
    unnamed: named ? secondsOf(read.filter(({ device }) => !device)) : 0,
  }
}

export interface YearInBooks {
  year: number
  /** Finished in each month. */
  months: number[]
  /** The last one first. */
  books: Book[]
  /** Null without a goal. [daysEach] is null when the goal is reached, or needs more than a book a day. */
  goal: { left: number; daysLeft: number; daysEach: number | null } | null
}

export function yearInBooks({ books, yearGoal }: LibraryView, now: Date): YearInBooks {
  const today = midnight(now)
  const year = today.getFullYear()
  const finished = books.filter(({ finishedAt }) => finishedAt > 0 && new Date(finishedAt).getFullYear() === year && midnight(finishedAt) <= today)
    .sort((a, b) => b.finishedAt - a.finishedAt || (a.id < b.id ? -1 : 1))
  const left = Math.max(yearGoal - finished.length, 0)
  const daysLeft = daysBetween(today, new Date(year, 11, 31)) + 1
  return {
    year, books: finished,
    months: Array.from({ length: 12 }, (_, month) => finished.filter(({ finishedAt }) => new Date(finishedAt).getMonth() === month).length),
    goal: yearGoal > 0 ? { left, daysLeft, daysEach: left > 0 && left <= daysLeft ? Math.floor(daysLeft / left) : null } : null,
  }
}

export interface Summary {
  todayMinutes: number
  todayListened: number
  weekMinutes: number
  streak: number
  /** Whole weeks up to the end of this one. A day that is still to come has -1 minutes. */
  days: { date: Date; minutes: number }[]
  reading: number
  finished: number
  /** Of the books being read. */
  averagePercent: number
  daysToFinish: number | null
  /** When the book read last will be finished, if the last week goes on like this. */
  pace: { book: Book; days: number } | null
}

export function summarize(view: LibraryView, now: Date): Summary {
  const { books, sessions, finishedFrom, weekStart } = view
  const today = midnight(now)
  const daily = sessions.filter(session => session.seconds >= CountedSeconds && countsToday(session, view))
  const byDay = tally(daily, dayOf)
  const secondsOn = (day: Date) => byDay.get(day.getTime()) ?? 0
  const lastDays = Array.from({ length: PaceDays }, (_, ago) => secondsOn(plusDays(today, -ago)))

  // Not having read yet today does not end a streak.
  let streak = 0
  for (let day = byDay.has(today.getTime()) ? today : plusDays(today, -1); byDay.has(day.getTime()); day = plusDays(day, -1)) streak++

  const thisWeek = startOfWeek(today, weekStart)
  const times = sessions.length ? sessions.map(({ startedAt }) => startedAt) : books.map(({ createdAt }) => createdAt)
  const first = times.reduce((earliest, at) => Math.min(earliest, at), Infinity)
  const weeksBack = Number.isFinite(first) ? daysBetween(startOfWeek(midnight(first), weekStart), thisWeek) / 7 + 1 : FewestWeeks
  const weeks = Math.min(Math.max(weeksBack, FewestWeeks), MostWeeks)
  const gridStart = plusDays(thisWeek, -7 * (weeks - 1))

  const active = books.filter(book => shownPercent(book) > 0 && book.percent < finishedFrom)
  const finishing = books.filter(({ startedAt, finishedAt }) => startedAt > 0 && finishedAt > startedAt)
    .map(({ startedAt, finishedAt }) => Math.floor((finishedAt - startedAt) / DayMillis))

  const current = active.filter(book => shownPercent(book) > 0.01 && book.readSeconds > 0)
    .reduce<Book | null>((latest, book) => latest && latest.lastReadAt >= book.lastReadAt ? latest : book, null)
  const perDay = sum(lastDays) / PaceDays
  const daysLeft = current && perDay > 0
    ? Math.max(Math.ceil(current.readSeconds / current.percent * (1 - current.percent) / perDay), 1) : Infinity
  return {
    todayMinutes: Math.floor(secondsOn(today) / 60),
    todayListened: Math.floor(listened(daily.filter(session => dayOf(session) === today.getTime())) / 60),
    weekMinutes: sum(lastDays.map(seconds => Math.floor(seconds / 60))),
    streak,
    days: Array.from({ length: weeks * 7 }, (_, index) => plusDays(gridStart, index))
      .map(date => ({ date, minutes: date > today ? -1 : Math.floor(secondsOn(date) / 60) })),
    reading: active.length,
    finished: books.filter(book => shownPercent(book) >= finishedFrom).length,
    averagePercent: active.length ? Math.floor(sum(active.map(({ percent }) => percent)) / active.length * 100) : 0,
    daysToFinish: finishing.length ? Math.max(Math.round(sum(finishing) / finishing.length), 1) : null,
    pace: current && daysLeft <= MostDaysLeft ? { book: current, days: daysLeft } : null,
  }
}

// ---- What the library is made of (genreStats, topAuthor, topSeries, readingHabits and vocabularyGrowth in Kotlin) ----

const MostTags = 6
const GrowthWeeks = 8
/** The entry with the most, the first of several. */
const most = <K>(totals: Map<K, number>) => [...totals].reduce<[K, number] | null>((top, one) => top && top[1] >= one[1] ? top : one, null)

export interface Named { name: string; books: number; seconds: number }
/** Books by a name, whatever its capitals, with the time spent on them. The first spelling is shown. */
function named(books: readonly Book[], names: (book: Book) => string[]): Named[] {
  const found = new Map<string, Named>()
  for (const book of books) for (const name of names(book)) {
    const entry = found.get(name.toLowerCase()) ?? { name, books: 0, seconds: 0 }
    found.set(name.toLowerCase(), { ...entry, books: entry.books + 1, seconds: entry.seconds + book.readSeconds })
  }
  return [...found.values()].sort((a, b) => b.seconds - a.seconds)
}

export interface Breakdown {
  tags: Named[]
  authors: number
  topAuthor: Named | null
  /** Of the books here: how many a series really has is not known. */
  series: { name: string; finished: number; books: number } | null
  /** Counts from Sunday. */
  busiestDay: number | null
  finishedLastYear: number
  /** Null without saved words. [weeks]: words saved in each of the last weeks, this one last. */
  words: { known: number; weeks: { start: Date; count: number }[] } | null
}

export function breakdown({ books, sessions, cards, finishedFrom, weekStart }: LibraryView, now: Date): Breakdown {
  const authors = named(books, ({ author }) => author ? [author] : [])
  const series = [...Map.groupBy(books.filter(book => book.series), book => book.series)]
    .map(([name, all]) => ({ name, finished: all.filter(({ percent }) => percent >= finishedFrom).length, books: all.length })).filter(one => one.books > 1)
  const thisWeek = startOfWeek(midnight(now), weekStart)
  return {
    tags: named(books, ({ tags }) => tags).slice(0, MostTags),
    authors: authors.length,
    topAuthor: authors[0]?.seconds ? authors[0] : null,
    series: series.reduce<typeof series[number] | null>((top, one) => top && top.books >= one.books ? top : one, null),
    busiestDay: most(tally(sessions.filter(({ seconds }) => seconds >= CountedSeconds), ({ startedAt }) => new Date(startedAt).getDay()))?.[0] ?? null,
    finishedLastYear: books.filter(({ finishedAt }) => finishedAt > 0 && new Date(finishedAt).getFullYear() === now.getFullYear() - 1).length,
    words: cards.length === 0 ? null : {
      known: cards.filter(({ known }) => known).length,
      weeks: Array.from({ length: GrowthWeeks }, (_, index) => plusDays(thisWeek, 7 * (index - GrowthWeeks + 1)))
        .map(start => ({ start, count: cards.filter(({ createdAt }) => createdAt >= start.getTime() && createdAt < plusDays(start, 7).getTime()).length })),
    },
  }
}

// ---- The year, as in YearReview.kt ----

export const ReaderKinds = ['earlyBird', 'afternoon', 'evening', 'nightOwl'] as const
export type ReaderKind = typeof ReaderKinds[number]
export interface YearReview {
  year: number
  finished: number
  seconds: number
  activeDays: number
  streak: number
  /** Counts from 0 for January. */
  busiestMonth: number | null
  busiestDay: number | null
  kind: ReaderKind | null
  topBook: { book: Book; seconds: number } | null
  topAuthor: { name: string; books: number } | null
  longest: Book | null
  highlights: number
  notes: number
  words: number
}

/** The longest run of days, each given by its midnight. */
export function longestStreak(days: ReadonlySet<number>): number {
  let best = 0
  for (const day of days) {
    if (days.has(plusDays(new Date(day), -1).getTime())) continue
    let length = 1
    while (days.has(plusDays(new Date(day), length).getTime())) length++
    best = Math.max(best, length)
  }
  return best
}

/** By where most of the time falls. Not the parts of the day that the charts have. */
export const readerKind = (sessions: ReadingSession[]): ReaderKind | null => most(tally(sessions, ({ startedAt }): ReaderKind => {
  const hour = new Date(startedAt).getHours()
  return hour >= 5 && hour < 12 ? 'earlyBird' : hour >= 12 && hour < 18 ? 'afternoon' : hour >= 18 && hour < 23 ? 'evening' : 'nightOwl'
}))?.[0] ?? null

/** Null before anything was read this year. */
export function yearReview(view: LibraryView, now: Date): YearReview | null {
  const { year, books: finished } = yearInBooks(view, now)
  const inYear = (at: number) => new Date(at).getFullYear() === year
  const sessions = view.sessions.filter(({ seconds, startedAt }) => seconds >= CountedSeconds && inYear(startedAt))
  if (!sessions.length && !finished.length) return null
  const topBook = most(tally(sessions, ({ bookId }) => bookId))
  // In the order of the library: the first spelling of a name is the one that is shown.
  const author = [...Map.groupBy(view.books.filter(book => book.author && finished.includes(book)), book => book.author.toLowerCase()).values()]
    .map(books => ({ name: books[0]!.author, books: books.length, seconds: sum(books.map(({ readSeconds }) => readSeconds)) }))
    .sort((a, b) => b.books - a.books || b.seconds - a.seconds)[0]
  const marks = view.notes.filter(({ popular, createdAt }) => !popular && inYear(createdAt))
  const days = tally(sessions, dayOf)
  return {
    year, finished: finished.length, seconds: secondsOf(sessions), activeDays: days.size, streak: longestStreak(new Set(days.keys())),
    busiestMonth: most(tally(sessions, ({ startedAt }) => new Date(startedAt).getMonth()))?.[0] ?? null,
    busiestDay: most(tally(sessions, ({ startedAt }) => new Date(startedAt).getDay()))?.[0] ?? null,
    kind: readerKind(sessions),
    topBook: topBook && view.byId.has(topBook[0]) ? { book: view.byId.get(topBook[0])!, seconds: topBook[1] } : null,
    topAuthor: author ? { name: author.name, books: author.books } : null,
    longest: finished.filter(({ pages }) => pages > 0).reduce<Book | null>((top, book) => top && top.pages >= book.pages ? top : book, null),
    highlights: marks.filter(({ type }) => type === 'HIGHLIGHT').length,
    notes: marks.filter(({ note }) => note).length,
    words: view.cards.filter(({ createdAt }) => inYear(createdAt)).length,
  }
}
