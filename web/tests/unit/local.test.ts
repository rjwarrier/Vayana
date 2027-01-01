import assert from 'node:assert/strict'
import test from 'node:test'
import type { Change } from '../../src/sync/draft.ts'
import { withChanges, type Library } from '../../src/sync/library.ts'
import { carry, emptyLibrary } from '../../src/sync/local.ts'
import type { JsonRecord } from '../../src/sync/snapshot.ts'

const Now = 10_000_000
const record = (id: string, hash: string, more: JsonRecord = {}): JsonRecord => ({
  syncId: id, title: id, format: 'EPUB', fileHash: hash, isDeleted: false, readingPercent: 0, readingDisposition: 'ACTIVE', createdAt: 1000, updatedAt: 1000,
  fileAsset: { id: `asset-of-${id}`.padEnd(32, 'x'), sha256: 'b'.repeat(64), sizeBytes: 5 }, ...more,
})
const book = (id: string, hash: string, more: JsonRecord = {}): Change => ({ kind: 'book', at: 1000, book: id, record: record(id, hash, more), blobs: {} })
const session = (id: string, bookId: string, hash: string, startedAt: number, seconds = 600): Change => ({ kind: 'session', at: startedAt + seconds * 1000, session: {
  syncId: id, bookSyncId: bookId, bookFileHash: hash, startedAt, endedAt: startedAt + seconds * 1000, durationSeconds: seconds,
} })
const note = (id: string, bookId: string): Change => ({ kind: 'annotation', at: 3000, record: { syncId: id, bookSyncId: bookId, type: 'HIGHLIGHT', locator: 'x', createdAt: 3000, updatedAt: 3000 } })
const place = (bookId: string, hash: string, at: number, fraction: number): Change => ({ kind: 'position', at, book: bookId, hash, locator: `at ${fraction}`, fraction })
const made = (...changes: Change[]) => withChanges(emptyLibrary(), changes, Now)
const connect = (local: Library, there: Library) => withChanges(there, carry(local, there, 'Web'), Now).snapshot
const of = (snapshot: Library['snapshot'], id: string) => snapshot.books.find(({ syncId }) => syncId === id)!

test('a library that was only here arrives as it is, without what was deleted', () => {
  const local = made(book('a', 'hash-a'), session('s', 'a', 'hash-a', 2_000_000), place('a', 'hash-a', 3_000_000, 0.99), place('a', 'hash-a', 3_500_000, 0.2), note('n', 'a'),
    { kind: 'readNext', at: 4_000_000, book: 'a', queued: true }, { kind: 'rating', at: 4_000_000, book: 'a', rating: 4 },
    { kind: 'shelf', at: 5000, shelf: 'shelf-1', name: 'Tales' }, { kind: 'shelfBook', at: 6000, shelf: 'shelf-1', book: 'a', on: true },
    { kind: 'word', at: 7000, record: { syncId: 'w', word: 'odd', definition: 'x', bookSyncId: 'a', createdAt: 7000 } }, { kind: 'lookup', at: 8000, word: 'odd', device: 'Web on Linux', count: 2 },
    book('gone', 'hash-gone'), note('of-gone', 'gone'), { kind: 'deletion', at: 9000, book: 'gone', deleted: true })
  // It stays finished, though it was opened once more.
  assert.equal(of(local.snapshot, 'a').finishedReadingAt, 3_000_000)
  const joined = connect(local, emptyLibrary())
  assert.deepEqual(joined.books, local.snapshot.books.filter(({ syncId }) => syncId === 'a'))
  for (const kind of ['readingSessions', 'shelves', 'shelfMemberships', 'vocabularyCards'] as const) assert.deepEqual(joined[kind], local.snapshot[kind], kind)
  assert.deepEqual(joined.annotations.map(({ syncId }) => syncId), ['n'])
  assert.deepEqual(joined.wordLookupCounters.map(({ word, writerOrigin, count }) => [word, writerOrigin, count]), [['odd', 'Web', 2]])
})

