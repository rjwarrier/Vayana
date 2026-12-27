import assert from 'node:assert/strict'
import test from 'node:test'
import { toBook, viewLibrary, type Book, type LibraryView, type ReadingSession } from '../../src/library/books.ts'
import { breakdown, longestStreak, periodStats, readerKind, summarize, yearInBooks, yearReview } from '../../src/library/statistics.ts'

// The cases of PeriodStatsTest.kt, StatisticsSummaryCalculatorTest.kt and YearInBooksTest.kt. Months count from 0 here.

const at = (year: number, month: number, day: number, hour = 0) => new Date(year, month, day, hour)
const session = (start: Date, minutes: number, changes: Partial<ReadingSession> = {}): ReadingSession => ({
  id: `s-${start.getTime()}`, bookId: '1', startedAt: start.getTime(), endedAt: start.getTime() + minutes * 60_000, seconds: minutes * 60,
  listened: 0, device: '', ...changes,
})
const book = (id: string, changes: Partial<Book> = {}): Book => ({ ...toBook({ syncId: id, title: `Book ${id}` }), ...changes })
const finished = (id: string, day: Date) => book(id, { finishedAt: day.getTime() })
const view = (changes: Partial<LibraryView>): LibraryView => {
  const empty = viewLibrary({ settings: { 'goals.week_start': 'MONDAY' }, snapshot: {
    books: [], annotations: [], shelves: [], shelfMemberships: [], readingSessions: [], vocabularyCards: [], wordLookupCounters: [], tombstones: [],
  } as never })
  return { ...empty, byId: new Map(changes.books?.map(one => [one.id, one])), ...changes }
}
const wednesday = at(2026, 9, 21, 23)

test('a week is compared with the same days of the last one', () => {
  const stats = periodStats(view({
    books: [finished('1', at(2026, 9, 21)), book('2')],
    sessions: [
      session(at(2026, 9, 21, 7), 30, { device: 'Pixel' }),
      session(at(2026, 9, 20, 22), 20, { bookId: '2', device: 'Reader', listened: 600 }),
      session(at(2026, 9, 14, 9), 15), // last Wednesday
      session(at(2026, 9, 16, 9), 40), // last Friday, which has not come yet this week
      session(at(2026, 9, 21, 10), 0.5), // too short to count
    ],
  }), 'week', wednesday)
  assert.deepEqual([stats.seconds, stats.listened, stats.before, stats.sessions, stats.activeDays, stats.finished], [3000, 600, 900, 2, 2, 1])
  assert.deepEqual(stats.buckets.map(({ future }) => future), [false, false, false, true, true, true, true])
  assert.deepEqual(stats.buckets[0]!.start, at(2026, 9, 19))
  assert.deepEqual(stats.dayParts, [1800, 0, 0, 1200])
  assert.deepEqual(stats.weekdays.map(({ day }) => day), [1, 2, 3, 4, 5, 6, 0])
  assert.deepEqual(stats.books.map(({ book }) => book.id), ['1', '2'])
  assert.deepEqual(stats.devices.map(({ name }) => name), ['Pixel', 'Reader'])
  assert.deepEqual([stats.average, stats.longest], [1500, 1800])
})

test('a year has twelve months, and all time shows at least the last twelve', () => {
  const library = view({ sessions: [session(at(2026, 8, 3, 18), 60), session(at(2026, 9, 21, 18), 30)] })
  const year = periodStats(library, 'year', wednesday)
  assert.equal(year.buckets.length, 12)
  assert.deepEqual(year.buckets.map(({ seconds }) => seconds).filter(Boolean), [3600, 1800])
  const all = periodStats(library, 'all', wednesday)
  assert.deepEqual(all.buckets.map(({ start }) => start), Array.from({ length: 12 }, (_, month) => at(2025, 10 + month, 1)))
  assert.deepEqual([all.before, all.seconds], [null, 5400])
  const older = periodStats(view({ sessions: [session(at(2024, 5, 9, 18), 60)] }), 'all', wednesday)
  assert.deepEqual([older.buckets.length, older.buckets[0]!.seconds], [29, 3600])
})

test('a month is compared with no more than the whole of a shorter one', () => {
  const stats = periodStats(view({ sessions: [session(at(2027, 1, 28, 12), 10), session(at(2027, 2, 1, 12), 5)] }), 'month', at(2027, 2, 31, 12))
  assert.deepEqual([stats.buckets.length, stats.before, stats.seconds], [31, 600, 300])
})

test('time on one device, or on none that is named, is not split', () => {
  const one = [session(at(2026, 9, 21, 7), 5, { device: 'Pixel' }), session(at(2026, 9, 21, 8), 7)]
  const stats = periodStats(view({ sessions: one }), 'week', wednesday)
  assert.deepEqual([stats.devices, stats.unnamed], [[], 0])
  assert.equal(periodStats(view({ sessions: [...one, session(at(2026, 9, 21, 9), 9, { device: 'Kindle' })] }), 'week', wednesday).unnamed, 420)
})

