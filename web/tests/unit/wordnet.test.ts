import assert from 'node:assert/strict'
import test from 'node:test'
import type { Bytes } from '../../src/bytes.ts'
import { DictionaryError, lookupForms, lookUpOffline, readWordNet, stems, type ReadPart, type WordNet } from '../../src/library/wordnet.ts'
import { zip } from '../browser/books.ts'
import { wordNet } from '../wordnet.ts'

const zipped = (files: Record<string, string>) => new Uint8Array(zip(files)) as Bytes
/** As IndexedDB finds it: the last key that is not after the word. */
const reader = ({ parts }: WordNet): ReadPart => async word => {
  const first = [...parts.keys()].filter(key => key <= word).sort().at(-1)
  return first === undefined ? null : { first, packed: parts.get(first)! }
}
const open = async (...made: Parameters<typeof wordNet>) => {
  const dictionary = await readWordNet(zipped(wordNet(...made)))
  return { dictionary, look: (word: string) => lookUpOffline(word, reader(dictionary)) }
}

// The cases of WordNetDictionaryTest.kt.
test('a word has its meanings, with examples, by part of speech', async () => {
  const { look } = await open([
    ['verb', ['police'], 'maintain the security of'],
    ['noun', ['policeman', 'police_officer'], 'a member of a police force; "the policeman arrived"; "ask a policeman"'],
    ['noun', ['police'], 'the force of policemen and officers'], ['noun', ['cafe'], 'a small café'],
  ])
  assert.deepEqual(await look('Policeman'), {
    word: 'policeman', address: 'https://en-word.net',
    senses: [{ part: 'noun', definition: 'a member of a police force', examples: ['the policeman arrived', 'ask a policeman'] }],
  })
  assert.deepEqual((await look('police'))!.senses.map(({ part }) => part), ['noun', 'verb'])
  assert.equal((await look('café'))!.senses[0]!.definition, 'a small café')
  assert.equal(await look('zebra'), null)
  assert.equal(await look('aardvark'), null, 'before the first word')
})

test('forms of a word lead to the word', async () => {
  const { look } = await open([
    ['noun', ['policeman'], 'x'], ['verb', ['go'], 'x'], ['verb', ['stop'], 'x'], ['verb', ['study'], 'x'], ['noun', ['found'], 'food and lodging'], ['verb', ['find'], 'x'],
    ['verb', ['lend'], 'x'], ['adj', ['happy'], 'x'], ['noun', ['archaeology'], 'x'], ['adj', ['constructor'], 'x'],
  ], { noun: 'policemen policeman\n', verb: 'went go\nfound find\ngone vanish go\n' })
  for (const [form, word] of Object.entries({
    policemen: 'policeman', went: 'go', gone: 'go', 'Found,': 'found', stopping: 'stop', studied: 'study', lendeth: 'lend', happiest: 'happy',
    'policeman’s': 'policeman', archæology: 'archaeology', constructor: 'constructor',
  })) assert.equal((await look(form.replace(',', '')))?.word, word, form)
  assert.equal(await look('toString'), null)
  assert.equal(await look('__proto__'), null)
})

test('the spellings that are tried', () => {
  assert.deepEqual(lookupForms('Can’t'), ["can't", 'can', 'ca'])
  assert.deepEqual(lookupForms('didst'), ['didst', 'do'])
  assert.deepEqual(lookupForms('artist'), ['artist'])
  assert.deepEqual(lookupForms('abbé'), ['abbé', 'abbe'])
  assert.deepEqual(lookupForms('വായന'), ['വായന'])
  assert.deepEqual(stems('churches'), ['church', 'church', 'churche', 'churche'])
  assert.deepEqual([stems('is'), stems('grass'), stems('making')], [[], [], ['mak', 'make']])
})

test('every word is found in a large dictionary, and names of several words are left out', async () => {
  const words = Array.from({ length: 5000 }, (_, index) => `w${index.toString(26).replace(/\d/g, digit => 'qrstuvwxyz'[Number(digit)]!)}`)
  const { dictionary, look } = await open([...words.map((word): ['noun', string[], string] => ['noun', [word], `the word ${word}, ${'which is long '.repeat(5)}`]), ['noun', ['hot_dog'], 'x']])
  assert.equal(dictionary.words, new Set(words).size)
  assert.ok(dictionary.parts.size > 5 && dictionary.parts.size < 50, String(dictionary.parts.size))
  for (const word of words.filter((_, index) => index % 97 === 0)) assert.match((await look(word))!.senses[0]!.definition, new RegExp(`^the word ${word},`))
})

test('another file is refused', async () => {
  const files = wordNet([['noun', ['word'], 'x']])
  const { 'data.verb': _, ...missing } = files
  const damaged = zipped(files)
  damaged[60]! ^= 0x55
  for (const bytes of [zipped(missing), zipped({ 'book.txt': 'x' }), new Uint8Array(3), zipped(wordNet([])), damaged]) await assert.rejects(readWordNet(bytes), DictionaryError)
  assert.equal((await readWordNet(zipped(Object.fromEntries(Object.entries(files).map(([name, text]) => [`oewn2025/${name}`, text]))))).words, 1, 'in a folder')
})
