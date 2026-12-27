import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { encryptEnvelope, passphraseKey, SetupFileAad } from '../../src/crypto/envelope.ts'
import { checkDeviceName, deviceFile, readSetupFile } from '../../src/sync/connection.ts'

const key = await passphraseKey('golden-passphrase-\u263a')
const reason = (expected: string) => (error: unknown) => (error as { reason?: string }).reason === expected
const setupFile = async (document: unknown) =>
  new Blob([await encryptEnvelope(new TextEncoder().encode(JSON.stringify(document)), key, SetupFileAad)])
const settings = {
  'sync.github_owner': 'reader ', 'sync.github_repository': 'library', 'sync.github_branch': 'books', 'sync.github_token': 'abc',
}

test('reads a setup file written by Android', async () => {
  const file = new Blob([await readFile(new URL('../golden/library/setup.json.enc.bin', import.meta.url))])
  assert.deepEqual(await readSetupFile(file, key),
    { owner: 'reader', repository: 'library', branch: 'main', token: 'golden-token-not-real' })
  await assert.rejects(readSetupFile(file, await passphraseKey('wrong')), reason('setupPassphrase'))
})

test('setup files that cannot be used say why', async () => {
  const format = 'vayana.github-sync-settings'
  assert.deepEqual(await readSetupFile(await setupFile({ format, formatVersion: 1, settings }), key),
    { owner: 'reader', repository: 'library', branch: 'books', token: 'abc' })
  await assert.rejects(readSetupFile(new Blob(['a holiday photo']), key), reason('notSetupFile'))
  await assert.rejects(readSetupFile(new Blob([new Uint8Array(70_000)]), key), reason('notSetupFile'))
  await assert.rejects(readSetupFile(await setupFile({ format: 'other', formatVersion: 1, settings }), key), reason('notSetupFile'))
  await assert.rejects(readSetupFile(await setupFile({ format, formatVersion: 2, settings }), key), reason('newerSetupFile'))
  for (const missing of Object.keys(settings).filter(name => !name.endsWith('branch'))) {
    await assert.rejects(readSetupFile(await setupFile({ format, formatVersion: 1, settings: { ...settings, [missing]: '' } }), key),
      reason('incompleteSetupFile'), missing)
  }
})

test('device names follow the rules of Android and the Kindle', () => {
  assert.equal(checkDeviceName('  Web  on\tlaptop '), 'Web on laptop')
  for (const bad of ['', '   ', 'a\u0007b', 'x'.repeat(121), '\u0d35'.repeat(41)]) {
    assert.throws(() => checkDeviceName(bad), reason('deviceName'))
  }
  assert.equal(deviceFile('Pixel 9'), 'pixel-9.json')
  assert.equal(deviceFile(' (Boox) Palma! '), 'boox-palma.json')
  assert.equal(deviceFile('\u0d35\u0d3e\u0d2f\u0d28'), null)
})
