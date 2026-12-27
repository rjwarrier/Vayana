/**
 * Looking a word up in English Wiktionary, which explains words of every language in English. The rules of
 * WikimediaDictionary.kt and WikimediaParser.kt. The word leaves the browser, so nothing here runs unless the user
 * switched it on.
 */
import { readAtMost, type Bytes } from '../bytes.ts'

export const Site = 'https://en.wiktionary.org'
const Key = 'vayana.wiktionary'
const MaxBytes = 1024 * 1024
const MaxSenses = 6

export const lookupAllowed = () => localStorage.getItem(Key) === 'on'
export function allowLookup(on: boolean): void {
  if (on) localStorage.setItem(Key, 'on')
  else localStorage.removeItem(Key)
}

export type PartOfSpeech = 'noun' | 'verb' | 'adjective' | 'adverb'
export interface Sense { part: PartOfSpeech | null; definition: string; examples: string[] }
export interface Entry { word: string; senses: Sense[]; address: string }

/** The one word that is selected, without the signs around it. Null for anything longer. */
export function wordIn(selected: string): string | null {
  const word = selected.trim().replace(/^[“”‘’'".,;:!?()[\]]+|[“”‘’'".,;:!?()[\]]+$/g, '')
  return word.length <= 120 && /^[\p{L}\p{M}]+(?:['’-][\p{L}\p{M}]+)*$/u.test(word) ? word : null
}

/** "ml" for ml-IN. Null for anything that is not a plain language code. */
export const languageOf = (value: string | null | undefined): string | null =>
  /^[a-z]{2,3}$/.exec((value ?? '').trim().toLowerCase().split(/[-_]/)[0]!)?.[0] ?? null

const Entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }
/** Only ever shown as text, never as a part of the page. */
export const plainText = (html: string) => html.replace(/<[^>]*>/g, '').replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (whole, name: string) => {
  if (!name.startsWith('#')) return Entities[name] ?? whole
  const code = /^#x/i.test(name) ? parseInt(name.slice(2), 16) : Number(name.slice(1))
  return code <= 0x10ffff ? String.fromCodePoint(code) : whole
}).replace(/\s+/g, ' ').trim()

const list = (value: unknown): any[] => Array.isArray(value) ? value.filter(item => item !== null && item !== undefined) : []
const string = (value: unknown) => typeof value === 'string' ? value : ''
const Parts = ['noun', 'verb', 'adjective', 'adverb']

/** The meanings in the language of the book, else those in English, else all, each with its language. */
export function parseEntry(word: string, root: any, address: string, language = 'en'): Entry | null {
  const own = [language, 'en'].map(key => list(root?.[key])).find(usages => usages.length > 0)
  const usages = own ? own.map(usage => ({ usage, from: '' }))
    : Object.values(root ?? {}).flatMap(list).map(usage => ({ usage, from: string(usage.language) }))
  const senses = usages.flatMap(({ usage, from }) => list(usage.definitions).flatMap((item): Sense[] => {
    const definition = plainText(string(item.definition))
    if (!definition) return []
    const part = string(usage.partOfSpeech).toLowerCase()
    const examples = [...list(item.parsedExamples).map(example => string(example.example)), ...list(item.examples).map(string)].map(plainText)
    return [{
      part: Parts.includes(part) ? part as PartOfSpeech : null, definition: from ? `(${from}) ${definition}` : definition,
      examples: [...new Set(examples.filter(Boolean))],
    }]
  }))
  // Symbols and abbreviations come first there. The meanings of the word itself lead here.
  const sorted = [...senses.filter(({ part }) => part), ...senses.filter(({ part }) => !part)].slice(0, MaxSenses)
  return sorted.length ? { word, senses: sorted, address } : null
}

/** Null when Wiktionary does not have the word. Throws when it cannot be reached. */
export async function lookUp(selected: string, language: string | null, signal: AbortSignal): Promise<Entry | null> {
  const word = selected.replaceAll('’', "'")
  // Titles are case-sensitive: a word from the start of a sentence is usually listed in lower case.
  for (const title of new Set([word, word.toLowerCase()])) {
    const path = encodeURIComponent(title)
    const response = await fetch(`${Site}/api/rest_v1/page/definition/${path}`, {
      credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
    })
    if (response.status === 404) continue
    if (!response.ok) throw new Error(`Wiktionary: ${response.status}`)
    const bytes = await readAtMost(response.body as ReadableStream<Bytes>, MaxBytes, () => new Error('Wiktionary: too large'))
    const entry = parseEntry(title, JSON.parse(new TextDecoder().decode(bytes)), `${Site}/wiki/${path}`, language ?? 'en')
    if (entry) return entry
  }
  return null
}
