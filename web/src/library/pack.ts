/**
 * Dictionaries as the browser keeps them, whatever they were made from: rows in the order of their words, packed in parts of
 * which a lookup opens only a few. The forms of a word follow LookupForms.kt, so that the phone and the web find the same one.
 */
import { readAtMost, type Bytes } from '../bytes.ts'
import type { PartOfSpeech, Sense } from './dictionary.ts'

/** Why a dictionary was not installed: each is a text in text.dictionary.offline. */
export class DictionaryError extends Error {
  readonly reason: 'failed' | 'refused' | 'archive' | 'incomplete' | 'large'
  constructor(reason: DictionaryError['reason'] = 'refused') {
    super(reason)
    this.reason = reason
  }
}

export const Parts: readonly PartOfSpeech[] = ['noun', 'verb', 'adjective', 'adverb']
/** [part] is a place in Parts, or -1. */
export type Meaning = [part: number, definition: string, ...examples: string[]]
/** A word with its meanings, or another form of it ("went") with the words it can stand for. [shown] is the word as it is written, if that is not the key. */
export type Row = [key: string, found: Meaning[] | string[], shown?: string]

/** What is known of a dictionary that is here. The languages are codes, and null when its file does not say. */
export interface About { name: string; words: number; from: string | null; to: string | null; site: string }
/** Its parts, each under its first word. */
export interface Pack { about: About; parts: Map<string, Bytes> }

/** About what one lookup reads. */
const PartChars = 40_000

/** How a word is found: "Straße" and "STRASSE" stay two, but capitals and the shape of an apostrophe do not matter. */
export const keyOf = (word: string) => word.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase().replace(/[‘’]/g, "'")

export const streamOf = (bytes: Bytes) => new Blob([bytes]).stream() as ReadableStream<Bytes>
const pack = (text: string) => readAtMost(streamOf(new TextEncoder().encode(text)).pipeThrough(new CompressionStream('gzip')), Infinity, () => new Error())
const unpack = async (bytes: Bytes): Promise<Row[]> => JSON.parse(await new Response(streamOf(bytes).pipeThrough(new DecompressionStream('gzip'))).text())

/** [rows] in the order of their keys, which is how IndexedDB compares them: that of sort(). */
export async function packRows(rows: Iterable<Row>): Promise<Map<string, Bytes>> {
  const parts = new Map<string, Bytes>()
  let first = ''
  let inside: string[] = []
  let size = 0
  const finish = async () => {
    if (inside.length) parts.set(first, await pack(`[${inside.join()}]`))
    inside = []
    size = 0
  }
  for (const row of rows) {
    const line = JSON.stringify(row)
    if (!inside.length) first = row[0]
    inside.push(line)
    size += line.length
    if (size >= PartChars) await finish()
  }
  await finish()
  return parts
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
  const word = keyOf(selected)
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

// ---- Looking up ----

/** What is kept where [word] would be: the last part that starts with it or before it. */
export type ReadPart = (word: string) => Promise<{ first: string; packed: Bytes } | null>
export interface Explained { word: string; senses: Sense[] }

/** Null when the dictionary does not have the word. Throws when it cannot be read. [english]: regular English forms lead to their word too. */
export async function lookUpOffline(selected: string, read: ReadPart, english = true): Promise<Explained | null> {
  // The forms of a word are mostly beside each other.
  const seen = new Map<string, Map<string, Row>>()
  const find = async (word: string): Promise<Row | undefined> => {
    const part = await read(word)
    if (!part) return undefined
    if (!seen.has(part.first)) seen.set(part.first, new Map((await unpack(part.packed)).map(row => [row[0], row])))
    return seen.get(part.first)!.get(word)
  }
  const tried = new Set<string>()
  for (const form of lookupForms(selected)) {
    for (const word of [form, ...english ? stems(form) : []]) {
      if (tried.has(word)) continue
      tried.add(word)
      const row = await find(word)
      if (!row) continue
      const own = explained(row)
      if (own) return own
      for (const base of row[1] as string[]) {
        const other = await find(base)
        const found = other && explained(other)
        if (found) return found
      }
    }
  }
  return null
}
const isMeanings = (found: Row[1]): found is Meaning[] => Array.isArray(found[0])
const explained = ([key, found, shown]: Row): Explained | null => isMeanings(found)
  ? { word: shown ?? key, senses: found.map(([part, definition, ...examples]): Sense => ({ part: Parts[part] ?? null, definition, examples })) } : null
