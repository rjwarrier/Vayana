import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { detailOf, normalTags, viewLibrary } from '../../src/library/books.ts'
import { makeNote } from '../../src/library/notes.ts'
import { applyChanges, Draft, type Change } from '../../src/sync/draft.ts'
import { GitHub } from '../../src/sync/github.ts'
import { publish } from '../../src/sync/publish.ts'
import { assembleSnapshot, SliceKinds, type JsonRecord, type Manifest } from '../../src/sync/snapshot.ts'
import { FakeGitHub } from '../fake-github.ts'
import { kindle } from '../kindle.ts'

const Now = 10_000_000
type Lists = Record<string, JsonRecord[]>
const Book = { syncId: 'b', fileHash: 'hash-b', title: 'Old', updatedAt: 1000 }
/** The lists after [changes], and which of them changed. */
function apply(lists: Lists, ...changes: Change[]): Lists & { touched: JsonRecord[] } {
  const keys = ['books', 'readingProgress', 'shelves', 'shelfMemberships', 'tombstones']
  const manifest = { document: {}, paths: new Map() } as unknown as Manifest
  const draft = new Draft(manifest, new Map(keys.map(key => [key, { [SliceKinds.get(key)!.array]: lists[key] ?? [] }])), Now)
  applyChanges(draft, changes)
  return { ...Object.fromEntries(keys.map(key => [key, [...draft.list(key)]])), touched: [...draft.touched.keys()] } as never
}

test('Read next is written as the Kindle writes it', () => {
  const call = kindle({ P: 'protocol.lua' })
  let cases = 0
  for (const added of [undefined, 500]) for (const updated of [undefined, 1500, 2500]) for (const queued of [true, false]) {
    if (queued === Boolean(added)) continue // nothing to do here; the Kindle only writes a new time
    const entry = JSON.parse(JSON.stringify({ syncId: 'b', fileHash: 'hash-b', readNextAddedAt: added, readNextUpdatedAt: updated, future: 'kept' }))
    const theirs = call('P.readNextDocument', { books: [entry] }, [{ syncId: 'b', fileHash: 'hash-b', queued, at: 2000 }], Now) as { books: JsonRecord[] } | null
    const ours = apply({ books: [Book], readingProgress: [entry] }, { kind: 'readNext', at: 2000, book: 'b', queued })
    const names = ['readNextAddedAt', 'readNextUpdatedAt', 'readNextPinned', 'future']
    const pick = (record: JsonRecord) => names.map(name => record[name] ?? null)
    assert.deepEqual(pick(ours.readingProgress![0]!), pick((theirs?.books ?? [entry])[0]!), JSON.stringify({ added, updated, queued }))
    assert.equal(ours.touched.length > 0, Boolean(theirs))
    cases++
  }
  assert.equal(cases, 6)
})

test('a rating leaves the time of the title alone, and the later one wins', () => {
  const rate = (at: number): Change => ({ kind: 'rating', at, book: 'b', rating: 3.5 })
  assert.deepEqual(apply({ books: [Book] }, rate(2000)).books, [{ ...Book, rating: 3.5, ratingUpdatedAt: 2000 }])
  const kindleRated = { readingProgress: [{ fileHash: 'hash-b', rating: 5, ratingUpdatedAt: 3000 }] }
  assert.deepEqual(apply({ books: [Book], ...kindleRated }, rate(2000)).touched, [])
})

test('an edited title survives reading elsewhere, but not a later title', () => {
  const edit = (changes = {}): Change => ({ kind: 'detail', at: 2000, book: 'b', field: 'title', from: 'Old', to: 'New', ...changes })
  const [edited] = apply({ books: [Book] }, edit()).books!
  assert.deepEqual(edited, { ...Book, title: 'New', updatedAt: 2000 })
  assert.deepEqual(apply({ books: [edited!] }, edit()).touched, []) // sent twice
  assert.deepEqual(apply({ books: [{ ...Book, updatedAt: 5000 }] }, edit()).books, [{ ...Book, title: 'New', updatedAt: 5001 }])
  assert.deepEqual(apply({ books: [{ ...Book, title: 'Theirs', updatedAt: 5000 }] }, edit()).touched, [])
  assert.equal(apply({ books: [{ ...Book, title: 'Theirs' }] }, edit()).books![0]!.title, 'New')
  assert.deepEqual(apply({ books: [{ ...Book, source: 'home_library' }] }, edit()).touched, [])
  // Two fields at once, one of them cleared.
  assert.deepEqual(apply({ books: [{ ...Book, series: 'Gone' }] }, edit(), edit({ field: 'series', from: 'Gone', to: '' })).books, [edited])
})

