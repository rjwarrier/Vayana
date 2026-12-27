import assert from 'node:assert/strict'
import test from 'node:test'
import { toBook } from '../../src/library/books.ts'
import { logChange, movesBook, readLog, unlogChange, type Log, type TypedLog } from '../../src/library/log.ts'
import { applyChanges, Draft, type Change } from '../../src/sync/draft.ts'
import type { JsonRecord, Manifest } from '../../src/sync/snapshot.ts'

// The cases of ManualPhysicalReadingSessionTest.kt.
const now = new Date(2026, 9, 3, 10, 30).getTime()
const typed = (changes: Partial<TypedLog> = {}): TypedLog =>
  ({ date: '2026-10-03', time: '10:00', hours: '0', minutes: '30', startPage: '40', endPage: '50', pages: '200', percent: '', ...changes })
const read = (changes: Partial<TypedLog> = {}, at = now) => readLog(typed(changes), 'PHYSICAL', at)

test('a session is read in the time of this place', () => {
  assert.deepEqual(read(), { startedAt: new Date(2026, 9, 3, 10).getTime(), endedAt: now, seconds: 1800, startPage: 40, endPage: 50, pages: 200, percent: null })
  const night = read({ date: '2026-10-02', time: '23:50', minutes: '20', endPage: '30' })!
  assert.deepEqual([night.endedAt, night.endPage], [new Date(2026, 9, 3, 0, 10).getTime(), 30])
})

test('what cannot have happened is refused', () => {
  assert.equal(read({}, now - 1), null)
  for (const wrong of [{ minutes: '0' }, { minutes: '60' }, { hours: '-1' }, { hours: '24' }, { time: '24:00' }, { date: '' }, { startPage: '201' }, { endPage: '201' }, { endPage: '' }, { pages: '0' }, { startPage: '-1' }, { endPage: '1.5' }]) {
    assert.equal(read(wrong), null, JSON.stringify(wrong))
  }
  assert.equal(read({ pages: '' })!.pages, null)
  assert.equal(readLog(typed({ percent: '101' }), 'AUDIOBOOK', now), null)
  assert.equal(readLog(typed({ percent: '40' }), 'AUDIOBOOK', now)!.percent, 0.4)
})

test('the latest reading and pages further on move the book, older ones do not', () => {
  const log = read()!
  for (const last of [0, log.endedAt - 86_400_000, log.endedAt]) assert.equal(movesBook(log, last, 50), true)
  assert.equal(movesBook(log, log.endedAt + 1, 49), true)
  assert.equal(movesBook(log, log.endedAt + 1, 50), false)
  assert.equal(movesBook(log, log.endedAt + 1, 120), false)
})

// ---- What it does to the library: recordPhysicalReadingSession, recordExternalReadingSession and deletePhysicalSession ----

const record = (changes: object = {}): JsonRecord =>
  ({ syncId: 'p', fileHash: 'physical:p', format: 'PHYSICAL', createdAt: 1, updatedAt: 5, pageEstimate: 100, readingPercent: 0.1, totalReadingSeconds: 60, futureField: 1, ...changes })
function apply(book: JsonRecord, changes: Change[], sessions: JsonRecord[] = [], tombstones: JsonRecord[] = []) {
  const draft = new Draft({ document: {}, paths: new Map() } as unknown as Manifest, new Map<string, JsonRecord>([
    ['books', { books: [book] }], ['readingSessions', { readingSessions: sessions }], ['tombstones', { tombstones }],
  ]), now)
  applyChanges(draft, changes)
  return { book: draft.list('books')[0]!, sessions: [...draft.list('readingSessions')], tombstones: [...draft.list('tombstones')] }
}
const add = (book: JsonRecord, log: Log, moves = true) => logChange(toBook(book), log, moves, 'Web', now)

test('a session adds its time once and moves the book', () => {
  const change = add(record(), read()!)
  const { book, sessions } = apply(record(), [change, change])
  const log = read()!
  assert.deepEqual(book, record({
    pageEstimate: 200, readingPercent: 0.25, totalReadingSeconds: 1860, startedReadingAt: log.startedAt, lastReadAt: log.endedAt, updatedAt: now,
  }))
  assert.deepEqual(sessions.map(({ syncId: _, ...rest }) => rest), [{
    bookSyncId: 'p', bookFileHash: 'physical:p', startedAt: log.startedAt, endedAt: log.endedAt, durationSeconds: 1800, deviceName: 'Web', startPage: 40, endPage: 50,
  }])
})

test('an older session only adds its time', () => {
  const old = record({ lastReadAt: now + 5, startedReadingAt: 100, finishedReadingAt: 200, readingPercent: 1 })
  const { book } = apply(old, [add(old, read()!, false)])
  assert.deepEqual([book.readingPercent, book.lastReadAt, book.startedReadingAt, book.finishedReadingAt, book.pageEstimate, book.totalReadingSeconds], [1, now + 5, 100, 200, 100, 1860])
})

test('the last page finishes a book, and a page before it takes that back', () => {
  const end = apply(record(), [add(record(), read({ endPage: '200' })!)]).book
  assert.deepEqual([end.readingPercent, end.finishedReadingAt], [1, now])
  const finished = record({ readingPercent: 1, finishedReadingAt: 9 })
  assert.equal(apply(finished, [add(finished, read()!)]).book.finishedReadingAt, undefined)
})

test('listening counts as such, and only the latest says how far the book is', () => {
  const audio = record({ format: 'AUDIOBOOK', pageEstimate: undefined })
  const log = readLog(typed({ percent: '40' }), 'AUDIOBOOK', now)!
  const heard = apply(audio, [add(audio, log)])
  assert.deepEqual([heard.book.readingPercent, heard.sessions[0]!.listenedSeconds, heard.sessions[0]!.startPage], [0.4, 1800, undefined])
  const later = { ...audio, lastReadAt: now + 1 }
  assert.equal(apply(later, [add(later, log)]).book.readingPercent, 0.1)
})

test('a book changed elsewhere in the meantime keeps that and gets the time', () => {
  const { book } = apply(record({ title: 'New title', updatedAt: now + 7 }), [add(record(), read()!)])
  assert.deepEqual([book.title, book.totalReadingSeconds, book.updatedAt], ['New title', 1860, now + 8])
})

test('a deleted session takes its time along and does not come back', () => {
  const added = add(record(), read()!)
  const first = apply(record(), [added])
  const { book, sessions, tombstones } = apply(first.book, [unlogChange(toBook(first.book), String(added.session.syncId), now + 1)], first.sessions)
  assert.deepEqual([book.totalReadingSeconds, sessions, tombstones], [60, [], [{ syncId: added.session.syncId, entityType: 'reading_session', deletedAt: now + 1 }]])
  assert.equal(apply(book, [added], [], tombstones).sessions.length, 0)
  // Never for a book with a file: its time comes from the reader.
  const file = record({ format: 'EPUB' })
  assert.deepEqual(apply(file, [added, unlogChange(toBook(file), 'x', now)], [{ syncId: 'x', durationSeconds: 5 }]).book, file)
})
