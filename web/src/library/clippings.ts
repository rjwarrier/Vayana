/** The "My Clippings.txt" of a Kindle, read as KindleClippingsParser.kt and NotesViewModel.kt do it. */
import type { Change } from '../sync/draft.ts'
import type { Book, Note } from './books.ts'
import { makeNote } from './notes.ts'

interface Entry { title: string; author: string; isNote: boolean; start: number | null; end: number | null; text: string }
export interface Clippings { title: string; author: string; highlights: { text: string; note: string }[]; looseNotes: string[] }

const Location = /(?:location|loc\.|position|posición|emplacement)\s*(\d+)(?:\s*-\s*(\d+))?/i
const NoteLine = /\b(note|notiz|nota)\b/i
const BookmarkLine = /\b(bookmark|lesezeichen|signet|marcador|segnalibro)\b/i
/** What two copies of a passage have in common, whatever their quotation marks and spaces. */
export const matchKey = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')

/** Some ranges are shortened: "1234-56". */
function wholeEnd(start: number, end: number): number {
  if (end >= start) return end
  const whole = Number(String(start).slice(0, -String(end).length) + end)
  return whole >= start ? whole : end
}

function readEntry(lines: string[]): Entry | null {
  const content = lines.slice(lines.findIndex(line => line.trim()))
  const [first = '', second = ''] = content
  const text = content.slice(2).join('\n').trim()
  if (content.length < 2 || !second.trim().startsWith('-') || !text || BookmarkLine.test(second)) return null
  const named = /^(.*)\(([^()]*)\)\s*$/.exec(first.trim().replace(/^\uFEFF/, ''))
  const title = (named?.[1] ?? first).replace(/^\uFEFF/, '').trim()
  if (!title) return null
  const place = Location.exec(second)
  const start = place ? Number(place[1]) : null
  return {
    title, author: named?.[2]!.trim() ?? '', isNote: NoteLine.test(second), text,
    start, end: start !== null && place![2] ? wholeEnd(start, Number(place![2])) : start,
  }
}

const overlaps = (a: Entry, b: Entry) => a.start === null || b.start === null || (a.start <= b.end! && b.start <= a.end!)

export function parseClippings(raw: string): Clippings[] {
  const entries = raw.replace(/\r\n?/g, '\n').split(/^=+\s*$/m).flatMap(part => readEntry(part.split('\n')) ?? [])
  return [...Map.groupBy(entries, ({ title, author }) => `${title}\n${author}`).values()].map(all => {
    const marked = all.filter(({ isNote }) => !isNote)
    const keys = marked.map(({ text }) => matchKey(text))
    // One that was made longer is there twice.
    const highlights = marked.filter((entry, index) => !marked.some((later, at) => at > index && keys[at]!.includes(keys[index]!) && overlaps(entry, later)))
    const notes = new Set(all.filter(({ isNote }) => isNote))
    return {
      title: all[0]!.title, author: all[0]!.author,
      highlights: highlights.map(({ text, start, end }) => {
        const own = start === null ? undefined : [...notes].find(note => note.start !== null && note.start >= start && note.start <= end!)
        if (own) notes.delete(own)
        return { text, note: own?.text ?? '' }
      }),
      looseNotes: [...notes].map(({ text }) => text),
    }
  })
}

export interface Imported { changes: Change[]; duplicates: number; unmatched: number }
/** A title there often has a subtitle or an edition that the one in the library has not. */
const titleKey = (title: String) => matchKey(title.split(':')[0]!.split(' (')[0]!.split(' [')[0]!)

/** The notes to add. The reader finds the place of each by its words. */
export function importClippings(clippings: readonly Clippings[], books: readonly Book[], notes: readonly Note[], now = Date.now()): Imported {
  const byTitle = Map.groupBy(books, ({ title }) => titleKey(title))
  const result: Imported = { changes: [], duplicates: 0, unmatched: 0 }
  const known = new Map<string, Set<string>>()
  for (const { title, highlights, looseNotes } of clippings) {
    const found = byTitle.get(titleKey(title))
    if (found?.length !== 1) {
      result.unmatched++
      continue
    }
    const { id } = found[0]!
    if (!known.has(id)) known.set(id, new Set(notes.filter(({ bookId }) => bookId === id).map(({ text, note }) => matchKey(text || note))))
    for (const { text, note } of [...highlights, ...looseNotes.map(note => ({ text: '', note }))]) {
      const key = matchKey(text || note)
      if (!key || known.get(id)!.has(key)) {
        result.duplicates++
        continue
      }
      known.get(id)!.add(key)
      result.changes.push(makeNote({
        bookId: id, type: text ? 'HIGHLIGHT' : 'NOTE', color: 'yellow', locator: `text:kindle:${crypto.randomUUID()}`, text, note,
        chapter: '', chapterHref: '', question: '',
      }, now))
    }
  }
  return result
}
