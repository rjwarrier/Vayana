import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import type { ServerResponse } from 'node:http'
import test, { afterEach, beforeEach } from 'node:test'
import { applyChanges, Draft, type Change } from '../../src/sync/draft.ts'
import { GitHub } from '../../src/sync/github.ts'
import { publish } from '../../src/sync/publish.ts'
import { pull, type Pulled } from '../../src/sync/pull.ts'
import { assembleSnapshot, type JsonRecord } from '../../src/sync/snapshot.ts'
import { FakeGitHub } from '../fake-github.ts'
import { kindle, withoutNulls } from '../kindle.ts'

const Manifest = 'vayana/snapshot-latest.json'
const Now = 10_000_000
const golden = readFileSync(new URL(`../golden/library/${Manifest}`, import.meta.url), 'utf8')
let fake: FakeGitHub
let github: GitHub
let cache: Map<string, string>
beforeEach(async () => {
  fake = new FakeGitHub()
  github = new GitHub({ owner: 'reader', repository: 'library', branch: 'main', token: 'golden-token-not-real' }, await fake.start())
  cache = new Map()
})
afterEach(() => fake.stop())

const store = { get: async (path: string) => cache.get(path), put: async (path: string, text: string) => void cache.set(path, text) }
const send = (...changes: Change[]) => publish(github, store, changes, 'Web', () => Now)
const read = async () => (await pull(github, { get: async () => undefined, put: async () => undefined }))!
const book = ({ manifest, parts }: Pulled, id = 'reading') => assembleSnapshot(manifest, parts).books.find(({ syncId }) => syncId === id)!
const turn = (at: number, changes: object = {}): Change =>
  ({ kind: 'position', at, book: 'reading', hash: 'hash-reading', locator: `epubcfi(/6/${at})`, fraction: 0.625, ...changes })
const session = (seconds: number, startedAt = 5_000_000): Change => ({
  kind: 'session', at: startedAt + seconds * 1000, session: {
    syncId: 'session-web', bookSyncId: 'reading', bookFileHash: 'hash-reading', startedAt, endedAt: startedAt + seconds * 1000,
    durationSeconds: seconds, activeIntervals: `${startedAt}:${startedAt + seconds * 1000}`, deviceName: 'Web',
  },
})
const writes = () => fake.requests.filter(request => !request.startsWith('GET'))
/** Another device publishes a position of its own. */
function kindleTurns(at: number): void {
  const manifest = JSON.parse(fake.files.get(Manifest)?.toString() ?? golden)
  const path = `vayana/snapshot-slices/${at}/reading-progress.json`
  manifest.slices.readingProgress = path
  const books = [{ syncId: 'reading', fileHash: 'hash-reading', lastLocator: 'kindle', readingPercent: 0.9, lastReadAt: at, updatedAt: at }]
  fake.push('kindle', new Map([[path, JSON.stringify({ books })], [Manifest, JSON.stringify(manifest)]]))
}

test('a position and the time read arrive in one commit, and nothing else changes', async () => {
  const before = await read()
  const result = await send(turn(9_000_000), session(600))
  const after = await read()
  assert.deepEqual(assembleSnapshot(after.manifest, after.parts), assembleSnapshot(result.manifest, result.parts))
  assert.equal(after.commit, result.commit)
  assert.equal(fake.pushed.length, 1)
  assert.deepEqual([...fake.pushed[0]!.files.keys()].sort(), [
    Manifest, `vayana/snapshot-slices/${Now}/reading-progress.json`, `vayana/snapshot-slices/${Now}/reading-sessions.json`])
  const { lastLocator, readingPercent, lastReadAt, totalReadingSeconds, startedReadingAt } = book(after)
  assert.deepEqual([lastLocator, readingPercent, lastReadAt, totalReadingSeconds, startedReadingAt], ['epubcfi(/6/9000000)', 0.625, 9_000_000, 660, 1000])
  const others = (pulled: Pulled) => assembleSnapshot(pulled.manifest, pulled.parts).books.filter(({ syncId }) => syncId !== 'reading')
  assert.deepEqual(others(after), others(before))
  assert.deepEqual([after.manifest.document.deviceLabel, after.manifest.document.exportedAt, after.manifest.document.appBuild], ['Web', Now, undefined])
  assert.deepEqual(after.manifest.document.settings, before.manifest.document.settings)
})

test('sending the same twice makes no second commit', async () => {
  await send(turn(9_000_000), session(600))
  await send(turn(9_000_000), session(600))
  assert.equal(fake.pushed.length, 1)
})

for (const races of [1, 3]) {
  test(`the branch moved ${races} times while sending`, async () => {
    let left = races
    fake.intercept = request => {
      if (request.method === 'POST' && request.url!.endsWith('/git/commits') && left-- > 0) kindleTurns(3000 - left)
      return false
    }
    const sending = send(turn(9_000_000))
    if (races === 3) {
      await assert.rejects(sending, { reason: 'busy' })
      fake.intercept = () => false
      await send(turn(9_000_000))
    } else await sending
    assert.equal(book(await read()).lastReadAt, 9_000_000)
    assert.equal(fake.pushed.filter(({ message }) => message === 'Sync Web').length, 1)
  })
}

