import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import test from 'node:test'
import { translations } from '../../scripts/import-translations.ts'

test('the translations are what Android says in the same words', async () => {
  const folder = new URL('../../src/translations/', import.meta.url)
  const expected = await translations() // Also checks that each text is still the same here and there.
  assert.deepEqual((await readdir(folder)).sort(), [...expected.keys()].map(code => `${code}.json`).sort())
  for (const [code, json] of expected) {
    assert.equal((await readFile(new URL(`${code}.json`, folder), 'utf8')).replaceAll('\r\n', '\n'), json, `${code}: run node scripts/import-translations.ts`)
    for (const [path, value] of Object.entries(JSON.parse(json) as Record<string, string>)) assert.ok(value.trim() && !/%\d?\$?[sd]|\\/.test(value), `${code} ${path}`)
  }
})
