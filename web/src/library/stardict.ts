/**
 * Reads StarDict dictionaries, the format of most free ones: a list of words (.idx) with where each article is in a second file
 * (.dict), and a few facts (.ifo). The rules of StarDictPack.kt. An article is only ever shown as text, never as a part of the page.
 */
import type { Bytes } from '../bytes.ts'
import { plainText } from './dictionary.ts'
import { DictionaryError, keyOf, packRows, type About, type Meaning, type Pack, type Row } from './pack.ts'

const MostMeanings = 120
const MostLetters = 2000
const MostArticleBytes = 256 * 1024
const MostWordLetters = 200

const Labels: Record<string, number> = {
  noun: 0, n: 0, substantive: 0, verb: 1, v: 1, vt: 1, vi: 1, adjective: 2, adj: 2, a: 2, adverb: 3, adv: 3,
  ...Object.fromEntries(['also', 'name', 'proper noun', 'conjunction', 'preposition', 'pronoun', 'interjection', 'suffix', 'prefix', 'article', 'determiner',
    'numeral', 'particle', 'phrase', 'abbreviation', 'symbol', 'contraction'].map(name => [name, -1])),
}
/** Tags that start a new line. The others are inside one. */
const Blocks = /<\/?(?:br|p|div|li|ul|ol|dl|dt|dd|tr|table|blockquote|h[1-6]|hr|k|ar|def|sense|entry)\b[^>]*>/gi

/** The plain text in one article. [types] says what its fields are, or each field starts with its own type. */
function textOf(article: Bytes, types: string | null): string[] {
  const lines: string[] = []
  const decoder = new TextDecoder()
  let at = 0
  for (let field = 0; at < article.length && (types === null || field < types.length); field++) {
    const type = types === null ? String.fromCharCode(article[at++]!) : types[field]!
    const last = types !== null && field === types.length - 1
    let end: number
    let next: number
    if (/[A-Z]/.test(type)) { // a picture or a sound, with its size before it
      if (!last && at + 4 > article.length) break
      end = last ? article.length : at + 4 + new DataView(article.buffer, article.byteOffset + at, 4).getUint32(0)
      next = end
    } else {
      end = article.indexOf(0, at)
      if (end < 0) end = article.length
      next = end + 1
    }
    const text = () => decoder.decode(article.subarray(at, end))
    if (type === 'm' || type === 'l' || type === 'n') lines.push(...text().split('\n'))
    else if (/[ghxkw]/.test(type)) lines.push(...(type === 'h' ? text().replace(/\s+/g, ' ') : text()).replace(Blocks, '\n').split('\n').map(plainText))
    at = next
  }
  return lines.map(line => line.trim()).filter(Boolean)
}

/** The meanings in an article: a line each, under the part of speech that a line before them names. */
export function readArticle(word: string, article: Bytes, types: string | null): { shown: string; meanings: Meaning[] } {
  let shown = word
  let part = -1
  const meanings: Meaning[] = []
  const lines = textOf(article, types)
  const listed = lines.some(line => line.startsWith('• '))
  for (const line of lines) {
    const label = line.toLowerCase().replace(/\.$/, '')
    if (Object.hasOwn(Labels, label)) {
      part = Labels[label]!
      continue
    }
    if (listed && /^[A-Z][A-Z .]*$/.test(line)) { // "IDM", a kind of word that has no name here
      part = -1
      continue
    }
    const base = /^(.+) → (.+)$/.exec(line) // "went → go"
    if (!meanings.length && base && keyOf(base[1]!) === keyOf(shown)) shown = base[2]!
    else if (!/^\/.*\/$/.test(line) && meanings.length < MostMeanings) { // not how it sounds
      const definition = line.replace(/^[•*\-–]\s+/, '').slice(0, MostLetters)
      if (definition) meanings.push([part, definition])
    }
  }
  // Many begin with the word itself. Alone it is the meaning: "table" in French is "table".
  if (meanings.length > 1 && keyOf(meanings[0]![1]) === keyOf(word)) meanings.shift()
  return { shown, meanings }
}

