import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import type { Bytes } from '../../src/bytes.ts'
import {
  assetPath, decryptAsset, decryptEnvelope, encryptAsset, encryptEnvelope, passphraseKey, SetupFileAad,
} from '../../src/crypto/envelope.ts'

const library = new URL('../golden/library/', import.meta.url)
const read = async (path: string): Promise<Bytes> => new Uint8Array(await readFile(new URL(path, library)))
const key = await passphraseKey('golden-passphrase-\u263a')
const reason = (expected: string) => (error: unknown) => (error as { reason?: string }).reason === expected

test('a book and a setup file encrypted by Android open here', async () => {
  const { books } = JSON.parse(new TextDecoder().decode(await read('expected.json')))
  const asset = books.find((book: { syncId: string }) => book.syncId === 'reading').fileAsset
  const book = await decryptAsset(await read(assetPath(asset)), asset, key)
  assert.equal(new TextDecoder().decode(book), 'A sample book file. '.repeat(500))

  const setup = await decryptEnvelope(await read('setup.json.enc.bin'), key, SetupFileAad)
  assert.equal(JSON.parse(new TextDecoder().decode(setup)).settings['sync.github_owner'], 'reader')
})

test('what is encrypted here opens again, and no two files share a salt or nonce', async () => {
  const text: Bytes = new TextEncoder().encode('A book')
  const first = await encryptAsset(text, key)
  const second = await encryptAsset(text, key)
  assert.deepEqual(await decryptAsset(first.envelope, first.asset, key), text)
  assert.notDeepEqual(first.envelope.slice(9, 25), second.envelope.slice(9, 25))
  assert.notDeepEqual(first.envelope.slice(25, 37), second.envelope.slice(25, 37))
})

test('changed, shortened, swapped and oversized files are refused', async () => {
  const text: Bytes = new TextEncoder().encode('x'.repeat(100))
  const { envelope, asset } = await encryptAsset(text, key)
  for (const at of [10, 30, 40, envelope.length - 1]) {
    const changed = envelope.slice()
    changed[at]! ^= 1
    await assert.rejects(decryptAsset(changed, asset, key), reason('locked'))
  }
  await assert.rejects(decryptAsset(envelope.slice(0, -1), asset, key), reason('locked'))
  await assert.rejects(decryptAsset(envelope, { ...asset, id: 'another-asset-id-1' }, key), reason('locked'))
  await assert.rejects(decryptAsset(envelope, asset, await passphraseKey('wrong')), reason('locked'))
  await assert.rejects(decryptAsset(envelope.slice(0, 53), asset, key), reason('unsupported'))
  await assert.rejects(decryptEnvelope(envelope, key, '', 99), reason('unsupported'))
  const newer = envelope.slice()
  newer[8] = 2
  await assert.rejects(decryptAsset(newer, asset, key), reason('unsupported'))
})

test('a file that opens but is not the one described is refused', async () => {
  const wrong = { id: 'a'.repeat(32), sha256: '0'.repeat(64), sizeBytes: 6 }
  const envelope = await encryptEnvelope(
    new TextEncoder().encode('A book'), key, `vayana.asset.v1:${wrong.id}:${wrong.sha256}:6`)
  await assert.rejects(decryptAsset(envelope, wrong, key), reason('corrupt'))
})

test('an asset reference cannot point outside the asset folder', () => {
  const good = { id: 'abcdefghijklmnop', sha256: 'a'.repeat(64), sizeBytes: 1 }
  assert.equal(assetPath(good), 'vayana/assets/ab/cd/abcdefghijklmnop.bin')
  for (const bad of [{ id: '../../../../secret' }, { sha256: 'z'.repeat(64) }, { sizeBytes: 0 }, { sizeBytes: 2 ** 40 }]) {
    assert.throws(() => assetPath({ ...good, ...bad }), reason('unsupported'))
  }
})

test('an empty passphrase is refused', () => assert.rejects(passphraseKey(''), reason('locked')))