const cut = (response: ServerResponse) => response.destroy()
test('no answer, although the branch moved: it is not sent twice', async () => {
  let once = true
  fake.intercept = (request, response) => {
    if (request.method === 'PATCH' && once) {
      once = false
      response.writeHead = (() => response) as never // the change is made, the answer never comes
      response.end = (() => cut(response)) as never
    }
    return false
  }
  await send(turn(9_000_000))
  assert.equal(fake.pushed.length, 1)
  assert.equal(book(await read()).lastReadAt, 9_000_000)
})

test('no answer, and the branch did not move: it is sent again', async () => {
  let once = true
  fake.intercept = (request, response) => {
    if (request.method !== 'PATCH' || !once) return false
    once = false
    cut(response)
    return true
  }
  await send(turn(9_000_000))
  assert.equal(fake.pushed.length, 1)
})

test('a token that is revoked midway, or may only read, changes nothing', async () => {
  const before = fake.commit
  fake.intercept = (request, response) => {
    if (!request.url!.endsWith('/git/commits')) return false
    response.writeHead(401).end('{}')
    return true
  }
  await assert.rejects(send(turn(9_000_000)), { reason: 'token' })
  fake.intercept = () => false
  fake.canWrite = false
  await assert.rejects(send(turn(9_000_000)), { reason: 'read-only' })
  assert.equal(fake.commit, before)
})

test('an older position never takes the place of a newer one', async () => {
  kindleTurns(9_500_000)
  await send(turn(9_000_000))
  assert.deepEqual(writes(), [])
  assert.equal(book(await read()).lastLocator, 'kindle')
})

test('nothing is sent while another device is hours ahead', async () => {
  kindleTurns(Now + 3_600_000)
  await assert.rejects(send(turn(Now + 3_600_001)), { reason: 'clock' })
  assert.deepEqual(writes(), [])
})

test('changes for a book that is gone or has another file are dropped', async () => {
  await send(turn(9_000_000, { book: 'none' }), turn(9_000_000, { hash: 'other' }), turn(9_000_000, { book: 'deleted' }))
  assert.deepEqual(writes(), [])
})

test('a change for a duplicate that was joined goes to the book itself', async () => {
  await send(turn(9_000_000, { book: 'reading-copy' }))
  assert.equal(book(await read()).lastReadAt, 9_000_000)
})

// ---- The patches by themselves ----

const Books: JsonRecord = {
  syncId: 'a', fileHash: 'h', title: 'A', updatedAt: 100, createdAt: 1, odd: { kept: true },
}
function draftOf(book: JsonRecord, entries: JsonRecord[] = [], more: Record<string, JsonRecord> = {}): Draft {
  const manifest = { document: { sliceVersion: 2 }, paths: new Map() }
  return new Draft(manifest, new Map(Object.entries({
    books: { books: [book, { syncId: 'z', fileHash: 'zz' }] }, readingProgress: { books: entries }, readingSessions: { readingSessions: [] }, ...more,
  })), 10_000)
}
const position = (at: number, fraction = 0.5): Change => ({ kind: 'position', at, book: 'a', hash: 'h', locator: 'epubcfi(/6/8)', fraction })
const bookStates: JsonRecord[] = []
for (const lastReadAt of [undefined, 50, 150]) for (const readingDisposition of [undefined, 'READING', 'PAUSED'])
  for (const dispositionUpdatedAt of [undefined, 60, 160]) for (const finishedReadingAt of [undefined, 120])
    for (const readNextAddedAt of [undefined, 70]) for (const readingPercent of [0, 0.4, 1]) {
      bookStates.push(JSON.parse(JSON.stringify({
        ...Books, lastReadAt, readingDisposition, dispositionUpdatedAt, finishedReadingAt, startedReadingAt: finishedReadingAt && 90,
        readNextAddedAt, readNextUpdatedAt: readNextAddedAt, readingPercent, lastLocator: 'epubcfi(/6/2)', totalReadingSeconds: 10,
      })))
    }

test('positions are written as the Kindle writes them', () => {
  const call = kindle({ P: 'protocol.lua' })
  const entry = { syncId: 'a', fileHash: 'h', rating: 3, ratingUpdatedAt: 20, extra: 1 }
  for (const state of bookStates) {
    const draft = draftOf(state, [{ syncId: 'z', fileHash: 'zz', lastReadAt: 9 }, entry])
    const fresh = draft.book('a', 'h')!
    applyChanges(draft, [position(200)])
    const theirs = call('P.progressDocument', { books: [{ syncId: 'z', fileHash: 'zz', lastReadAt: 9 }, entry] }, fresh, 'epubcfi(/6/8)', 0.5, 200) as { books: JsonRecord[] }
    assert.deepEqual(withoutNulls(draft.list('readingProgress')), theirs.books, JSON.stringify(state))
  }
})