/** "eng" and "en-GB" to "en". */
function languageIn(value: string | undefined): string | null {
  try {
    return value ? new Intl.Locale(value.trim()).language : null
  } catch {
    return null
  }
}

export function readFacts(ifo: string): { about: About; types: string | null; wide: boolean } {
  if (!ifo.replace(/^\ufeff/, '').startsWith("StarDict's dict ifo file")) throw new DictionaryError()
  const facts = new Map(ifo.split(/\r?\n/).flatMap((line): [string, string][] => {
    const at = line.indexOf('=')
    return at > 0 ? [[line.slice(0, at).trim().toLowerCase(), line.slice(at + 1).trim()]] : []
  }))
  const [from, to] = (facts.get('lang') ?? '').split('-') // as KOReader writes it
  const site = facts.get('website') ?? ''
  return {
    about: {
      name: plainText(facts.get('bookname') ?? '').slice(0, 120) || 'StarDict', words: 0, from: languageIn(from), to: languageIn(to),
      site: URL.canParse(site) && /^https?:$/.test(new URL(site).protocol) ? site : '',
    },
    types: facts.get('sametypesequence') || null, wide: facts.get('idxoffsetbits') === '64',
  }
}

/** The words in an index, each with the [numbers] after it, of [bytes] each. */
function* entriesOf(index: Bytes, sizes: readonly (4 | 8)[]): Generator<[word: string, ...numbers: number[]]> {
  const decoder = new TextDecoder()
  const view = new DataView(index.buffer, index.byteOffset, index.byteLength)
  const after = sizes.reduce<number>((sum, size) => sum + size, 0)
  for (let at = 0; at < index.length;) {
    const end = index.indexOf(0, at)
    if (end < 0 || end + 1 + after > index.length) throw new DictionaryError()
    let place = end + 1
    const numbers = sizes.map(size => {
      const value = size === 8 ? Number(view.getBigUint64(place)) : view.getUint32(place)
      place += size
      return value
    })
    yield [decoder.decode(index.subarray(at, end)), ...numbers]
    at = place
  }
}

/** [synonyms]: the .syn file, with other forms of the words. */
export async function readStarDict(ifo: Bytes, index: Bytes, articles: Bytes, synonyms: Bytes | null): Promise<Pack> {
  const { about, types, wide } = readFacts(new TextDecoder().decode(ifo))
  const places = new Map<string, [word: string, at: number, size: number][]>()
  const names: string[] = []
  for (const [word, at, size] of entriesOf(index, [wide ? 8 : 4, 4])) {
    const key = keyOf(word)
    names.push(key)
    if (!key || key.length > MostWordLetters || size! < 1 || size! > MostArticleBytes || at! + size! > articles.length) continue
    const same = places.get(key)
    if (same) same.push([word, at!, size!])
    else places.set(key, [[word, at!, size!]])
  }
  const forms = new Map<string, string[]>()
  for (const [form, number] of synonyms ? entriesOf(synonyms, [4]) : []) {
    const key = keyOf(form)
    const base = names[number!]
    if (!key || key.length > MostWordLetters || !base || places.has(key) || !places.has(base)) continue
    const bases = forms.get(key)
    if (!bases) forms.set(key, [base])
    else if (!bases.includes(base)) bases.push(base)
  }

  function* rows(): Generator<Row> {
    for (const key of [...places.keys(), ...forms.keys()].sort()) {
      const own = places.get(key)
      if (!own) {
        yield [key, forms.get(key)!]
        continue
      }
      // "polish" before "Polish".
      const read = own.sort(([one], [other]) => Number(one !== key) - Number(other !== key))
        .map(([word, at, size]) => readArticle(word, articles.subarray(at, at + size) as Bytes, types)).filter(({ meanings }) => meanings.length)
      if (!read.length) continue
      about.words += read.length
      const seen = new Set<string>()
      const meanings = read.flatMap(one => one.meanings).filter(([part, definition]) => {
        const same = `${part} ${definition}`
        return !seen.has(same) && seen.add(same)
      })
      yield read[0]!.shown === key ? [key, meanings] : [key, meanings, read[0]!.shown]
    }
  }
  const parts = await packRows(rows())
  if (!about.words) throw new DictionaryError()
  return { about, parts }
}
