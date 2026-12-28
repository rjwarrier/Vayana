import assert from 'node:assert/strict'
import test from 'node:test'
import { gzipSync } from 'node:zlib'
import type { Bytes } from '../../src/bytes.ts'
import { isFor, Offers, readDictionaries } from '../../src/library/dictionaries.ts'
import { DictionaryError, lookUpOffline } from '../../src/library/pack.ts'
import { readArticle, readFacts } from '../../src/library/stardict.ts'
import { zip } from '../browser/books.ts'
import { reader } from '../packs.ts'
import { starDict, tar, tarGz } from '../stardict.ts'

const bytes = (data: Uint8Array) => new Uint8Array(data) as Bytes
const chosen = (files: Record<string, Uint8Array>) => new Map(Object.entries(files).map(([name, data]) => [name, bytes(data)]))
const one = async (files: Record<string, Uint8Array>) => {
  const [pack] = await readDictionaries(chosen(files))
  return { pack: pack!, look: (word: string, english = true) => lookUpOffline(word, reader(pack!), english) }
}
const olam = starDict('English-Malayalam (Olam)', [
  ['go', 'VERB\n• പോകുക\n\nALSO\n• പോക്ക്'], ['house', 'NOUN\n• വീട്\n• ഭവനം\n\nVERB\n• പാർപ്പിക്കുക'], ['hot dog', '• ഹോട്ട് ഡോഗ്'], ['Polish', '• പോളിഷ് ഭാഷ'],
  ['polish', 'VERB\n• മിനുക്കുക'], ['went', 'went → go\n\nVERB\n• പോകുക'],
])

test('a dictionary of Vayana’s own is read from its archive', async () => {
  const { pack, look } = await one({ 'english-malayalam.tar.gz': tarGz({ ...olam, 'NOTICE.txt': Buffer.from('x'), 'vayana-font.ttf': Buffer.alloc(700, 1) }) })
  assert.deepEqual(pack.about, { name: 'English-Malayalam (Olam)', words: 6, from: 'en', to: 'ml', site: '' })
  assert.deepEqual(await look('Houses'), { word: 'house', senses: [
    { part: 'noun', definition: 'വീട്', examples: [] }, { part: 'noun', definition: 'ഭവനം', examples: [] }, { part: 'verb', definition: 'പാർപ്പിക്കുക', examples: [] },
  ] })
  assert.deepEqual((await look('went'))!.word, 'go')
  assert.deepEqual((await look('go'))!.senses.map(({ part }) => part), ['verb', null])
  assert.equal((await look('Hot  dog'))!.senses[0]!.definition, 'ഹോട്ട് ഡോഗ്')
  assert.deepEqual((await look('polish'))!.senses.map(({ definition }) => definition), ['മിനുക്കുക', 'പോളിഷ് ഭാഷ'], 'both spellings, the plain one first')
  assert.equal(await look('zebra'), null)
})

test('it can be packed in several ways, or not at all', async () => {
  const packed = { 'd.ifo': olam['d.ifo']!, 'd.idx.gz': gzipSync(olam['d.idx']!), 'd.dict.dz': gzipSync(olam['d.dict']!) }
  const commented = Buffer.concat([zip({ 'a/d.ifo': olam['d.ifo']!, 'a/d.idx': olam['d.idx']!, 'a/d.dict': olam['d.dict']! } as any), Buffer.from('made by another program')])
  for (const files of [olam, packed, { 'x.tar': tar(olam) }, { 'x.tar.gz': tarGz(packed) }, { 'x.zip': commented }, { 'x.tgz': gzipSync(tar({ ...olam }, './')) }]) {
    assert.equal((await (await one(files)).look('house'))!.senses.length, 3, Object.keys(files).join())
  }
  const other = Object.fromEntries(Object.entries(starDict('Second', [['x', 'y']])).map(([name, data]) => [`e${name.slice(1)}`, data]))
  assert.deepEqual((await readDictionaries(chosen({ 'both.tar': tar({ ...olam, ...other }) }))).map(({ about }) => about.name), ['English-Malayalam (Olam)', 'Second'])
})

