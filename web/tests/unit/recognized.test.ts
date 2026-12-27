import assert from 'node:assert/strict'
import test from 'node:test'
import type { Bytes } from '../../src/bytes.ts'
import { passphraseKey } from '../../src/crypto/envelope.ts'
import { recognizedText } from '../../src/library/recognized.ts'
import type { Store } from '../../src/store/db.ts'
import type { Session } from '../../src/sync/connection.ts'
import { GitHubError } from '../../src/sync/github.ts'
import { openZip } from '../../src/sync/zip.ts'
import { javaZip, recognized, recognizedPage } from '../ocr.ts'

const Hash = 'a'.repeat(64)
const Pointer = `vayana/recognized-text/${Hash}.json`
const page = recognizedPage('Hello', 'reader')

async function repository(files: Record<string, Buffer>) {
  const kept = new Map<string, Bytes>()
  const asked: string[] = []
  const state = { files, offline: false }
  const store = {
    file: async (id: string) => kept.get(id), putFile: async (_: string, id: string, bytes: Bytes) => void kept.set(id, bytes),
    removeFiles: async (_: string, ids: Iterable<string>) => { for (const id of ids) kept.delete(id) },
  } as unknown as Store
  const github = { id: 'r', file: async (path: string) => {
    asked.push(path)
    if (state.offline) throw new GitHubError('offline')
    if (!state.files[path]) throw new GitHubError('missing')
    return new Uint8Array(state.files[path]!)
  } }
  const session = { github, passphrase: await passphraseKey('made up') } as unknown as Session
  return { kept, asked, state, read: () => recognizedText(store, session, Hash, 'c') }
}

test('a zip of many files opens, and each is checked when it is read', async () => {
  const zip = new Uint8Array(javaZip({ 'a.json': 'one', 'b.json': 'x'.repeat(5000) }))
  const files = openZip(zip, 5000)
  assert.deepEqual([...files.keys()], ['a.json', 'b.json'])
  assert.equal(new TextDecoder().decode(await files.get('a.json')!()), 'one')
  assert.equal((await files.get('b.json')!()).length, 5000)
  await assert.rejects(openZip(zip, 4999).get('b.json')!())
  const changed = zip.slice()
  changed[37]! ^= 0x55
  await assert.rejects(openZip(changed, 5000).get('a.json')!())
  assert.throws(() => openZip(zip.slice(0, -1), 5000))
})

test('pages are read, and kept for a time without a network', async () => {
  const { pointer, path, envelope } = await recognized(Hash, { 0: page, 4: page }, 'made up')
  const repo = await repository({ [Pointer]: pointer, [path]: envelope })
  const text = (await repo.read())!
  assert.deepEqual([await text(0), await text(1), await text(4)], [page, null, page])
  await repo.read()
  assert.deepEqual(repo.asked, [Pointer, path, Pointer], 'the text itself is only fetched when it changed')
  repo.state.offline = true
  assert.equal(await (await repo.read())!(0), page)
  assert.ok([...repo.kept.values()].every(bytes => !Buffer.from(bytes).includes('Hello')), 'kept encrypted')
  repo.state = Object.assign(repo.state, { offline: false, files: {} })
  assert.equal(await repo.read(), null)
  assert.equal(repo.kept.size, 0)
})

test('a book without recognised text is no error', async () => {
  const repo = await repository({})
  assert.equal(await repo.read(), null)
  repo.state.offline = true
  assert.equal(await repo.read(), null)
})

test('text of another book, or changed on the way, is refused', async () => {
  const other = await recognized('b'.repeat(64), { 0: page }, 'made up')
  const swapped = Buffer.from(other.pointer.toString().replaceAll('b'.repeat(64), Hash))
  const inside = await recognized(Hash, { 0: page }, 'made up', { book: 'b'.repeat(64) })
  const good = await recognized(Hash, { 0: page }, 'made up')
  const large = Buffer.from(good.pointer.toString().replace(/"sizeBytes":\d+/, `"sizeBytes":${33 * 1024 * 1024}`))
  for (const [pointer, { path, envelope }] of [[other.pointer, other], [swapped, other], [inside.pointer, inside], [large, good], [Buffer.from('{}'), good]] as const) {
    const repo = await repository({ [Pointer]: pointer, [path]: envelope })
    await assert.rejects(repo.read())
    assert.equal(repo.kept.size, 0)
  }
})