test('Kelvi counts towards the day only when that is chosen, and always towards the totals', () => {
  const sessions = [session(at(2026, 9, 21, 12), 10), session(at(2026, 9, 21, 13), 20, { id: 'kelvi-session-2', listened: 1200 })]
  const summary = (countKelvi: boolean) => {
    const { todayMinutes, todayListened, weekMinutes } = summarize(view({ sessions, countKelvi }), wednesday)
    return [todayMinutes, todayListened, weekMinutes]
  }
  assert.deepEqual(summary(true), [30, 20, 30])
  assert.deepEqual(summary(false), [10, 0, 10])
  assert.equal(periodStats(view({ sessions }), 'week', wednesday).seconds, 1800)
})

test('a streak lasts until a whole day is missed', () => {
  const streak = (...days: number[]) => summarize(view({ sessions: days.map(day => session(at(2026, 9, day, 20), 5)) }), wednesday).streak
  assert.equal(streak(21, 20, 19), 3)
  assert.equal(streak(20, 19), 2) // not read yet today
  assert.equal(streak(19, 18), 0)
  assert.equal(streak(21, 19), 1)
  assert.equal(summarize(view({ sessions: [session(at(2026, 9, 21, 20), 0.5)] }), wednesday).streak, 0)
})

test('the days are whole weeks, from 4 to 53 of them', () => {
  const days = (...sessions: ReadingSession[]) => summarize(view({ sessions }), wednesday).days
  assert.equal(days().length, 28)
  assert.deepEqual(days().at(-1), { date: at(2026, 9, 25), minutes: -1 })
  assert.equal(days(session(at(2026, 8, 1, 9), 5)).length, 8 * 7)
  const long = days(session(at(2020, 0, 1, 9), 5), session(at(2026, 9, 21, 9), 45))
  assert.equal(long.length, 53 * 7)
  assert.equal(long.find(({ date }) => date.getTime() === at(2026, 9, 21).getTime())!.minutes, 45)
  assert.equal(days(session(at(2027, 0, 1, 9), 5)).length, 28) // a device whose clock is ahead
})

test('average progress is that of the books being read', () => {
  const books = [0, 0.25, 0.75, 1].map((percent, index) => book(`${index}`, { percent, readSeconds: percent && 600 }))
  const { averagePercent, reading, finished } = summarize(view({ books }), wednesday)
  assert.deepEqual([averagePercent, reading, finished], [50, 2, 1])
})

test('the pace is that of the last week and of the book itself', () => {
  const reading = book('1', { percent: 0.5, readSeconds: 7000, lastReadAt: 5 })
  const pace = (...sessions: ReadingSession[]) => summarize(view({ books: [book('old', { percent: 0.9, readSeconds: 900, lastReadAt: 1 }), reading], sessions }), wednesday).pace
  assert.deepEqual(pace(session(at(2026, 9, 20, 9), 7000 / 60)), { book: reading, days: 7 })
  assert.equal(pace(session(at(2026, 9, 1, 9), 60)), null)
  assert.equal(pace(session(at(2026, 9, 20, 9), 1)), null) // more than a year
})

test('days from start to finish', () => {
  const day = 24 * 60 * 60_000
  const books = [book('1', { startedAt: day, finishedAt: 4 * day }), book('2', { startedAt: day, finishedAt: 7 * day }), finished('3', at(2026, 1, 1))]
  assert.equal(summarize(view({ books }), wednesday).daysToFinish, 5)
  assert.equal(summarize(view({}), wednesday).daysToFinish, null)
})

test('the books of a year, by month, and what the goal still asks for', () => {
  const today = at(2026, 8, 22, 12)
  const books = [finished('1', at(2026, 0, 1)), finished('2', at(2026, 8, 22)), finished('3', at(2025, 11, 31)), finished('4', at(2026, 9, 1)), book('5', { percent: 1 })]
  const year = yearInBooks(view({ books }), today)
  assert.deepEqual(year.books.map(({ id }) => id), ['2', '1'])
  assert.deepEqual(year.months, [1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0])
  assert.deepEqual(year.goal, { left: 10, daysLeft: 101, daysEach: 10 })
  assert.equal(yearInBooks(view({ books, yearGoal: 0 }), today).goal, null)
  assert.deepEqual(yearInBooks(view({ books, yearGoal: 2 }), today).goal, { left: 0, daysLeft: 101, daysEach: null })
  assert.equal(yearInBooks(view({ yearGoal: 100 }), at(2026, 11, 30)).goal!.daysEach, null)
})

test('goals as Android stores them', () => {
  const goals = (settings: object) => {
    const { goalMinutes, yearGoal, weekStart, countKelvi } = viewLibrary({ settings: settings as never, snapshot: {
      books: [], annotations: [], shelves: [], shelfMemberships: [], readingSessions: [], vocabularyCards: [], wordLookupCounters: [], tombstones: [],
    } as never })
    return [goalMinutes, yearGoal, weekStart, countKelvi]
  }
  assert.deepEqual(goals({}), [20, 12, 0, false])
  assert.deepEqual(goals({ 'goals.daily_reading_minutes': '0', 'goals.yearly_books': '0' }), [0, 0, 0, false])
  assert.deepEqual(goals({ 'goals.daily_reading_minutes': '45', 'goals.yearly_books': '30', 'goals.week_start': 'MONDAY',
    'reading.include_kelvi_in_daily_time': 'true' }), [45, 30, 1, true])
  assert.deepEqual(goals({ 'goals.daily_reading_minutes': 'x', 'goals.yearly_books': '-3' }), [20, 12, 0, false])
})