test('deleting and restoring a book', () => {
  const move = (at: number, deleted: boolean): Change => ({ kind: 'deletion', at, book: 'b', deleted })
  const gone = apply({ books: [Book] }, move(2000, true))
  assert.deepEqual(gone.books, [{ ...Book, isDeleted: true, deletionUpdatedAt: 2000, updatedAt: 2000 }])
  assert.deepEqual(gone.tombstones, [{ syncId: 'b', entityType: 'book', deletedAt: 2000 }])
  const back = apply(gone, move(3000, false))
  assert.deepEqual([back.books, back.tombstones], [[{ ...Book, isDeleted: false, deletionUpdatedAt: 3000, updatedAt: 3000 }], []])
  assert.deepEqual(apply(gone, move(1500, false)).touched, []) // deleted again later, elsewhere
  assert.deepEqual(apply(back, move(2500, true)).touched, [])
  assert.deepEqual(apply({ ...gone, tombstones: [{ syncId: 'purge:b', entityType: 'book_purge', deletedAt: 2000 }] }, move(3000, false)).touched, [])
})

test('shelves and the books on them', () => {
  const shelf = (at: number, name: string | null): Change => ({ kind: 'shelf', at, shelf: 's', name })
  const member = (at: number, on: boolean): Change => ({ kind: 'shelfBook', at, shelf: 's', book: 'b', on })
  // The book is put on it in the same moment; whatever the order, the shelf comes first.
  const made = apply({ books: [Book] }, member(2000, true), shelf(2000, 'New'))
  assert.deepEqual(made.shelves, [{ createdAt: 2000, syncId: 's', name: 'New', updatedAt: 2000 }])
  assert.deepEqual(made.shelfMemberships, [{ bookSyncId: 'b', shelfSyncId: 's', createdAt: 2000 }])
  assert.deepEqual(apply(made, member(2500, true), shelf(2500, 'New')).touched, [])
  const off = apply(made, member(3000, false))
  assert.deepEqual([off.shelfMemberships, off.tombstones], [[], [{ syncId: 'shelf_membership:b:s', entityType: 'shelf_membership', deletedAt: 3000 }]])
  const again = apply(off, member(4000, true))
  assert.deepEqual([again.shelfMemberships!.length, again.tombstones], [1, []])
  assert.deepEqual(apply(off, member(2900, true)).touched, [])
  const deleted = apply(made, shelf(3000, null))
  assert.deepEqual([deleted.shelves, deleted.shelfMemberships, deleted.tombstones], [[], [], [{ syncId: 's', entityType: 'shelf', deletedAt: 3000 }]])
  assert.deepEqual(apply(made, shelf(1900, null)).touched, []) // renamed since
  assert.deepEqual(apply(deleted, shelf(2900, 'Late'), member(5000, true)).touched, [])
})

test('tags are made tidy as on Android', () => {
  assert.equal(normalTags(' Sea ,sea, a  b\u0007c ,null,, x'), 'Sea, a b c, x')
  assert.equal(normalTags(Array.from({ length: 40 }, (_, index) => `t${index}`).join()).split(', ').length, 32)
})

test('changes of every kind to a library with records of every kind leave all others as they were', async () => {
  const golden = JSON.parse(readFileSync(new URL('../golden/library/vayana/snapshot-latest.json', import.meta.url), 'utf8')) as { slices: Record<string, string> }
  const fake = new FakeGitHub()
  const github = new GitHub({ owner: 'reader', repository: 'library', branch: 'main', token: 'golden-token-not-real' }, await fake.start())
  try {
    const at = Now
    const changes: Change[] = [
      makeNote({ bookId: 'reading', type: 'HIGHLIGHT', color: 'pink', locator: 'epubcfi(/6/4!/4/2,/1:0,/1:4)', chapter: '', chapterHref: '', text: 'Text', note: '', question: '' }, at),
      { kind: 'readNext', at, book: 'pdf', queued: true }, { kind: 'rating', at, book: 'reading', rating: 4 },
      { kind: 'detail', at, book: 'finished', field: 'title', from: 'finished', to: 'A new title' },
      { kind: 'deletion', at, book: 'paused', deleted: true }, { kind: 'deletion', at, book: 'deleted', deleted: false },
      { kind: 'shelf', at, shelf: 'shelf-web', name: 'Web' }, { kind: 'shelfBook', at, shelf: 'shelf-web', book: 'pdf', on: true },
      { kind: 'shelfBook', at, shelf: 'shelf-1', book: 'reading', on: false },
    ]
    // publish itself refuses to send anything that differs in another record.
    const { manifest, parts } = await publish(github, { get: async () => undefined, put: async () => undefined }, changes, 'Web', () => Now)
    assert.equal(fake.pushed.length, 1)
    for (const [key, path] of Object.entries(manifest.document.slices as Record<string, string>)) {
      if (!fake.pushed[0]!.files.has(path)) assert.equal(path, golden.slices[key])
    }
    assert.equal(Object.keys(manifest.document.slices as object).length, Object.keys(golden.slices).length)
    const view = viewLibrary({ snapshot: assembleSnapshot(manifest, parts), settings: { 'library.recently_deleted_retention': 'DAYS_30' } })
    assert.deepEqual(view.deleted.map(({ book, at, until }) => [book.id, at, until]), [['paused', Now, Now + 30 * 864e5]])
    assert.deepEqual([view.byId.get('reading')!.rating, view.byId.has('deleted'), view.byId.get('pdf')!.readNextAt], [4, true, Now])
    assert.deepEqual(view.shelves.map(({ name, books }) => [name, books.map(({ id }) => id)]), [['Favourites', []], ['Web', ['pdf']]])
    assert.equal(detailOf(view.byId.get('finished')!, 'title'), 'A new title')
  } finally {
    fake.stop()
  }
})

