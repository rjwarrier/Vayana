/**
 * Open English WordNet, kept in this browser: English words are looked up without a network, and none leaves it.
 * The rules of WordNetDictionary.kt and LookupForms.kt, so that the phone and the web explain a word the same way.
 */
import { readAtMost, type Bytes } from '../bytes.ts'
import { openZip } from '../sync/zip.ts'
import type { Entry, PartOfSpeech, Sense } from './dictionary.ts'

export const WordNetSite = 'https://en-word.net'
/** Where `npm run dictionary` puts it for the build. */
export const WordNetFile = 'dictionary/english-wordnet-2025.zip'
export const WordNetBytes = 9_616_299
/** The site's own copy, or one the user chose. Also a later edition fits. */
export const MostZipBytes = 40 * 1024 * 1024
const MostFileBytes = 64 * 1024 * 1024
/** About what one lookup reads. */
const PartChars = 40_000

export class DictionaryError extends Error {}

const Parts: [file: string, part: PartOfSpeech][] = [['noun', 'noun'], ['verb', 'verb'], ['adj', 'adjective'], ['adv', 'adverb']]
type Meaning = [part: number, definition: string, ...examples: string[]]
/** A word with its meanings, or an irregular form ("went") with the words it can stand for. */
type Row = [word: string, found: Meaning[] | string[]]

/** What the browser keeps: some words after each other, packed, under the first of them. */
export interface WordNet { words: number; parts: Map<string, Bytes> }

const streamOf = (bytes: Bytes) => new Blob([bytes]).stream() as ReadableStream<Bytes>
const pack = (text: string) => readAtMost(streamOf(new TextEncoder().encode(text)).pipeThrough(new CompressionStream('gzip')), Infinity, () => new Error())
const unpack = async (bytes: Bytes): Promise<Row[]> => JSON.parse(await new Response(streamOf(bytes).pipeThrough(new DecompressionStream('gzip'))).text())

