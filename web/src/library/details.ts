/**
 * What a book file says about itself. The rules of EpubParser.kt, PdfInfoReader.kt and BookFileMetadata.kt, so that a
 * book gets the same title wherever it is added. tests/golden/details.json holds both sides to it.
 */
import type { Bytes } from '../bytes.ts'

export interface FileDetails {
  title: string
  author: string
  series: string
  seriesNumber: string
  description: string
  tagsCsv: string
}
export const noDetails: FileDetails = { title: '', author: '', series: '', seriesNumber: '', description: '', tagsCsv: '' }

/** "The_Art-of Reading.pdf" is "The Art-of Reading". Empty when nothing is left of the name. */
export const titleFromFileName = (name: string) => name.replace(/\.[^.]*$/, '').replaceAll('_', ' ').replace(/\s+/g, ' ').trim()

const elements = (xml: Document, name: string) => [...xml.getElementsByTagNameNS('*', name)]

/** Where the package document of an EPUB is, from its META-INF/container.xml. */
export const packagePath = (container: Document) =>
  elements(container, 'rootfile').map(file => file.getAttribute('full-path')).find(path => path !== null) ?? null

/** Reads a package document. [cover] is the address of the cover as it is written there. */
export function epubDetails(xml: Document): { details: FileDetails; cover: string | null } {
  const texts = (name: string) => elements(xml, name).map(({ textContent }) => (textContent ?? '').trim()).filter(Boolean)
  let [series, seriesNumber, coverId] = ['', '', '']
  const collections = new Map<string, { name?: string; type?: string; position?: string }>()
  for (const meta of elements(xml, 'meta')) {
    const content = (meta.getAttribute('content') ?? '').trim()
    switch (meta.getAttribute('name')) {
      case 'cover': coverId = content; break
      case 'calibre:series': series = content; break
      case 'calibre:series_index': seriesNumber = content; break
    }
    const property = meta.getAttribute('property')
    const refined = meta.getAttribute('refines')?.replace(/^#/, '')
    for (const value of [content, (meta.textContent ?? '').trim()].filter(Boolean)) {
      const set = (id: string | undefined, changes: object) => id !== undefined && collections.set(id, { ...collections.get(id), ...changes })
      if (property === 'belongs-to-collection') set(meta.getAttribute('id') ?? `collection:${collections.size + 1}`, { name: value })
      else if (property === 'collection-type') set(refined, { type: value })
      else if (property === 'group-position') set(refined, { position: value })
    }
  }
  if (!series) {
    const all = [...collections.values()]
    const collection = all.find(({ type }) => type === 'series') ?? all[0]
    series = collection?.name ?? ''
    seriesNumber ||= collection?.position ?? ''
  }
  const items = elements(xml, 'item')
  const cover = items.find(item => item.getAttribute('properties')?.split(' ').includes('cover-image')) ??
    items.find(item => coverId && item.getAttribute('id') === coverId)
  const tags = new Set(texts('subject').flatMap(subject => subject.split(/[,;]/)).map(tag => tag.trim()).filter(Boolean))
  return {
    details: {
      title: texts('title')[0] ?? '', author: texts('creator')[0] ?? '', series, seriesNumber,
      description: texts('description')[0] ?? '', tagsCsv: [...tags].join(','),
    },
    cover: cover?.getAttribute('href') ?? null,
  }
}

// ---- PDF ----

const HeadBytes = 256 * 1024
const TailBytes = 1024 * 1024
const MaxField = 300
const PlaceholderTitles = ['untitled', 'untitled document', 'document', 'title', 'no title', 'unknown', 'none']
const PlaceholderAuthors = ['administrator', 'admin', 'user', 'owner', 'unknown', 'author', 'none']

/** One character for each byte. The browser's own "latin1" is another code, windows-1252. */
export function latin1(bytes: Uint8Array): string {
  let text = ''
  for (let at = 0; at < bytes.length; at += 8192) text += String.fromCharCode(...bytes.subarray(at, at + 8192))
  return text
}

/** The title and author of a PDF. Only its start and end are looked at: that is where programs put them. */
export const pdfDetails = (bytes: Bytes) => pdfInfo(bytes.length <= HeadBytes + TailBytes
  ? latin1(bytes) : `${latin1(bytes.subarray(0, HeadBytes))}\n${latin1(bytes.subarray(-TailBytes))}`)

export function pdfInfo(text: string): { title: string; author: string } {
  const none = { title: '', author: '' }
  // The last one is the current one when a PDF was changed by adding to it.
  const from = Math.max(text.lastIndexOf('trailer'), text.lastIndexOf('/XRef'), 0)
  const find = (where: string) => [...where.matchAll(/\/Info\s+(\d+)\s+(\d+)\s+R/g)].at(-1)
  const info = find(text.slice(from)) ?? find(text)
  if (!info || text.includes('/Encrypt', from)) return none
  const object = [...text.matchAll(new RegExp(`(?<![0-9])${info[1]}\\s+${info[2]}\\s+obj\\b`, 'g'))].at(-1)
  const start = object ? text.indexOf('<<', object.index) : -1
  if (start < 0) return none
  const end = text.indexOf('endobj', start)
  const dictionary = text.slice(start, end < 0 ? undefined : end)
  return { title: cleanTitle(pdfField(dictionary, 'Title')), author: cleanAuthor(pdfField(dictionary, 'Author')) }
}

const unless = (words: string[], value: string) => words.includes(value.toLowerCase()) ? '' : value
/** Word processors put their own name for the document in the title, and many programs a placeholder. */
export const cleanTitle = (title: string) => unless(PlaceholderTitles, title
  .replace(/^\s*Microsoft\s+(Word|PowerPoint|Excel)\s+-\s+/i, '')
  .replace(/\.(docx?|pdf|rtf|odt|pages|txt|indd|qxd|pptx?|xlsx?)\s*$/i, '').trim())
export const cleanAuthor = (author: string) => unless(PlaceholderAuthors, author.trim())

function pdfField(dictionary: string, name: string): string {
  const key = new RegExp(`/${name}(?![A-Za-z0-9])\\s*`).exec(dictionary)
  if (!key) return ''
  const start = key.index + key[0].length
  const raw = dictionary[start] === '(' ? literal(dictionary, start + 1) : dictionary[start] === '<' ? hex(dictionary, start + 1) : ''
  const value = decode(raw).replace(/\s+/g, ' ').trim()
  return value.length > MaxField || /\p{Cc}/u.test(value) ? '' : value
}

const Escapes: Record<string, string> = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', '\n': '', '\r': '', '\r\n': '' }

function literal(text: string, from: number): string {
  let out = ''
  let depth = 1
  for (const [part, escaped] of text.slice(from).matchAll(/\\(\r\n|[0-7]{1,3}|[^])|[^]/g)) {
    if (escaped !== undefined) {
      out += /^[0-7]/.test(escaped) ? String.fromCharCode(parseInt(escaped, 8) & 0xff) : Escapes[escaped] ?? escaped
      continue
    }
    if (part === '(') depth++
    else if (part === ')' && --depth === 0) return out
    out += part
  }
  return ''
}

function hex(text: string, from: number): string {
  const end = text.indexOf('>', from)
  const digits = text.slice(from, end).replace(/\s/g, '')
  if (end < 0 || /[^\da-f]/i.test(digits)) return ''
  return digits.replace(/..?/g, pair => String.fromCharCode(parseInt(pair.padEnd(2, '0'), 16)))
}

function decode(raw: string): string {
  const [mark, label] = raw.startsWith('\xfe\xff') ? [2, 'utf-16be'] : raw.startsWith('\xef\xbb\xbf') ? [3, 'utf-8'] : [0, '']
  return label ? new TextDecoder(label).decode(Uint8Array.from(raw.slice(mark), letter => letter.charCodeAt(0))) : raw
}
