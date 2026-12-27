/**
 * Searching everything: books, notes, and the text of the books that are in this browser. The text of a book is taken
 * out of its file when it is first searched and only kept in memory, so nothing of it is stored without encryption.
 */
import type { Bytes } from '../bytes.ts'
import { openZip } from '../sync/zip.ts'
import type { Book, LibraryView, Note } from './books.ts'
import { packagePath } from './details.ts'

export interface Chapter { title: string; /** In the file of the book. */ path: string; text: string }
export interface Passage { book: Book; chapter: string; path: string; before: string; match: string; after: string; /** In all of the book. */ count: number }

/** "river boat" in quotation marks is one phrase, as on Android. Other words can be anywhere. */
export function queryParts(query: string): string[] {
  return [...query.toLowerCase().matchAll(/["“”]([^"“”]+)["“”]|[^\s"“”]+/g)].map(([whole, phrase]) => (phrase ?? whole).trim()).filter(Boolean)
}
const hasAll = (parts: readonly string[], ...fields: string[]) => {
  const all = fields.join('\n').toLowerCase()
  return parts.every(part => all.includes(part))
}

export function findBooks({ books, shelves }: LibraryView, parts: readonly string[]): Book[] {
  if (!parts.length) return []
  const names = new Map<Book, string>()
  for (const { name, books } of shelves) for (const book of books) names.set(book, `${names.get(book) ?? ''}\n${name}`)
  return books.filter(book => hasAll(parts, book.title, book.author, book.series, book.tags.join('\n'), book.description, names.get(book) ?? ''))
}
export const findNotes = ({ notes }: LibraryView, parts: readonly string[]): Note[] => !parts.length ? [] :
  notes.filter(note => !note.popular && hasAll(parts, note.text, note.note, note.chapter)).sort((a, b) => b.updatedAt - a.updatedAt)

const Around = 90
const PerBook = 3
/** The places with the first part of the query, in chapters that have all of it. */
export function findPassages(book: Book, chapters: readonly Chapter[], parts: readonly string[]): Passage[] {
  const [first] = parts
  if (!first) return []
  const found: Omit<Passage, 'count'>[] = []
  let count = 0
  for (const { title, path, text } of chapters) {
    const lower = text.toLowerCase()
    // Some letters become two in lower case. Then the places would be off.
    const searched = lower.length === text.length ? lower : text
    if (!parts.every(part => lower.includes(part))) continue
    for (let at = searched.indexOf(first); at >= 0; at = searched.indexOf(first, at + first.length)) {
      count++
      if (found.length < PerBook) found.push({
        book, chapter: title, path, before: text.slice(Math.max(at - Around, 0), at), match: text.slice(at, at + first.length), after: text.slice(at + first.length, at + first.length + Around),
      })
    }
  }
  return found.map(passage => ({ ...passage, count }))
}

const MaxChapterBytes = 16 * 1024 * 1024
const Breaks = 'p,div,br,li,h1,h2,h3,h4,h5,h6,tr,blockquote,section,dd,dt'

/** The chapters of an EPUB in their order. Parsing them neither runs nor loads anything. */
export async function epubText(bytes: Bytes): Promise<Chapter[]> {
  const files = openZip(bytes, MaxChapterBytes)
  const parse = async (path: string, type: DOMParserSupportedType) => new DOMParser().parseFromString(new TextDecoder().decode(await files.get(path)!()), type)
  const path = packagePath(await parse('META-INF/container.xml', 'application/xml'))!
  const root = await parse(path, 'application/xml')
  const folder = path.slice(0, path.lastIndexOf('/') + 1)
  const items = new Map([...root.getElementsByTagNameNS('*', 'item')].map(item => [item.getAttribute('id'), item.getAttribute('href')]))
  const chapters: Chapter[] = []
  for (const ref of root.getElementsByTagNameNS('*', 'itemref')) {
    const href = items.get(ref.getAttribute('idref'))
    const address = href && decodeURIComponent(new URL(href, `https://book/${folder}`).pathname.slice(1))
    if (!address || !files.has(address)) continue
    const page = await parse(address, 'text/html')
    page.querySelectorAll('script,style').forEach(element => element.remove())
    page.querySelectorAll(Breaks).forEach(element => element.append(' '))
    const text = (page.body.textContent ?? '').replace(/\s+/g, ' ').trim()
    if (text) chapters.push({ title: page.querySelector('h1,h2,h3')?.textContent?.replace(/\s+/g, ' ').trim().slice(0, 120) ?? '', path: address, text })
  }
  return chapters
}
