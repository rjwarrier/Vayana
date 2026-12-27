import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import test from 'node:test'
import { text } from '../../src/text.ts'
import { translations } from '../../scripts/import-translations.ts'

test('the translations are what Android says in the same words', async () => {
  const folder = new URL('../../src/translations/', import.meta.url)
  const expected = await translations() // Also checks that each text is still the same here and there.
  assert.deepEqual((await readdir(folder)).sort(), [...expected.keys()].map(code => `${code}.json`).sort())
  for (const [code, json] of expected) {
    assert.equal((await readFile(new URL(`${code}.json`, folder), 'utf8')).replaceAll('\r\n', '\n'), json, `${code}: run node scripts/import-translations.ts`)
    for (const [path, value] of Object.entries(JSON.parse(json) as Record<string, string>)) {
      const english = path.split('.').reduce<any>((part, key) => part[key], text)
      const gaps = (words: string) => (words.match(/%\d?\$?[sd]|\\/g) ?? []).sort() // other languages have another order
      assert.ok(value.trim(), `${code} ${path}`)
      assert.deepEqual(gaps(value), gaps(english), `${code} ${path}`)
    }
  }
})