test('a book that is there already is joined, and a place further on stays', () => {
  const there = made(book('phone', 'hash-a', { title: 'As on the phone' }), session('old', 'phone', 'hash-a', 1_000_000), place('phone', 'hash-a', 1_700_000, 0.6), note('theirs', 'phone'),
    { kind: 'shelf', at: 5000, shelf: 'their-shelf', name: 'Tales' })
  const here = (fraction: number) => made(book('web', 'hash-a'), session('new', 'web', 'hash-a', 2_000_000), place('web', 'hash-a', 2_700_000, fraction), note('ours', 'web'),
    { kind: 'shelf', at: 6000, shelf: 'our-shelf', name: 'tales ' }, { kind: 'shelfBook', at: 7000, shelf: 'our-shelf', book: 'web', on: true })
  for (const [fraction, expected] of [[0.03, 0.6], [0.8, 0.8]] as const) {
    const joined = connect(here(fraction), there)
    assert.deepEqual(joined.books.map(({ syncId, title, readingPercent }) => [syncId, title, readingPercent]), [['phone', 'As on the phone', expected]])
    assert.deepEqual(joined.readingSessions.map(({ syncId, bookSyncId }) => [syncId, bookSyncId]), [['old', 'phone'], ['new', 'phone']])
    assert.deepEqual(joined.annotations.map(({ syncId, bookSyncId }) => [syncId, bookSyncId]), [['theirs', 'phone'], ['ours', 'phone']])
    assert.deepEqual(joined.shelves.map(({ syncId }) => syncId), ['their-shelf'])
    assert.deepEqual(joined.shelfMemberships.map(({ bookSyncId, shelfSyncId }) => [bookSyncId, shelfSyncId]), [['phone', 'their-shelf']])
  }
})

test('a book finished here is finished there, but one finished there is not begun again', () => {
  const finished = made(book('web', 'hash-a'), session('s', 'web', 'hash-a', 2_000_000), place('web', 'hash-a', 3_000_000, 1))
  const begun = made(book('phone', 'hash-a'), session('t', 'phone', 'hash-a', 1_000_000), place('phone', 'hash-a', 1_700_000, 0.5))
  assert.equal(of(connect(finished, begun), 'phone').finishedReadingAt, 3_000_000)
  const again = made(book('phone', 'hash-a'), { kind: 'status', at: 4_000_000, book: 'phone', hash: 'hash-a', status: 'READING' }, place('phone', 'hash-a', 5_000_000, 0.1))
  const joined = of(connect(again, finished), 'web')
  assert.deepEqual([joined.finishedReadingAt, joined.readingPercent], [3_000_000, 1])
})

test('what is no record is left alone, and does not stop a change', () => {
  const { manifest, parts } = made(book('a', 'hash-a'), { kind: 'shelf', at: 5000, shelf: 'one', name: 'Tales' }, { kind: 'shelfBook', at: 6000, shelf: 'one', book: 'a', on: true })
  const damaged = new Map([...parts, ['readingSessions', { readingSessions: [null] }], ['shelfMemberships', { shelfMemberships: [null, ...parts.get('shelfMemberships')!.shelfMemberships as JsonRecord[]] }]])
  const changed = withChanges({ ...emptyLibrary(), manifest, parts: damaged }, [place('a', 'hash-a', 7000, 0.5), { kind: 'shelf', at: 8000, shelf: 'one', name: null }], Now)
  assert.equal(of(changed.snapshot, 'a').readingPercent, 0.5)
  assert.deepEqual([changed.snapshot.shelves, changed.snapshot.shelfMemberships], [[], []])
  assert.deepEqual(changed.parts.get('shelfMemberships')!.shelfMemberships, [null])
})

test('the order and the pins of Read next come along, but not over a queue that is there', () => {
  const next = (id: string, place: number, pinned: boolean, at = 5_000_000): Change => ({ kind: 'readNext', at, book: id, queued: true, place, pinned })
  const state = (snapshot: Library['snapshot'], id: string) => [of(snapshot, id).readNextAddedAt, of(snapshot, id).readNextPinned]
  const here = made(book('a', 'hash-a'), book('b', 'hash-b'), next('a', 4_000_002, false), next('b', 4_000_001, true))
  const joined = connect(here, emptyLibrary())
  assert.deepEqual([state(joined, 'a'), state(joined, 'b')], [[4_000_002, false], [4_000_001, true]])
  assert.deepEqual(state(connect(here, made(book('phone', 'hash-b'), next('phone', 3_000_000, false, 3_000_000))), 'phone'), [3_000_000, false])
})