test('sessions are joined as the Kindle joins them', () => {
  const call = kindle({ T: 'readingtime.lua' })
  const record = (syncId: string, startedAt: number, seconds: number, changes: object = {}): JsonRecord => ({
    syncId, bookSyncId: 'a', bookFileHash: 'h', startedAt, endedAt: startedAt + seconds * 1000, durationSeconds: seconds, deviceName: 'Web', ...changes })
  const graves = [{ syncId: 'gone', entityType: 'reading_session', deletedAt: 5 }, { syncId: 'reset:a', entityType: 'reading_progress_reset', deletedAt: 500 }]
  const old = [record('s', 1000, 60), record('other', 2000, 5)]
  for (const next of [record('s', 1000, 90), record('s', 1000, 30), record('s', 1001, 90), record('new', 3000, 7), record('gone', 3000, 7),
    record('early', 400, 7), record('b', 3000, 7, { bookSyncId: 'none' }), record('b', 3000, 7, { bookFileHash: 'other' })]) {
    const draft = draftOf(Books, [], { readingSessions: { readingSessions: old }, tombstones: { tombstones: graves } })
    applyChanges(draft, [{ kind: 'session', at: 1, session: next }])
    const theirs = call('T.merge', { readingSessions: old }, [next], { tombstones: graves }, [Books]) as { readingSessions: JsonRecord[] }
    assert.deepEqual(draft.list('readingSessions'), theirs.readingSessions, JSON.stringify(next))
  }
})

const statuses = ['READING', 'PAUSED', 'DNF', 'NOT_READING', 'FINISHED'] as const
const shown = (draft: Draft) => assembleSnapshot(draft.manifest, draft.result()).books[0]!

test('a chosen status is what every device shows', () => {
  for (const state of bookStates) for (const status of statuses) {
    const draft = draftOf(state)
    applyChanges(draft, [{ kind: 'status', at: 200, book: 'a', hash: 'h', status }])
    const now = shown(draft)
    const about = `${status} ${JSON.stringify(state)}`
    assert.equal(now.readingDisposition, status === 'FINISHED' ? 'ACTIVE' : status, about)
    if (status === 'FINISHED') assert.deepEqual([now.readingPercent, now.finishedReadingAt], [1, state.finishedReadingAt ?? 200], about)
    else if (status === 'READING') {
      assert.deepEqual([now.readingPercent, now.finishedReadingAt, now.readNextAddedAt], [state.readingPercent === 1 ? 0 : state.readingPercent, undefined, undefined], about)
      assert.equal(now.lastLocator, state.readingPercent === 1 ? undefined : state.lastLocator, about)
    } else assert.deepEqual([now.readingPercent, now.finishedReadingAt], [state.readingPercent, state.finishedReadingAt], about)
  }
})

test('every change can be applied twice, and leaves unknown fields and other records alone', () => {
  const changes: Change[][] = [[position(200)], [position(200, 1), { kind: 'session', at: 9, session: {
    syncId: 's', bookSyncId: 'a', bookFileHash: 'h', startedAt: 1000, endedAt: 501_000, durationSeconds: 500 } }],
    ...statuses.map((status): Change[] => [{ kind: 'status', at: 200, book: 'a', hash: 'h', status }]),
    [{ kind: 'status', at: 190, book: 'a', hash: 'h', status: 'READING' }, position(200)]]
  for (const state of bookStates) for (const change of changes) {
    const once = draftOf(state)
    const before = structuredClone([...once.result()])
    applyChanges(once, change)
    const twice = new Draft(once.manifest, once.result(), 10_000)
    applyChanges(twice, change)
    assert.equal(twice.touched.size, 0, JSON.stringify([state, change]))
    assert.deepEqual(once.list('books'), [state, { syncId: 'z', fileHash: 'zz' }])
    assert.deepEqual(before[0], ['books', { books: [state, { syncId: 'z', fileHash: 'zz' }] }])
    assert.deepEqual(shown(once).odd, { kept: true })
  }
})

test('a book is finished by its last page once it was read for five minutes', () => {
  const finish = (seconds: number, fraction: number, state: JsonRecord = Books) => {
    const draft = draftOf(state)
    applyChanges(draft, [position(700_000, fraction), { kind: 'session', at: 9, session: {
      syncId: 's', bookSyncId: 'a', bookFileHash: 'h', startedAt: 1000, endedAt: 1000 + seconds * 1000, durationSeconds: seconds } }])
    return [shown(draft).startedReadingAt, shown(draft).finishedReadingAt]
  }
  assert.deepEqual(finish(299, 1), [undefined, undefined])
  assert.deepEqual(finish(300, 0.97), [1000, undefined])
  assert.deepEqual(finish(300, 0.98), [1000, 700_000])
  const again = { ...Books, readingDisposition: 'READING', dispositionUpdatedAt: 500, startedReadingAt: 500 }
  assert.deepEqual(finish(300, 0.99, again), [500, undefined])
  assert.deepEqual(finish(300, 1, again), [500, 700_000])
})
