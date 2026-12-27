import assert from 'node:assert/strict'
import test from 'node:test'
import { toBook, viewLibrary, type Book, type LibraryView, type ReadingSession } from '../../src/library/books.ts'
import { canStart, desk, gridMinutes, inOrder, readingWeek, sessionsToday, suggested } from '../../src/library/desk.ts'

// The cases of ReadingDeskTest.kt and DeskReadingWeekTest.kt.

const view = (changes: Partial<LibraryView> = {}, settings = {}): LibraryView => ({
  ...viewLibrary({ settings, snapshot: {
    books: [], annotations: [], shelves: [], shelfMemberships: [], readingSessions: [], vocabularyCards: [], wordLookupCounters: [], tombstones: [],
  } as never }), ...changes,
})
const book = (id: string, changes: Partial<Book> = {}): Book => ({ ...toBook({ syncId: id, title: `Book ${id}`, format: 'EPUB', fileHash: `hash-${id}` }), ...changes })
const ids = (books: Book[]) => books.map(({ id }) => id)
const today = new Date(2026, 10, 29, 12)
const midnight = new Date(2026, 10, 29).getTime()
const session = (startedAt: number, endedAt: number, seconds: number, changes: Partial<ReadingSession> = {}): ReadingSession =>
  ({ id: 's', bookId: '1', startedAt, endedAt, seconds, listened: 0, device: '', ...changes })
const seconds = (sessions: ReadingSession[], changes: Partial<LibraryView> = {}) => readingWeek(view({ sessions, ...changes }), today).map(day => day.seconds)

test('a week without reading has its seven days, also across a new year', () => {
  const week = readingWeek(view(), new Date(2027, 0, 2, 9))
  assert.deepEqual(week.map(({ date }) => date.getDate()), [27, 28, 29, 30, 31, 1, 2])
  assert(week.every(day => day.seconds === 0))
})

test('reading past midnight is divided, without the pauses where they are known', () => {
  assert.deepEqual(seconds([session(midnight - 300_000, midnight + 300_000, 600)]), [0, 0, 0, 0, 0, 300, 300])
  const intervals = `${midnight - 120_000}:${midnight + 60_000},${midnight + 180_000}:${midnight + 300_000}`
  assert.deepEqual(seconds([session(midnight - 300_000, midnight + 300_000, 300, { intervals })]), [0, 0, 0, 0, 0, 120, 180])
  assert.deepEqual(seconds([session(midnight, midnight + 60_000, 60, { intervals: '' })]).at(-1), 0, 'known to be nothing')
})

test('older and future reading is cut off', () => {
  const first = new Date(2026, 10, 23).getTime()
  const end = new Date(2026, 10, 30).getTime()
  assert.deepEqual(seconds([session(first - 120_000, first + 60_000, 180), session(end, end + 120_000, 120)]), [60, 0, 0, 0, 0, 0, 0])
})

test('Kelvi counts only if chosen', () => {
  const sessions = [session(midnight - 60_000, midnight + 120_000, 180, { id: 'kelvi-other-7' }), session(midnight + 180_000, midnight + 240_000, 60)]
  assert.deepEqual(seconds(sessions, { countKelvi: true }).slice(5), [60, 180])
  assert.deepEqual(seconds(sessions, { countKelvi: false }).slice(5), [0, 60])
  assert.equal(sessionsToday(view({ sessions }), today).length, 1, 'by when it began')
})

test('cards stay in place while the page is open, and new ones come last', () => {
  const books = [book('1'), book('2'), book('3')]
  assert.deepEqual(ids(inOrder(books, ['2', '1'])), ['2', '1', '3'])
  assert.deepEqual(ids(inOrder(books.filter(({ id }) => id !== '2'), ['2', '1'])), ['1', '3'])
  assert.deepEqual(ids(inOrder(books, [])), ['1', '2', '3'])
})

test('suggestions prefer the series, and leave out what was begun or put away', () => {
  const current = book('1', { disposition: 'READING', series: 'Series', seriesNumber: '1' })
  const all = [
    current, book('2', { series: 'series ', seriesNumber: '2' }), book('3', { rating: 5 }), book('4', { createdAt: 100 }),
    book('5', { disposition: 'PAUSED' }), book('6', { disposition: 'DNF' }), book('7', { disposition: 'NOT_READING' }),
    book('8', { readSeconds: 600 }), book('9', { finishedAt: 1 }),
  ]
  assert.deepEqual(ids(suggested(all, [current], 3)), ['2', '3', '4'])
  assert.deepEqual(suggested(all, [current], 0), [])
  const unread = ['1', '2', '3', '4', '5', '6', '7'].map(id => book(id))
  for (const count of [1, 2, 3, 4, 5]) assert.deepEqual(ids(suggested(unread, [], count)), ids(unread.slice(0, count)))
  assert.equal(suggested(unread.slice(0, 2), [], 5).length, 2)
})

test('without a next one in the series comes another book of the author', () => {
  const current = book('1', { disposition: 'READING', series: 'S', seriesNumber: '2', author: 'Ann' })
  const all = [current, book('2', { series: 'S', seriesNumber: '1', author: 'Ann' }), book('3', { rating: 5 }), book('4', { author: 'ann' })]
  assert.deepEqual(ids(suggested(all, [current], 2)), ['4', '3'])
})

test('Read next leaves out what is being read, and the settings of the phone count', () => {
  const books = [book('1', { disposition: 'READING', readNextAt: 1 }), book('2', { readNextAt: 2 }), book('3'), book('4', { fileHash: '' })]
  const found = desk(view({ books }))
  assert.deepEqual([ids(found.current), ids(found.next), found.suggestions], [['1'], ['2'], []])
  assert.deepEqual(ids(canStart(view({ books }), found.current)), ['2', '3'])
  const off = view({ books }, { 'library.read_next_enabled': 'false', 'library.today_card': 'false', 'library.read_next_recommendation_count': '9' })
  assert.deepEqual([off.desk, desk(off).next], [{ today: false, week: true, next: false, nextCount: 5 }, []])
})

test('a graph has a few lines at round minutes', () => {
  assert.deepEqual([1, 20, 118, 120, 150, 1440].map(gridMinutes), [[0], [0, 5, 10, 15, 20], [0, 30, 60, 90], [0, 60, 120], [0, 60, 120], [0, 480, 960, 1440]])
})
