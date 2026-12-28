/** Reads Open English WordNet, with the rules of WordNetDictionary.kt, so that the phone and the web explain a word the same way. */
import type { Bytes } from '../bytes.ts'
import { DictionaryError, packRows, type Meaning, type Pack, type Row } from './pack.ts'

export const WordNetName = 'Open English WordNet'
export const WordNetSite = 'https://en-word.net'

/** In the order of Parts. */
const Names = ['noun', 'verb', 'adj', 'adv']

/** The definition and the examples in one line of a data file. */
function readMeaning(line: string, part: number): Meaning | null {
  const bar = line.indexOf('|')
  if (bar < 0) return null
  const gloss = line.slice(bar + 1).trim()
  const definition = gloss.split('; "')[0]!.trim().replace(/;+$/, '')
  return definition ? [part, definition, ...[...gloss.matchAll(/"([^"]+)"/g)].map(match => match[1]!)] : null
}

/** Reads WordNet's own files, by their names. Throws a DictionaryError when they are something else. */
export async function readWordNet(files: ReadonlyMap<string, () => Promise<Bytes>>): Promise<Pack> {
  const refused = () => new DictionaryError()
  const read = async (name: string) => {
    const file = files.get(name)
    if (!file) throw refused()
    return file()
  }
  const text = new TextDecoder()
  const found = new Map<string, Meaning[]>()
  const forms = new Map<string, string[]>()
  for (const [part, name] of Names.entries()) {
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

  const sorted = [...rows.keys()].sort().flatMap((word): Row[] => rows.get(word)!.length ? [[word, rows.get(word)!]] : [])
  return { about: { name: WordNetName, words: found.size, from: 'en', to: 'en', site: WordNetSite }, parts: await packRows(sorted) }
}