test('a phone that only sent the mark of a deletion', () => {
  const mark = (entityType: string, syncId: string, deletedAt: number) => ({ syncId, entityType, deletedAt })
  const read = { ...Book, isDeleted: false, lastReadAt: 900, startedReadingAt: 800, totalReadingSeconds: 600, readingPercent: 0.5, readingDisposition: 'READING' }
  const session = { syncId: 's', bookSyncId: 'b', startedAt: 850, endedAt: 900, durationSeconds: 50 }
  const shown = (book: JsonRecord, ...tombstones: JsonRecord[]) =>
    assembleSnapshot({ document: { books: [book], readingSessions: [session], tombstones }, paths: new Map() } as unknown as Manifest, new Map())
  // To Recently deleted, unless it was restored after that.
  assert.deepEqual(shown(read, mark('book', 'b', 2000)).books, [{ ...read, isDeleted: true, deletionUpdatedAt: 2000, updatedAt: 2000 }])
  assert.equal(shown({ ...read, deletionUpdatedAt: 2001 }, mark('book', 'b', 2000)).books[0]!.isDeleted, false)
  assert.deepEqual(shown(read, mark('book', 'b', 2000), mark('book_purge', 'purge:b', 2000)).books, [])
  assert.deepEqual(shown(read, mark('reading_session', 's', 2000)).readingSessions, [])
  // Cleared statistics: what was read later stays.
  const cleared = shown(read, mark('reading_progress_reset', 'reset:b', 900))
  assert.deepEqual([cleared.books, cleared.readingSessions], [[{ ...Book, isDeleted: false, totalReadingSeconds: 0, readingPercent: 0, readingDisposition: 'ACTIVE' }], []])
  assert.equal(shown(read, mark('reading_progress_reset', 'reset:b', 860)).books[0]!.totalReadingSeconds, 600)

  // It can be restored here, the same file can be added again, and nothing else is written about it.
  const lists = { books: [Book], tombstones: [mark('book', 'b', 2000)] }
  const back = apply(lists, { kind: 'deletion', at: 3000, book: 'b', deleted: false })
  assert.deepEqual([back.books, back.tombstones], [[{ ...Book, isDeleted: false, deletionUpdatedAt: 3000, updatedAt: 3000 }], []])
  assert.deepEqual(apply(lists, { kind: 'deletion', at: 3000, book: 'b', deleted: true }).touched, [])
  assert.deepEqual(apply(lists, { kind: 'rating', at: 3000, book: 'b', rating: 4 }).touched, [])
  assert.equal(apply(lists, { kind: 'book', at: 3000, book: 'c', record: { syncId: 'c', fileHash: 'hash-b' }, blobs: {} }).books!.length, 2)
})

test('a place in Read next and a pin arrive whole, also when they replace an addition that was not sent', () => {
  const put = (changes = {}): Change => ({ kind: 'readNext', at: 2000, book: 'b', queued: true, place: 700, pinned: true, ...changes })
  const fields = (lists: Lists) => lists.readingProgress!.map(entry => [entry.readNextAddedAt, entry.readNextUpdatedAt, entry.readNextPinned, entry.future])
  const queued = { syncId: 'b', fileHash: 'hash-b', readNextAddedAt: 500, readNextUpdatedAt: 1500, future: 'kept' }
  assert.deepEqual(fields(apply({ books: [Book], readingProgress: [queued] }, put())), [[700, 2000, true, 'kept']])
  assert.deepEqual(fields(apply({ books: [Book] }, put())), [[700, 2000, true, undefined]])
  // A later change on another device stays, and a second time changes nothing.
  assert.deepEqual(apply({ books: [Book], readingProgress: [{ ...queued, readNextUpdatedAt: 3000 }] }, put()).touched, [])
  assert.deepEqual(apply({ books: [Book], readingProgress: [{ ...queued, readNextUpdatedAt: 2000 }] }, put()).touched, [])
  assert.deepEqual(fields(apply({ books: [Book], readingProgress: [{ ...queued, readNextPinned: true }] }, { kind: 'readNext', at: 2000, book: 'b', queued: false })), [[undefined, 2000, false, 'kept']])
})