test('what is no dictionary is refused, with what to do about it', async () => {
  const { 'd.dict': _, ...missing } = olam
  const reason = (expected: string) => (error: unknown) => error instanceof DictionaryError && error.reason === expected
  for (const [files, expected] of [
    [missing, 'incomplete'], [{ 'd.idx': olam['d.idx']! }, 'incomplete'], [{ 'x.tar.gz': tarGz(missing) }, 'incomplete'],
    [{ 'x.tar.xz': Buffer.from([0xfd, 0x37, 0x7a, 0x58, 0x5a, 0]) }, 'archive'], [{ 'x.tar.bz2': Buffer.from('BZh91AY') }, 'archive'], [{ 'x.7z': Buffer.from([0x37, 0x7a, 0xbc, 0xaf]) }, 'archive'],
    [{ 'book.txt': Buffer.from('Hello') }, 'refused'], [{ 'empty': Buffer.alloc(0) }, 'refused'], [{ 'x.tar.gz': tarGz(olam).subarray(0, 100) }, 'refused'],
    [{ ...olam, 'd.idx': olam['d.idx']!.subarray(0, -3) }, 'refused'], [{ ...olam, 'd.ifo': Buffer.from('bookname=x') }, 'refused'], [{ ...olam, 'd.dict': Buffer.alloc(0) }, 'refused'],
  ] as [Record<string, Uint8Array>, string][]) await assert.rejects(readDictionaries(chosen(files)), reason(expected), `${Object.keys(files)} ${expected}`)
})

test('articles of other programs become plain meanings', () => {
  const read = (word: string, article: string, types: string | null) => readArticle(word, bytes(Buffer.from(article)), types).meanings
  assert.deepEqual(read('chat', '<k>chat</k>\n<i>noun</i><br><div>cat <b onclick="x">tom</b></div><script>alert(1)</script>&amp; more', 'h'), [[0, 'cat tom'], [0, 'alert(1)& more']])
  assert.deepEqual(read('a fly on the wall', 'IDM\n• one\nNOUN\n• two', 'm'), [[-1, 'one'], [0, 'two']])
  assert.equal(readArticle('mices', bytes(Buffer.from('mices → mice\n\nmice → mouse\n• x')), 'm').shown, 'mouse')
  assert.deepEqual(read('cat', '/kæt/\0n.\n- a small animal\nv\n* to vomit', 'tm'), [[0, 'a small animal'], [1, 'to vomit']], 'how it sounds is left out')
  assert.deepEqual(read('x', 'mfirst\0tsound\0msecond\0', null), [[-1, 'first'], [-1, 'second']])
  const picture = Buffer.concat([Buffer.from('P'), Buffer.from([0, 0, 0, 3]), Buffer.from('abc'), Buffer.from('mtext\0')])
  assert.deepEqual(readArticle('x', bytes(picture), null).meanings, [[-1, 'text']])
  assert.deepEqual(read('table', 'table', 'm'), [[-1, 'table']], 'the same word in another language')
  assert.deepEqual(read('constructor', 'toString', 'm'), [[-1, 'toString']])
})

test('other forms lead to their word, and the languages count', async () => {
  const { pack, look } = await one(starDict('Français <b>x</b>', [['être', 'to be'], ['étés', 'summers']], 'sametypesequence=m\nlang=fra-eng\nwebsite=javascript:alert(1)', [['suis', 0], ['étés', 0], ['lost', 9]]))
  assert.deepEqual(pack.about, { name: 'Français x', words: 2, from: 'fr', to: 'en', site: '' })
  assert.equal((await look('Suis', false))!.word, 'être')
  assert.equal((await look('étés', false))!.senses[0]!.definition, 'summers')
  assert.equal(await look('lost', false), null)
  assert.deepEqual([isFor(pack.about, 'fr'), isFor(pack.about, 'en'), isFor({ ...pack.about, from: null }, 'en')], [true, false, true])
  assert.equal(readFacts("StarDict's dict ifo file\r\nbookname=x\r\nidxoffsetbits=64\r\nwebsite=https://x.org/a\r\nlang=??\r\n").wide, true)
})

test('the offers are different dictionaries with a language each', () => {
  assert.equal(new Set(Offers.map(({ name }) => name)).size, Offers.length)
  for (const { file, to, bytes, credit, site } of Offers) assert.ok(/^english-[a-z\d-]+\.(?:zip|tar\.gz)$/.test(file) && /^[a-z]{2}$/.test(to) && bytes > 4e5 && credit && site.startsWith('https://'), file)
})
