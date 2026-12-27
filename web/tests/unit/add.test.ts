import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { newBook } from '../../src/library/add.ts'
import { noDetails, pdfInfo, titleFromFileName } from '../../src/library/details.ts'
import { fromDay, offlineFields, toDay, type OfflineState, withFormat } from '../../src/library/offline.ts'
import { applyChanges, Draft, type Change } from '../../src/sync/draft.ts'
import { GitHub, GitHubError } from '../../src/sync/github.ts'
import { publish } from '../../src/sync/publish.ts'
import { SliceKinds, type JsonRecord, type Manifest } from '../../src/sync/snapshot.ts'
import { FakeGitHub } from '../fake-github.ts'

const read = (path: string) => JSON.parse(readFileSync(new URL(`../golden/${path}`, import.meta.url), 'utf8'))
const Now = 10_000_000

test('PDF details are those that Android finds', () => {
  for (const { name, text, title, author } of read('details.json').pdf) {
    assert.deepEqual(pdfInfo(text), { title: title ?? '', author: author ?? '' }, name)
  }
  assert.equal(titleFromFileName('The_Art-of  Reading.pdf'), 'The Art-of Reading')
  assert.equal(titleFromFileName('notes.v2.pdf'), 'notes.v2')
  assert.equal(titleFromFileName('.pdf'), '')
})

function apply(books: JsonRecord[], ...changes: Change[]) {
  const draft = new Draft({ document: {}, paths: new Map() } as unknown as Manifest,
    new Map(['books', 'readingProgress', 'tombstones', 'bookAliases'].map(key => [key, { [SliceKinds.get(key)!.array]: key === 'books' ? books : [] }])), Now)
  applyChanges(draft, changes)
  return { books: [...draft.list('books')], blobs: [...draft.blobs.keys()], touched: draft.touched.size }
}
const asset = { id: 'a'.repeat(32), sha256: 'b'.repeat(64), sizeBytes: 5 }
const added = (at = 2000) => newBook({ ...noDetails, title: 'New', author: 'Someone' }, { format: 'EPUB', fileHash: asset.sha256, fileAsset: { ...asset, uploadedAt: at } }, at, [{ asset, sha: 'c'.repeat(40) }])

test('a new book has only fields that Android writes, and is added once', () => {
  const change = added()
  assert(change.kind === 'book')
  const known = new Set(Object.keys(read('library/expected.json').books[1]))
  assert.deepEqual(Object.keys(change.record).filter(field => !known.has(field)), [])
  const once = apply([], change)
  assert.deepEqual(once.books, [change.record])
  assert.deepEqual(once.blobs, [`vayana/assets/aa/aa/${asset.id}.bin`])
  assert.equal(apply(once.books, change).touched, 0)
  // Another device added the same file first. One that was deleted there does not count.
  const theirs = { syncId: 'theirs', fileHash: asset.sha256 }
  assert.deepEqual(apply([theirs], change), { books: [theirs], blobs: [], touched: 0 })
  assert.equal(apply([{ ...theirs, isDeleted: true }], change).books.length, 2)
  // What is done with it before it is sent.
  const deleted = apply([], { kind: 'deletion', at: 2001, book: change.book, deleted: true }, { kind: 'rating', at: 2002, book: change.book, rating: 4 }, change)
  assert.equal(deleted.books[0]!.isDeleted, true)
})

test('the newest cover wins', () => {
  const book = { syncId: 'b', fileHash: 'h', updatedAt: 5000, coverAsset: { ...asset, uploadedAt: 3000 } }
  const cover = (at: number): Change => ({ kind: 'cover', at, book: 'b', asset: { ...asset, id: 'd'.repeat(32), uploadedAt: at }, blobs: { path: 'sha' } })
  assert.equal(apply([book], cover(3000)).touched, 0)
  const { books: [changed], blobs } = apply([book], cover(4000))
  assert.deepEqual([(changed!.coverAsset as JsonRecord).id, changed!.updatedAt, blobs], ['d'.repeat(32), 5000, ['path']])
})