// ---- What the library is made of ----

test('tags, authors and series by reading time, whatever their capitals', () => {
  const parts = breakdown(view({ books: [
    book('1', { tags: ['Fiction', 'long'], author: 'Frank Herbert', readSeconds: 100, series: 'Dune', percent: 1 }),
    book('2', { tags: ['fiction'], author: 'frank herbert', readSeconds: 50, series: 'Dune', percent: 0.2 }),
    book('3', { tags: ['Essays'], author: 'Jane Austen', readSeconds: 120, series: 'Alone', finishedAt: at(2025, 4, 1).getTime() }), book('4'),
  ] }), wednesday)
  assert.deepEqual(parts.tags, [{ name: 'Fiction', books: 2, seconds: 150 }, { name: 'Essays', books: 1, seconds: 120 }, { name: 'long', books: 1, seconds: 100 }])
  assert.deepEqual([parts.authors, parts.topAuthor?.name, parts.topAuthor?.books], [2, 'Frank Herbert', 2])
  assert.deepEqual(parts.series, { name: 'Dune', finished: 1, books: 2 })
  assert.deepEqual([parts.finishedLastYear, parts.busiestDay, parts.words], [1, null, null])
})

test('saved words of the last eight weeks', () => {
  const cards = [at(2026, 9, 19), at(2026, 9, 21), at(2026, 9, 18), at(2026, 0, 1)].map((day, index) => ({ createdAt: day.getTime(), known: index === 0 }))
  const { words } = breakdown(view({ cards: cards as never }), wednesday)
  assert.deepEqual([words!.known, words!.weeks.map(({ count }) => count)], [1, [0, 0, 0, 0, 0, 0, 1, 2]])
})

// ---- The cases of YearReviewTest.kt ----

const today = at(2026, 9, 2)

test('nothing this year means no review', () => {
  assert.equal(yearReview(view({ books: [book('1')], sessions: [session(at(2025, 11, 31, 20), 30)] }), today), null)
})

test('sums up the reading of a year', () => {
  const done = (id: string, title: string, author: string, day: Date, pages: number, readSeconds = 0) => book(id, { title, author, finishedAt: day.getTime(), pages, readSeconds })
  const mark = (type: string, day: Date, note = '') => ({ type, note, createdAt: day.getTime(), popular: false })
  const review = yearReview(view({
    books: [
      done('1', 'Dune', 'Frank Herbert', at(2026, 2, 10), 600, 40_000), done('2', 'Children of Dune', 'frank herbert', at(2026, 4, 2), 450, 30_000),
      done('3', 'Emma', 'Jane Austen', at(2026, 5, 1), 300, 10_000), done('4', 'Old', 'Someone', at(2025, 5, 1), 900),
    ],
    sessions: [
      session(at(2026, 2, 9, 21), 60), session(at(2026, 2, 10, 22), 45), session(at(2026, 2, 11, 21), 30, { bookId: '2' }), session(at(2026, 5, 1, 7), 20, { bookId: '3' }),
      session(at(2026, 5, 1, 7), 1 / 3, { bookId: '3' }), session(at(2025, 5, 1, 7), 500, { bookId: '4' }),
    ],
    notes: [
      mark('HIGHLIGHT', at(2026, 2, 9), 'fear is the mind-killer'), mark('HIGHLIGHT', at(2026, 2, 9)), mark('NOTE', at(2026, 3, 1), 'hm'), mark('HIGHLIGHT', at(2025, 3, 1)),
      { ...mark('HIGHLIGHT', at(2026, 2, 9)), popular: true },
    ] as never,
    cards: [{ createdAt: at(2026, 1, 1).getTime() }, { createdAt: at(2025, 1, 1).getTime() }] as never,
  }), today)!
  const { topBook, topAuthor, longest, ...rest } = review
  assert.deepEqual(rest, {
    year: 2026, finished: 3, seconds: 155 * 60, activeDays: 4, streak: 3, busiestMonth: 2, busiestDay: 1, kind: 'evening', highlights: 2, notes: 2, words: 1,
  })
  assert.deepEqual([topBook!.book.title, topBook!.seconds, topAuthor, longest!.title, longest!.pages], ['Dune', 105 * 60, { name: 'Frank Herbert', books: 2 }, 'Dune', 600])
})

test('streaks follow the calendar, and the kind of reader the clock', () => {
  assert.equal(longestStreak(new Set([1, 2, 4, 5, 6].map(day => at(2026, 0, day).getTime()))), 3)
  assert.equal(longestStreak(new Set()), 0)
  assert.equal(readerKind([session(at(2026, 9, 2, 1), 40), session(at(2026, 9, 2, 9), 10)]), 'nightOwl')
  assert.equal(readerKind([]), null)
})
