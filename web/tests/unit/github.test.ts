import assert from 'node:assert/strict'
import test, { afterEach, beforeEach } from 'node:test'
import { GitHub, type GitHubProblem, type Repository } from '../../src/sync/github.ts'
import { pull, type Pulled, type SliceCache } from '../../src/sync/pull.ts'
import { assembleSnapshot } from '../../src/sync/snapshot.ts'
import { zipSlice } from '../../src/sync/zip.ts'
import { FakeGitHub } from '../fake-github.ts'

const repository: Repository = { owner: 'reader', repository: 'library', branch: 'main', token: 'golden-token-not-real' }
const manifestPath = 'vayana/snapshot-latest.json'
let fake: FakeGitHub
let api: string
let github: GitHub
beforeEach(async () => {
  fake = new FakeGitHub()
  api = await fake.start()
  github = new GitHub(repository, api)
})
afterEach(() => fake.stop())

function memoryCache(): SliceCache & { texts: Map<string, string> } {
  const texts = new Map<string, string>()
  return { texts, get: async path => texts.get(path), put: async (path, text) => void texts.set(path, text) }
}
const snapshot = ({ manifest, parts }: Pulled) => assembleSnapshot(manifest, parts)
const reason = (expected: GitHubProblem) => (error: unknown) => (error as { reason?: string }).reason === expected
const answerWith = (status: number, headers = {}) => {
  fake.intercept = (_, response) => {
    response.writeHead(status, headers).end('{}')
    return true
  }
}

test('reads the whole library, then an unchanged one costs a single request', async () => {
  const cache = memoryCache()
  const first = (await pull(github, cache))!
  assert.equal(snapshot(first).books.length, 9)
  assert.equal(snapshot(first).annotations.length, 3)
  assert.equal(fake.requests.length, 2 + first.manifest.paths.size)

  fake.requests.length = 0
  assert.equal(await pull(github, cache, first.etag), null)
  assert.deepEqual(fake.requests, ['GET /repos/reader/library/git/ref/heads/main'])
})

test('after a change only the new files are fetched', async () => {
  const cache = memoryCache()
  const first = (await pull(github, cache))!
  const path = 'vayana/snapshot-slices/6000/reading-progress.zip'
  const slices = { ...first.manifest.document.slices as object, readingProgress: path }
  fake.files.set(manifestPath, Buffer.from(JSON.stringify({ ...first.manifest.document, slices })))
  fake.files.set(path, Buffer.from(await zipSlice(JSON.stringify({
    books: [{ fileHash: 'hash-reading', lastLocator: 'epubcfi(/6/10)', lastReadAt: 6000, readingPercent: 0.75 }],
  }))))
  fake.commit = 'b'.repeat(40)
  fake.requests.length = 0
  const second = (await pull(github, cache, first.etag))!
  assert.equal(snapshot(second).books.find(book => book.syncId === 'reading')!.readingPercent, 0.75)
  assert.equal(fake.requests.length, 3)
})

test('a part that cannot be read fails the whole pull', async () => {
  const cache = memoryCache()
  fake.files.set('vayana/snapshot-slices/4000/tombstones.zip', null)
  await assert.rejects(pull(github, cache), reason('missing'))
  fake.files.set('vayana/snapshot-slices/4000/tombstones.zip', Buffer.from('not a zip'))
  await assert.rejects(pull(github, cache), /damaged/)
  assert.equal(cache.texts.has('vayana/snapshot-slices/4000/tombstones.zip'), false)
})

test('a branch that moves during a pull still gives one version', async () => {
  const { commit } = fake
  fake.intercept = request => {
    // Every file must be asked for at the commit the pull began with.
    if (request.url!.includes('/contents/')) assert.ok(request.url!.endsWith(`?ref=${commit}`))
    return false
  }
  assert.equal((await pull(github, memoryCache()))!.commit, commit)
})

test('each kind of failure is told apart', async () => {
  await assert.rejects(new GitHub({ ...repository, token: 'expired' }, api).head(), reason('token'))
  await assert.rejects(new GitHub({ ...repository, repository: 'other' }, api).head(), reason('missing'))
  for (const [status, expected] of [[403, 'forbidden'], [409, 'empty'], [500, 'server'], [502, 'server']] as const) {
    answerWith(status)
    await assert.rejects(github.head(), reason(expected))
  }
  fake.intercept = request => {
    request.socket.destroy()
    return true
  }
  await assert.rejects(github.head(), reason('offline'))
})

test('a rate limit says when to try again', async () => {
  const wait = async () => {
    const error = await github.head().then(() => null, (caught: { reason: string; retryAt: number }) => caught)
    assert.equal(error?.reason, 'rate-limit')
    return Math.round((error!.retryAt - Date.now()) / 1000)
  }
  answerWith(429, { 'retry-after': '30' })
  assert.equal(await wait(), 30)
  answerWith(403, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(Math.round(Date.now() / 1000) + 600) })
  assert.ok(Math.abs(await wait() - 600) <= 1)
  answerWith(429)
  assert.equal(await wait(), 60)
})

test('a file over the limit is refused, whether or not its size is announced', async () => {
  await assert.rejects(github.file(manifestPath, fake.commit, 10), reason('too-large'))
  fake.intercept = (_, response) => {
    response.writeHead(200)
    response.write('x'.repeat(100))
    response.end()
    return true
  }
  await assert.rejects(github.file(manifestPath, fake.commit, 10), reason('too-large'))
})

test('a repository without a library is told apart from one that cannot be found', async () => {
  fake.files.set(manifestPath, null)
  await assert.rejects(pull(github, memoryCache()), reason('empty'))
})

test('device files are listed, and a missing folder has none', async () => {
  assert.deepEqual(await github.names('vayana/snapshots', fake.commit), [])
  fake.devices = ['pixel-9.json']
  assert.deepEqual(await github.names('vayana/snapshots', fake.commit), ['pixel-9.json'])
})

test('a public repository is noticed', async () => {
  assert.deepEqual(await github.access(), { isPublic: false, canWrite: true })
  fake.isPrivate = false
  assert.equal((await github.access()).isPublic, true)
})

test('repository details that could change the address or headers are refused', () => {
  for (const bad of [{ owner: '../x' }, { repository: '..' }, { branch: '../main' }, { branch: 'a//b' }, { token: 'a\nb' }, { token: '' }]) {
    assert.throws(() => new GitHub({ ...repository, ...bad }), reason('setup'), JSON.stringify(bad))
  }
  assert.doesNotThrow(() => new GitHub({ ...repository, branch: 'feature/reader' }))
})
