import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import {
  allNotes, allTags, continueReading, everything, isCurrentlyReading, readNext, selectBooks, selectNotes, shownPercent,
  statusOf, toBook, viewLibrary, type Book, type LibraryView,
} from '../../src/library/books.ts'

const hour = 60 * 60 * 1000
const book = (changes: Partial<Book> = {}): Book =>
  ({ ...toBook({ syncId: 'sync-1', title: 'Book', format: 'EPUB', createdAt: 1 }), ...changes })
const view = (books: Book[], changes: Partial<LibraryView> = {}): LibraryView => ({
  books, deleted: [], readNextLimit: 10, byId: new Map(books.map(one => [one.id, one])), shelves: [], notes: [], sessions: [], cards: [], lookups: [], smart: [], finishBy: new Map(), finishedFrom: 0.98, goalMinutes: 20,
  yearGoal: 12, weekStart: 0, countKelvi: false, lastRead: undefined, sideBySide: true, desk: { today: true, week: true, next: true, nextCount: 3 },
  ...changes,
})
const status = (changes: Partial<Book>, finishedFrom = 0.98) => statusOf(book(changes), finishedFrom)

// The cases of BookReadingStateTest.kt.

test('explicitly marked reading counts immediately without a finish date', () => {
  assert.equal(status({ disposition: 'READING', startedAt: 5 }), 'reading')
})

test('an untouched book is not started', () => assert.equal(status({}), 'notStarted'))

test('an ebook is being read only after five minutes of reading', () => {
  const opened = { percent: 0.18, lastReadAt: 5, startedAt: 5, readSeconds: 299 }
  assert.equal(status(opened), 'notStarted')
  assert.equal(shownPercent(book(opened)), 0)
  assert.equal(status({ ...opened, readSeconds: 300 }), 'reading')
  assert.equal(shownPercent(book({ ...opened, readSeconds: 300 })), 0.18)
  assert.equal(status({ percent: 1 }), 'notStarted') // jumping to the last chapter does not finish it
})

test('a book read outside the app counts from any recorded reading', () => {
  assert.equal(status({ format: 'PHYSICAL' }), 'notStarted')
  assert.equal(status({ format: 'PHYSICAL', percent: 0.18 }), 'reading')
  assert.equal(status({ format: 'PHYSICAL', startedAt: 5 }), 'reading')
})

test('finished wins over progress', () => {
  assert.equal(status({ percent: 0.4, finishedAt: 9 }), 'finished')
  assert.equal(status({ percent: 1, readSeconds: 300 }), 'finished')
})

test('a finished book read again from the start is being read until its end', () => {
  const finished = { percent: 1, lastReadAt: 10 * hour, finishedAt: 10 * hour, readSeconds: 9_000 }
  assert.equal(status(finished), 'finished')
  assert.equal(status({ ...finished, percent: 0.6, lastReadAt: 10 * hour + 10 * 60 * 1000 }), 'finished')
  const reread = { ...finished, percent: 0.1, lastReadAt: 30 * 24 * hour }
  assert.equal(status(reread), 'reading')
  assert.ok(isCurrentlyReading(book(reread), 0.95))
  assert.equal(status({ ...reread, percent: 0.99 }), 'finished')
  assert.equal(status({ percent: 0, finishedAt: 9 }), 'finished')
})

test('what the user chose is shown, and the finished percentage is a setting', () => {
  assert.equal(status({ disposition: 'PAUSED', percent: 0.5, readSeconds: 600 }), 'paused')
  assert.equal(status({ disposition: 'DNF', percent: 0.5, readSeconds: 600 }), 'dnf')
  assert.equal(status({ disposition: 'NOT_READING', percent: 0.99, readSeconds: 600 }), 'notReading')
  assert.equal(status({ percent: 0.96, readSeconds: 600 }, 0.95), 'finished')
  assert.equal(status({ percent: 0.96, readSeconds: 600 }, 0.99), 'reading')
  assert.equal(status({ disposition: 'READING', percent: 0.99, readSeconds: 600 }), 'reading')
})

// The cases of LibrarySelectionTest.kt, and the filters Android does not have.

