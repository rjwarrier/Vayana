// Writes tests/golden/from-web: files made by the web app that WebGoldenLibraryTest.kt opens with Android's own code.
// Run with `node scripts/write-golden.ts` after changing the envelope or the zip writer.
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { assetPath, encryptAsset, passphraseKey } from '../src/crypto/envelope.ts'
import { newBook } from '../src/library/add.ts'
import { makeNote } from '../src/library/notes.ts'
import { noDetails } from '../src/library/details.ts'
import { offlineFields } from '../src/library/offline.ts'
import { countLookup } from '../src/library/lookups.ts'
import { newCard, review, toCards } from '../src/library/words.ts'
import { ReadingTime } from '../src/reader/time.ts'
import type { Change } from '../src/sync/draft.ts'
import { GitHub } from '../src/sync/github.ts'
import { publish } from '../src/sync/publish.ts'
import { zipSlice } from '../src/sync/zip.ts'
import { FakeGitHub } from '../tests/fake-github.ts'

const folder = new URL('../tests/golden/from-web/', import.meta.url)
const passphrase = 'golden-passphrase-\u263a'
const text = 'Written by the web app. \u0d35\u0d3e\u0d2f\u0d28. '.repeat(200)
const { asset, envelope } = await encryptAsset(new TextEncoder().encode(text), await passphraseKey(passphrase))

await mkdir(folder, { recursive: true })
await writeFile(new URL('asset.bin', folder), envelope)
await writeFile(new URL('slice.zip', folder), await zipSlice(JSON.stringify({ books: [{ syncId: 'book-web', title: text }] })))
await writeFile(new URL('about.json', folder), JSON.stringify({ passphrase, text, asset }, null, 2) + '\n')