/** The definition and the examples in one line of a data file. */
function readMeaning(line: string, part: number): Meaning | null {
  const bar = line.indexOf('|')
  if (bar < 0) return null
  const gloss = line.slice(bar + 1).trim()
  const definition = gloss.split('; "')[0]!.trim().replace(/;+$/, '')
  return definition ? [part, definition, ...[...gloss.matchAll(/"([^"]+)"/g)].map(match => match[1]!)] : null
}

/** Reads WordNet's own files out of the zip. Throws a DictionaryError when it is something else. */
export async function readWordNet(zip: Bytes): Promise<WordNet> {
  const refused = () => new DictionaryError()
  let files: Map<string, () => Promise<Bytes>>
  try {
    files = new Map([...openZip(zip, MostFileBytes)].map(([name, read]) => [name.split('/').at(-1)!, read]))
  } catch {
    throw refused()
  }
  const read = async (name: string) => {
    const file = files.get(name)
    if (!file) throw refused()
    return file().catch(() => { throw refused() })
  }
  const text = new TextDecoder()
  const found = new Map<string, Meaning[]>()
  const forms = new Map<string, string[]>()
  for (const [part, [name]] of Parts.entries()) {
    const data = await read(`data.${name}`)
    for (const line of text.decode(await read(`index.${name}`)).split('\n')) {
      // The licence at the top is indented. A lookup is for one word, so names of several are left out.
      const fields = line.trimEnd().split(/\s+/)
      const word = fields[0]!
      if (!word || word.includes('_') || fields.length < 7) continue
      const meanings = found.get(word) ?? []
      for (const field of fields.slice(6 + Number(fields[3]))) {
        const at = Number(field)
        if (!(at >= 0 && at < data.length)) continue
        const end = data.indexOf(10, at)
        const meaning = readMeaning(text.decode(data.subarray(at, end < 0 ? data.length : end)), part)
        if (meaning && !meanings.some(([, definition]) => definition === meaning[1])) meanings.push(meaning)
      }
      if (meanings.length) found.set(word, meanings)
    }
    if (files.has(`${name}.exc`)) {
      for (const line of text.decode(await read(`${name}.exc`)).split('\n')) {
        const [form, ...words] = line.trim().split(/\s+/)
        if (form && words.length) forms.set(form, [...new Set([...forms.get(form) ?? [], ...words])])
      }
    }
  }
  if (!found.size) throw refused()
  const rows = new Map<string, Row[1]>(found)
  for (const [form, words] of forms) if (!found.has(form)) rows.set(form, words.filter(word => found.has(word)))

  const parts = new Map<string, Bytes>()
  let first = ''
  let inside: string[] = []
  let size = 0
  const finish = async () => {
    if (inside.length) parts.set(first, await pack(`[${inside.join()}]`))
    inside = []
    size = 0
  }
  // The order in which IndexedDB compares keys.
  for (const word of [...rows.keys()].sort()) {
    if (!rows.get(word)!.length) continue
    const row = JSON.stringify([word, rows.get(word)])
    if (!inside.length) first = word
    inside.push(row)
    size += row.length
    if (size >= PartChars) await finish()
  }
  await finish()
  return { words: found.size, parts }
}

// ---- The forms of a word ----

/** "é" to "e", "æ" to "ae": the dictionary often has the plain spelling only. */
const fold = (word: string) => word.replaceAll('æ', 'ae').replaceAll('œ', 'oe').normalize('NFD').replace(/(\p{Script=Latin})\p{Mn}+/gu, '$1').normalize('NFC')

const Endings = ["n't", "'ll", "'re", "'ve", "'d", "'m"]
const Short: Record<string, string> = {
  "can't": 'can', cannot: 'can', "won't": 'will', "shan't": 'shall', "ain't": 'be', "o'er": 'over', "e'er": 'ever', "ne'er": 'never', "e'en": 'even',
}
const Old: Record<string, string> = {
  hast: 'have', hath: 'have', hadst: 'have', art: 'be', wast: 'be', wert: 'be', dost: 'do', doth: 'do', didst: 'do', canst: 'can', couldst: 'could',
  wouldst: 'would', shouldst: 'should', shalt: 'shall', wilt: 'will', mayst: 'may', mightst: 'might',
}
const own = (words: Record<string, string>, word: string) => Object.hasOwn(words, word) ? words[word]! : null

/** "canst" to "can", "lendeth" to "lend" and "lende". */
function old(word: string): string[] {
  const known = own(Old, word)
  if (known) return [known]
  if (word.length > 5 && /e(th|st)$/.test(word)) return [word.slice(0, -3), word.slice(0, -2)]
  return word.length > 4 && /(?<![ia])st$/.test(word) ? [word.slice(0, -2)] : []
}

/** The spellings worth trying for a word in a book, the most literal first. */
export function lookupForms(selected: string): string[] {
  const word = selected.trim().toLowerCase().replace(/[‘’]/g, "'")
  const bare = word.endsWith("'s") ? word.slice(0, -2) : word.endsWith("s'") ? word.slice(0, -1) : word
  const ending = Endings.find(one => bare.endsWith(one) && bare.length > one.length)
  return [...new Set([word, bare, own(Short, bare), ending && bare.slice(0, -ending.length), ...old(bare)]
    .flatMap(form => form ? [form, fold(form)] : []))]
}

/** Regular English forms back to the word they come from. The dictionary decides which of them is one. */
export function stems(word: string): string[] {
  const found: string[] = []
  const { length } = word
  const ends = (ending: string, longer: number) => length > longer && word.endsWith(ending)
  const cut = (letters: number, instead = '') => void found.push(word.slice(0, length - letters) + instead)
  /** "stopping" to "stop". */
  const single = (letters: number) => {
    const stem = word.slice(0, length - letters)
    if (stem.length > 2 && stem.at(-1) === stem.at(-2)) found.push(stem.slice(0, -1))
  }
  if (ends('ies', 4) || ends('ied', 4)) cut(3, 'y')
  for (const ending of ['ses', 'xes', 'zes', 'ches', 'shes']) if (ends(ending, ending.length + 1)) cut(2)
  if (ends('men', 4)) cut(3, 'man')
  if (ends('es', 3)) cut(2), cut(1)
  if (ends('s', 2) && !word.endsWith('ss')) cut(1)
  if (ends('ing', 5)) cut(3), cut(3, 'e'), single(3)
  if (ends('ed', 4)) cut(2), cut(1), single(2)
  if (ends('ier', 4)) cut(3, 'y')
  if (ends('er', 4)) cut(2), cut(1)
  if (ends('iest', 5)) cut(4, 'y')
  if (ends('est', 5)) cut(3), cut(2)
  return found
}

/** What is kept where [word] would be: the last part that starts with it or before it. */
export type ReadPart = (word: string) => Promise<{ first: string; packed: Bytes } | null>

/** Null when the dictionary does not have the word. Throws when it cannot be read. */
export async function lookUpOffline(selected: string, read: ReadPart): Promise<Entry | null> {
  // The forms of a word are mostly beside each other.
  const seen = new Map<string, Map<string, Row[1]>>()
  const find = async (word: string): Promise<Row[1] | undefined> => {
    const part = await read(word)
    if (!part) return undefined
    if (!seen.has(part.first)) seen.set(part.first, new Map(await unpack(part.packed)))
    return seen.get(part.first)!.get(word)
  }
  const tried = new Set<string>()
  for (const form of lookupForms(selected)) {
    for (const word of [form, ...stems(form)]) {
      if (tried.has(word)) continue
      tried.add(word)
      const found = await find(word)
      if (!found) continue
      if (isMeanings(found)) return entryOf(word, found)
      for (const base of found) {
        const meanings = await find(base)
        if (meanings && isMeanings(meanings)) return entryOf(base, meanings)
      }
    }
  }
  return null
}
const isMeanings = (found: Row[1]): found is Meaning[] => Array.isArray(found[0])
const entryOf = (word: string, meanings: Meaning[]): Entry => ({
  word, address: WordNetSite, senses: meanings.map(([part, definition, ...examples]): Sense => ({ part: Parts[part]![1], definition, examples })),
})
