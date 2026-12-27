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

/** Undefined when there is no such page. */
async function get(address: string, signal: AbortSignal): Promise<any> {
  const response = await fetch(address, {
    credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
  })
  if (response.status === 404) return undefined
  if (!response.ok) throw new Error(`Wikimedia: ${response.status}`)
  return JSON.parse(new TextDecoder().decode(await readAtMost(response.body as ReadableStream<Bytes>, MaxBytes, () => new Error('Wikimedia: too large'))))
}

/** Null when Wiktionary does not have the word. Throws when it cannot be reached. */
export async function lookUp(selected: string, language: string | null, signal: AbortSignal): Promise<Entry | null> {
  const word = selected.replaceAll('’', "'")
  // Titles are case-sensitive: a word from the start of a sentence is usually listed in lower case.
  for (const title of new Set([word, word.toLowerCase()])) {
    const path = encodeURIComponent(title)
    const root = await get(`${Site}/api/rest_v1/page/definition/${path}`, signal)
    const entry = root === undefined ? null : parseEntry(title, root, `${Site}/wiki/${path}`, language ?? 'en')
    if (entry) return entry
  }
  return null
}

// ---- Wikipedia, for names, places and things ----

export interface Article { title: string; paragraphs: string[]; address: string }

/** A few selected words that could be a name, without the signs around them. Null for a passage. */
export function phraseIn(selected: string): string | null {
  const phrase = selected.replace(/\s+/g, ' ').replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{M}\p{N}]+$/gu, '')
  return phrase.length <= 100 && /\p{L}/u.test(phrase) && phrase.split(' ').length <= 6 && !/[.!?;:]\s|[\/<>]/.test(phrase) ? phrase : null
}

export function parseArticle(root: any): Article | null {
  const [title, extract, description] = [root?.title, root?.extract, root?.description].map(value => string(value).trim()) as [string, string, string]
  if (!title || !extract) return null
  const address = string(root.content_urls?.desktop?.page)
  return {
    title, paragraphs: [...description ? [description[0]!.toUpperCase() + description.slice(1)] : [], extract],
    address: /^https:\/\/[a-z-]+\.wikipedia\.org\//.test(address) ? address : '',
  }
}

/** In the Wikipedia of the book's language, then in the English one. Null when neither has it. */
export async function lookUpArticle(selected: string, language: string | null, signal: AbortSignal): Promise<Article | null> {
  const query = selected.replaceAll('’', "'")
  for (const site of new Set([language ?? 'en', 'en'].map(code => `https://${code}.wikipedia.org`))) {
    const article = await articleOn(site, query, signal).catch(error => {
      // Not every language has a Wikipedia. English is still to come.
      if (signal.aborted || site === 'https://en.wikipedia.org') throw error
      return null
    })
    if (article) return article
  }
  return null
}
/** Titles are case-sensitive. A search finds the same words in other capitals, and nothing that is only similar is taken. */
async function articleOn(site: string, query: string, signal: AbortSignal): Promise<Article | null> {
  const summary = (title: string) => get(`${site}/api/rest_v1/page/summary/${encodeURIComponent(title.replaceAll(' ', '_'))}`, signal)
  const root = await summary(query)
  if (root !== undefined) return parseArticle(root)
  const found = await get(`${site}/w/api.php?action=opensearch&format=json&namespace=0&limit=5&origin=*&search=${encodeURIComponent(query)}`, signal)
  const title = list(found?.[1]).map(string).find(one => one !== query && one.toLowerCase() === query.toLowerCase())
  return title ? parseArticle(await summary(title)) : null
}