test('pages and dates of a printed book', () => {
  const state = (changes: Partial<OfflineState>): OfflineState => ({ pages: 200, page: 0, startedAt: 0, finishedAt: 0, borrowed: false, returnAt: 0, ...changes })
  const set = (record: JsonRecord, changes: Partial<OfflineState>) => {
    const { readingPercent, startedReadingAt, finishedReadingAt, lastReadAt } = offlineFields({ format: 'PHYSICAL', ...record }, state(changes), Now)
    return [readingPercent, startedReadingAt, finishedReadingAt, lastReadAt]
  }
  const half = { pageEstimate: 200, readingPercent: 0.5, startedReadingAt: 7 }
  const done = { pageEstimate: 200, readingPercent: 1, startedReadingAt: 7, finishedReadingAt: 9 }
  assert.deepEqual(set({}, {}), [0, undefined, undefined, undefined])
  assert.deepEqual(set({}, { page: 50 }), [0.25, Now, undefined, Now])
  assert.deepEqual(set(half, { page: 300, startedAt: 7 }), [1, 7, Now, Now], 'the last page finishes it')
  assert.deepEqual(set(half, { page: 100, startedAt: 7, finishedAt: 9 }), [1, 7, 9, Now], 'and so does a date')
  assert.deepEqual(set(done, { page: 50, startedAt: 7, finishedAt: 9 }), [0.25, 7, undefined, Now], 'going back takes the finish away')
  assert.deepEqual(set(done, { page: 200, startedAt: 7 }), [0, 7, undefined, Now], 'and without the date it is at its start')
  assert.deepEqual(set(done, { pages: 210, page: 200, startedAt: 7, finishedAt: 9 }), [1, 7, 9, undefined], 'more pages do not')
  assert.equal(set({ pageEstimate: 300, readingPercent: 0.3333 }, { pages: 300, page: 100 })[0], 0.3333, 'rounding moves nothing')
  const audio = offlineFields({ format: 'AUDIOBOOK' }, state({ page: 50, finishedAt: 9, borrowed: true }), Now)
  assert.deepEqual(Object.entries(audio).filter(([, value]) => value !== undefined), [['readingPercent', 1], ['finishedReadingAt', 9]])
  const sunday = new Date(2026, 5, 7, 12).getTime()
  const loan = offlineFields({ format: 'PHYSICAL' }, state({ borrowed: true, returnAt: sunday }), Now)
  assert.deepEqual([loan.physicalOwnership, toDay(loan.borrowReturnAt as number)], ['BORROWED', '2026-06-06'])
  assert.equal(offlineFields({ format: 'PHYSICAL' }, state({ returnAt: sunday }), Now).borrowReturnAt, undefined)
  const { books: [book] } = apply([{ syncId: 'p', format: 'PHYSICAL', updatedAt: 3000, physicalOwnership: 'BORROWED', borrowReturnAt: 5, future: 'kept' }],
    { kind: 'offline', at: 4000, book: 'p', state: state({ page: 200, startedAt: 6 }) })
  assert.deepEqual(book, { syncId: 'p', format: 'PHYSICAL', updatedAt: 4000, physicalOwnership: 'OWNED', future: 'kept', readingPercent: 1, pageEstimate: 200, startedReadingAt: 6, finishedReadingAt: 4000, lastReadAt: 4000 })
})

// The cases of OfflineBookRepositoryTest.kt.
test('only a printed book can be borrowed', () => {
  const old = { syncId: 'p', format: 'PHYSICAL', pageEstimate: 200, readingPercent: 0.5, startedReadingAt: 7, physicalOwnership: 'BORROWED', borrowReturnAt: 9 }
  const state: OfflineState = { pages: 0, page: null, startedAt: 7, finishedAt: 0, borrowed: false, returnAt: 0 }
  const { books: [audio] } = apply([old], { kind: 'offline', at: 4000, book: 'p', state, format: 'AUDIOBOOK' })
  assert.deepEqual(audio, { syncId: 'p', format: 'AUDIOBOOK', pageEstimate: 200, readingPercent: 0.5, startedReadingAt: 7, updatedAt: 4000 })
  assert.equal(withFormat(audio!, 'PHYSICAL').physicalOwnership, 'OWNED')
  assert.equal(withFormat(old, 'EPUB'), old)
})

test('a date field keeps the time of day', () => {
  const at = new Date(2026, 0, 31, 21, 30).getTime()
  assert.equal(fromDay(toDay(at), at), at)
  assert.equal(new Date(fromDay('2026-02-28', at)).getHours(), 21)
  assert.equal(toDay(fromDay('2026-02-28', at)), '2026-02-28')
  assert.equal(new Date(fromDay('2026-02-28')).getHours(), 12)
  assert.equal(fromDay(''), 0)
})

test('a book and its file arrive in one commit, also when the answer to it is lost', async () => {
  const fake = new FakeGitHub()
  const github = new GitHub({ owner: 'reader', repository: 'library', branch: 'main', token: fake.token }, await fake.start())
  const change = added(5_000_000)
  assert(change.kind === 'book')
  const send = () => publish(github, { get: async () => undefined, put: async () => undefined }, [change], 'Web', () => Now)
  try {
    // Its file is not on GitHub: then nothing at all changes.
    await assert.rejects(send(), GitHubError)
    assert.equal(fake.pushed.length, 0)
    fake.blobs.set('c'.repeat(40), Buffer.from('the file'))
    let lost = false
    fake.intercept = (request, response) => {
      if (lost || request.method !== 'PATCH') return false
      lost = true
      const { end } = response
      response.end = (() => { response.end = end; response.destroy(); return response }) as typeof end
      return false
    }
    const { parts } = await send()
    assert.equal(lost, true)
    assert.equal(fake.pushed.length, 1)
    assert.equal((parts.get('books')!.books as JsonRecord[]).filter(book => book.syncId === change.book).length, 1)
    assert.equal(fake.files.get(`vayana/assets/aa/aa/${asset.id}.bin`)!.toString(), 'the file')
  } finally {
    fake.stop()
  }
})
