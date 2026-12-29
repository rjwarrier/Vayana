import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { overlayProgress } from '../../src/sync/overlay.ts'
import { assembleSnapshot, parseManifest, parseParts, type JsonRecord } from '../../src/sync/snapshot.ts'
import { unzipSlice } from '../../src/sync/zip.ts'
import { kindle, withoutNulls } from '../kindle.ts'

const library = new URL('../golden/library/', import.meta.url)
const text = (path: string) => readFile(new URL(path, library), 'utf8')
const manifestText = await text('vayana/snapshot-latest.json')
const slices = new Map<string, string>()
for (const [key, path] of parseManifest(manifestText).paths) {
  slices.set(key, await unzipSlice(new Uint8Array(await readFile(new URL(path, library)))))
}
const booksOf = (key: string): JsonRecord[] => JSON.parse(slices.get(key)!).books

test('the library reads the same as in the Android app', async () => {
  const manifest = parseManifest(manifestText)
  const snapshot = assembleSnapshot(manifest, parseParts(manifest, slices))
  const expected = JSON.parse(await text('expected.json'))
  for (const [array, records] of Object.entries(snapshot)) {
    assert.deepEqual(withoutNulls(records), withoutNulls(expected[array]), array)
  }
  const book = (id: string) => snapshot.books.find(({ syncId }) => syncId === id)!
  assert.equal(book('reading').readingPercent, 0.5)
  assert.equal(book('stale-progress').readingPercent, 0.75)
  assert.equal(book('rated').rating, 4.5)
  assert.equal(book('queued').readNextAddedAt, undefined)
  assert.equal(book('finished').finishedReadingAt, undefined)
  assert.equal(book('paused').readingDisposition, 'PAUSED')
  assert.deepEqual(book('reading').futureField, { kept: true })
  assert.equal(snapshot.annotations.length, 3)
})

test('positions laid over the books match the Kindle', () => {
  const cases: [string, JsonRecord[], JsonRecord[]][] = [['golden', booksOf('books'), booksOf('readingProgress')]]
  const book = { syncId: 'a', fileHash: 'h', updatedAt: 100, totalReadingSeconds: 5 }
  const stamps = [undefined, 50, 150]
  for (const lastReadAt of stamps) for (const readingDisposition of [undefined, 'READING', 'PAUSED', 'ODD'])
    for (const dispositionUpdatedAt of stamps) for (const finishedReadingAt of [undefined, 120])
      for (const readingPercent of [undefined, 0.5, 1.5]) for (const ratingUpdatedAt of stamps) {
        const entry = JSON.parse(JSON.stringify({
          syncId: 'a', fileHash: 'h', lastLocator: 'epubcfi(/6/8)', lastReadAt, readingDisposition, dispositionUpdatedAt,
          finishedReadingAt, readingPercent, ratingUpdatedAt, rating: 4, readNextUpdatedAt: lastReadAt, updatedAt: 90,
        }))
        for (const base of [book, { ...book, lastReadAt: 100, readingDisposition: 'READING', dispositionUpdatedAt: 100,
          ratingUpdatedAt: 100, rating: 1, readNextAddedAt: 100, finishedReadingAt: 90, lastLocator: 'epubcfi(/6/2)' }]) {
          cases.push([JSON.stringify([base, entry]), [base], [entry]])
        }
      }
  const call = kindle({ P: 'protocol.lua' })
  cases.forEach(([name, books, entries]) => {
    const ours = structuredClone(books)
    overlayProgress(ours, entries)
    assert.deepEqual(withoutNulls(ours), (call('P.overlay', { books }, { books: entries }) as { books: JsonRecord[] }).books, name)
  })
  assert.ok(cases.length > 800)
})

test('laying the same positions over the books twice changes nothing', () => {
  const books = booksOf('books')
  overlayProgress(books, booksOf('readingProgress'))
  const once = structuredClone(books)
  overlayProgress(books, booksOf('readingProgress'))
  assert.deepEqual(books, once)
})

test('a missing or unreadable part stops the sync instead of looking empty', () => {
  const manifest = parseManifest(manifestText)
  for (const key of ['books', 'annotations', 'communityQuotes.3', 'readingProgress']) {
    const partial = new Map(slices)
    partial.delete(key)
    assert.throws(() => parseParts(manifest, partial), /missing/, key)
  }
  assert.throws(() => parseParts(manifest, new Map(slices).set('shelves', '{"shel')), /could not be read/)
  assert.throws(() => assembleSnapshot(manifest, parseParts(manifest, new Map(slices).set('shelves', '{}'))), /no list of shelves/)
})

test('newer formats and bad paths are refused', () => {
  const manifest = JSON.parse(manifestText)
  const parse = (changes: object) => () => parseManifest(JSON.stringify({ ...manifest, ...changes }))
  assert.throws(parse({ sliceVersion: 3 }), { reason: 'newer' })
  assert.throws(parse({ formatVersion: 2 }), { reason: 'newer' })
  for (const books of [
    'vayana/snapshot-slices/../secret.json', 'https://evil.invalid/books.zip', 'vayana/snapshot-slices/4000/shelves.zip',
    'vayana/snapshot-slices/4000/books.zip?x', 7,
  ]) assert.throws(parse({ slices: { ...manifest.slices, books } }), { reason: 'damaged' })
  assert.throws(parse({ slices: {} }), { reason: 'damaged' })
  assert.throws(() => parseManifest('[]'), { reason: 'damaged' })
})

test('a snapshot from before slices is read from the index itself', () => {
  const manifest = parseManifest(JSON.stringify({ formatVersion: 1, books: [{ syncId: 'a' }], shelves: [{ syncId: 's' }] }))
  const snapshot = assembleSnapshot(manifest, new Map())
  assert.deepEqual([snapshot.books.length, snapshot.shelves.length, snapshot.tombstones.length], [1, 1, 0])
})

test('a library with changes reads the same whether or not the unchanged lists were read before', () => {
  const manifest = parseManifest(manifestText)
  const parts = parseParts(manifest, slices)
  const before = assembleSnapshot(manifest, parts)
  const again = assembleSnapshot(manifest, parts)
  assert.deepEqual(again, before)
  assert.equal(again.annotations, before.annotations, 'unchanged lists are not made again')

  const session = before.readingSessions[0]!
  const tombstones = [...(parts.get('tombstones')?.tombstones as JsonRecord[] | undefined ?? []), { entityType: 'reading_session', syncId: session.syncId, deletedAt: 9e12 }]
  const annotations = [...parts.get('annotations')!.annotations as JsonRecord[], { syncId: 'new-note', bookSyncId: 'reading' }]
  const changed = new Map(parts).set('tombstones', { ...parts.get('tombstones'), tombstones }).set('annotations', { annotations })
  const after = assembleSnapshot(manifest, changed)
  assert.deepEqual(after, assembleSnapshot(manifest, structuredClone(changed)))
  assert.equal(after.readingSessions.length, before.readingSessions.length - 1)
  assert.equal(after.annotations.length, before.annotations.length + 1)
  assert.deepEqual(assembleSnapshot(manifest, parts), before)
})