// The sample library after changes of every kind, as the web app publishes them.
const Start = 1_800_000_000_000
const Return = Date.UTC(2027, 1, 17, 12) // a Wednesday everywhere
const time = new ReadingTime(Start)
for (let minute = 1; minute <= 12; minute++) for (const second of [0, 20, 40]) {
  if (minute !== 6) time.update(Start + minute * 60_000 + second * 1000, minute < 4 || minute > 5)
  if (second === 0 && minute % 2 === 0) time.active(Start + minute * 60_000)
}
const read = time.session()!
const at = Start + 800_000
const change = (id: string) => ({ at, book: id, hash: `hash-${id}` })
const highlight = makeNote({
  bookId: 'reading', type: 'HIGHLIGHT', color: 'pink', locator: 'epubcfi(/6/4!/4/6,/1:0,/1:9)', chapter: 'Two', chapterHref: '',
  text: 'Some text', note: 'From the web', question: '',
}, at)
highlight.record.syncId = 'annotation-web' // the same each time this runs
const file = { asset: { id: 'web-asset-0000001', sha256: 'ab'.repeat(32), sizeBytes: 1234 }, sha: 'c'.repeat(40) }
const cover = { asset: { id: 'web-cover-0000001', sha256: 'cd'.repeat(32), sizeBytes: 99 }, sha: 'd'.repeat(40) }
/** A new book under a fixed id. */
function added(id: string, ...what: Parameters<typeof newBook>): Change {
  const change = newBook(...what)
  if (change.kind === 'book') Object.assign(change, { book: id, record: { ...change.record, syncId: id } })
  return change
}
const details = { title: 'Added on the web', author: 'Ann Author', series: 'Tales', seriesNumber: '2.5', description: 'Two\nlines', tagsCsv: 'one, two' }
const page = (changes: object) => ({ pages: 300, page: 75, startedAt: at - 5000, finishedAt: 0, borrowed: false, returnAt: 0, ...changes })
const printed = { format: 'PHYSICAL', fileHash: 'physical:made-up' }
const saved = newCard({ word: 'susurrus', definition: 'A whispering sound.', sentence: 'The susurrus of leaves.', bookId: 'reading', bookTitle: 'Title of reading' }, at)
saved.record.syncId = 'vocabulary-web'
const changes: Change[] = [
  added('book-web', details, {
    format: 'EPUB', fileHash: file.asset.sha256, fileAsset: { ...file.asset, uploadedAt: at }, coverAsset: { ...cover.asset, uploadedAt: at }, coverAvailableLocally: true,
  }, at, [file, cover]),
  added('printed-web', { ...noDetails, title: 'On paper' }, { ...printed, ...offlineFields(printed, page({ borrowed: true, returnAt: Return }), at) }, at),
  { kind: 'offline', at: at + 1, book: 'printed-web', state: page({ page: 300, borrowed: true, returnAt: Return }) },
  { kind: 'cover', at, book: 'pdf', asset: { ...cover.asset, uploadedAt: at }, blobs: { [assetPath(cover.asset)]: cover.sha } },
  { kind: 'session', at, session: { ...read, syncId: 'session-web', bookSyncId: 'reading', bookFileHash: 'hash-reading', deviceName: 'Web' } },
  { kind: 'position', ...change('reading'), locator: 'epubcfi(/6/20!/4/2/1:0)', fraction: 0.8 },
  { kind: 'status', ...change('paused'), status: 'READING' },
  { kind: 'status', ...change('rated'), status: 'FINISHED' },
  { kind: 'status', ...change('finished'), status: 'DNF' },
  { kind: 'status', ...change('stale-progress'), status: 'FINISHED' },
  { kind: 'status', ...change('stale-progress'), at: at + 1, status: 'READING' },
  { kind: 'annotation', at, record: highlight.record },
  { kind: 'annotation', at, record: { syncId: 'annotation-1', bookSyncId: 'reading', isDeleted: true, updatedAt: at } },
  { kind: 'readNext', at, book: 'pdf', queued: true },
  { kind: 'rating', at, book: 'pdf', rating: 3.5 },
  { kind: 'detail', at, book: 'queued', field: 'title', from: 'Title of queued', to: 'A title from the web' },
  { kind: 'detail', at, book: 'queued', field: 'tagsCsv', from: '', to: 'web, made up' },
  { kind: 'deletion', at, book: 'rated-later-here', deleted: true },
  { kind: 'deletion', at, book: 'deleted', deleted: false },
  { kind: 'shelf', at, shelf: 'shelf-web', name: 'From the web' },
  { kind: 'shelfBook', at, shelf: 'shelf-web', book: 'reading', on: true },
  { kind: 'shelfBook', at, shelf: 'shelf-1', book: 'reading', on: false },
  review(toCards([{ syncId: 'vocabulary-1', word: 'vayana', definition: 'reading', sentence: 'A sentence.', bookSyncId: 'reading', bookTitle: 'Title of reading', createdAt: 1000 }])[0]!, 'easy', at),
  saved,
  countLookup([], 'susurrus', 'Web', at),
  { kind: 'log', at: at + 2, book: 'printed-web', pages: 300, percent: null, moves: false, session: {
    syncId: 'session-log', bookSyncId: 'printed-web', bookFileHash: 'physical:made-up', startedAt: at - 3_600_000, endedAt: at - 1_800_000, durationSeconds: 1800,
    startPage: 40, endPage: 52, deviceName: 'Web',
  } },
]
const fake = new FakeGitHub()
for (const { sha } of [file, cover]) fake.blobs.set(sha, Buffer.from('made up'))
const github = new GitHub({ owner: 'reader', repository: 'library', branch: 'main', token: 'golden-token-not-real' }, await fake.start())
await publish(github, { get: async () => undefined, put: async () => undefined }, changes, 'Web', () => at)
fake.stop()
const published = new URL('published/', folder)
await rm(published, { recursive: true, force: true })
for (const [path, content] of fake.pushed[0]!.files) {
  const file = new URL(path, published)
  await mkdir(new URL('./', file), { recursive: true })
  await writeFile(file, content)
}