test('searching, filtering and sorting', () => {
  const books = [
    book({ id: '1', title: 'Zebra', createdAt: 1, tags: ['Fiction', 'India'], author: 'b' }),
    book({ id: '2', title: 'Apple', createdAt: 2, tags: ['fiction'], author: 'B', series: 'Fruit' }),
    book({ id: '3', title: 'Physical', createdAt: 3, format: 'PHYSICAL', author: 'a', lastReadAt: 5 }),
  ]
  const library = view(books, { shelves: [{ id: 's', name: 'Shelf', books: [books[2]!], changedAt: 1 }] })
  const ids = (changes: Partial<typeof everything>) => selectBooks(library, { ...everything, ...changes }).map(({ id }) => id).join('')
  assert.equal(ids({}), '321')
  assert.equal(ids({ sort: 'title', descending: false }), '231')
  assert.equal(ids({ sort: 'title' }), '132')
  assert.equal(ids({ sort: 'author', descending: false }), '321') // same author: by title
  assert.equal(ids({ sort: 'lastRead' }), '321')
  assert.equal(ids({ query: ' zebra ' }), '1')
  assert.equal(ids({ query: 'fruit' }), '2')
  assert.equal(ids({ query: 'nothing like it' }), '')
  assert.equal(ids({ tag: 'FICTION' }), '21')
  assert.equal(ids({ format: 'PHYSICAL' }), '3')
  assert.equal(ids({ shelf: 's' }), '3')
  assert.equal(ids({ status: 'reading' }), '3')
  assert.equal(ids({ status: 'notStarted' }), '21')
  assert.deepEqual(allTags(books), ['Fiction', 'India'])
})

test('home lists', () => {
  const reading = (id: string, lastReadAt: number) => book({ id, lastReadAt, readSeconds: 600, percent: 0.5 })
  const library = view([
    reading('old', 1), reading('new', 2), book({ id: 'q1', readNextAt: 5 }), book({ id: 'q2', readNextAt: 3 }),
    book({ id: 'pinned', readNextAt: 9, readNextPinned: true }),
  ])
  assert.deepEqual(continueReading(library).map(({ id }) => id), ['new', 'old'])
  assert.deepEqual(readNext(library).map(({ id }) => id), ['pinned', 'q2', 'q1'])
})

test('the sample library from Android', async () => {
  const snapshot = JSON.parse(await readFile(new URL('../golden/library/expected.json', import.meta.url), 'utf8'))
  const library = viewLibrary({ settings: { 'library.finished_percent': '95', 'goals.daily_reading_minutes': '45' }, snapshot })
  assert.equal(library.books.length, 8) // one of the nine is deleted
  assert.deepEqual([library.finishedFrom, library.goalMinutes], [0.95, 45])
  assert.deepEqual(library.shelves.map(({ name, books }) => [name, books.map(({ id }) => id)]), [['Favourites', ['reading']]])
  assert.deepEqual(library.byId.get('reading')!.tags, ['fiction', 'india'])
  assert.equal(statusOf(library.byId.get('paused')!, library.finishedFrom), 'paused')
  assert.deepEqual(selectNotes(library, { ...allNotes, query: 'a note' }).map(({ notes }) => notes[0]!.id), ['annotation-1'])
})

test('popular quotes are kept apart from the user\'s own notes', () => {
  const record = (syncId: string, changes: object) =>
    ({ syncId, bookSyncId: 'b', type: 'UNDERLINE', colorKey: 'popular', locator: 'goodreads-quote:1', selectedText: syncId, ...changes })
  const library = viewLibrary({
    settings: {},
    snapshot: {
      books: [{ syncId: 'b', title: 'B' }], shelves: [], shelfMemberships: [], readingSessions: [], vocabularyCards: [],
      wordLookupCounters: [], bookAliases: [], tombstones: [],
      annotations: [
        record('new form', {}), record('old form', { locator: 'quote:1' }), record('mine', { colorKey: 'yellow' }),
        record('deleted', { isDeleted: true }), record('of a missing book', { bookSyncId: 'x' }),
      ],
    },
  })
  const found = (popular: boolean) => selectNotes(library, { ...allNotes, popular }).flatMap(({ notes }) => notes.map(({ id }) => id))
  assert.deepEqual(found(true), ['new form', 'old form'])
  assert.deepEqual(found(false), ['mine'])
})

test('damaged records do not break the list', () => {
  const broken = toBook({ syncId: 'x', title: 5, tagsCsv: {}, readingPercent: 'half', coverAsset: 'no', rating: 99, lastReadAt: -1 })
  assert.deepEqual([broken.title, broken.tags, broken.percent, broken.cover, broken.rating, broken.lastReadAt], ['', [], 0, null, 5, 0])
})

test('a book deleted for good is not among the recently deleted', async () => {
  const sample = JSON.parse(await readFile(new URL('../golden/library/expected.json', import.meta.url), 'utf8'))
  const gone = { title: 'x', isDeleted: true, deletionUpdatedAt: 5 }
  const snapshot = { ...sample, books: [{ syncId: 'a', ...gone }, { syncId: 'b', ...gone }], tombstones: [{ syncId: 'purge:a', entityType: 'book_purge', deletedAt: 5 }] }
  assert.deepEqual(viewLibrary({ snapshot, settings: {} }).deleted.map(({ book }) => book.id), ['b'])
})
