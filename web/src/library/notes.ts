/** Making, changing and exporting highlights, notes and bookmarks, with the rules of Android's ReaderViewModel.kt. */
import type { Change } from '../sync/draft.ts'
import type { JsonRecord } from '../sync/snapshot.ts'
import type { Book, Note, NoteType } from './books.ts'

/** What Android takes. A longer note would be dropped there as a whole. */
export const MaxNote = 16_384
export const MaxQuestion = 2_000
/** How long a deletion can be taken back, and a little longer that it is not sent. */
export const UndoMillis = 10_000
const HoldMillis = UndoMillis + 2_000

type AnnotationChange = Extract<Change, { kind: 'annotation' }>
type Content = Omit<Note, 'id' | 'createdAt' | 'updatedAt' | 'popular'>

function toChange(note: Omit<Note, 'updatedAt' | 'popular'>, at: number, more: { isDeleted?: boolean; hold?: number } = {}): AnnotationChange {
  const record: JsonRecord = {
    syncId: note.id, bookSyncId: note.bookId, type: note.type, colorKey: note.color, locator: note.locator,
    selectedText: note.text.slice(0, MaxNote), createdAt: note.createdAt, updatedAt: at, isDeleted: more.isDeleted ?? false,
    // Undefined takes the field out of the record.
    chapterTitle: note.chapter || undefined, readerNote: note.note.trim() || undefined, reviewQuestion: note.question.trim() || undefined,
  }
  if (note.chapterHref) record.chapterHref = note.chapterHref
  return { kind: 'annotation', at, record, ...more.hold && { hold: more.hold } }
}

export const makeNote = (content: Content, now = Date.now()) =>
  toChange({ ...content, id: `annotation-${crypto.randomUUID()}`, createdAt: now }, now)

export const editNote = (note: Note, changes: Partial<Content>, now = Date.now()) =>
  toChange({ ...note, ...changes }, Math.max(now, note.updatedAt + 1))

/** Not sent at once, so that it can be taken back: a deletion that other devices know of is final. */
export function deleteNote(note: Note, now = Date.now(), hold = now + HoldMillis): AnnotationChange {
  return toChange(note, Math.max(now, note.updatedAt + 1), { isDeleted: true, hold })
}
/** Only while [deletion] is held back. */
export const undelete = (note: Note, deletion: Change) => toChange(note, deletion.at + 1)

/** The marks on the page that a new one of [type] could join: those in the same file of the book. */
export const joinable = (notes: readonly Note[], type: NoteType, cfi: string) => type === 'NOTE' ? [] : notes.filter(note =>
  note.type === type && !note.popular && note.locator !== cfi && note.locator.startsWith('epubcfi(') &&
  note.locator.split('!')[0] === cfi.split('!')[0])

/**
 * Marks a passage. The same passage marked again changes that mark, and one that overlaps others of its kind takes them
 * in: [union] is what the engine made of them.
 */
export function markPassage(
  notes: readonly Note[], passage: Content, union: { cfi: string; text: string; merged: string[] } | null, now = Date.now(),
): Change[] {
  const exact = passage.type !== 'NOTE' && notes.find(note =>
    note.type === passage.type && !note.popular && note.locator === passage.locator)
  if (exact) {
    return [editNote(exact, {
      color: passage.color, text: passage.text || exact.text, chapter: passage.chapter || exact.chapter, note: passage.note.trim() || exact.note,
    }, now)]
  }
  const swallowed = union ? joinable(notes, passage.type, passage.locator).filter(({ locator }) => union.merged.includes(locator)) : []
  if (!union || !swallowed.length) return [makeNote(passage, now)]
  const kept = swallowed.reduce((first, note) => note.createdAt < first.createdAt ? note : first)
  const written = new Set([...swallowed, passage].map(({ note }) => note.trim()).filter(Boolean))
  return [
    editNote(kept, { locator: union.cfi, text: union.text || passage.text, color: passage.color, note: [...written].join('\n\n') }, now),
    ...swallowed.filter(note => note !== kept).map(note => deleteNote(note, now, 0)),
  ]
}

const Tag = /(?<![\p{L}\p{N}_#])#([\p{L}\p{N}][\p{L}\p{N}_-]*)/gu
const inYaml = (value: string) => JSON.stringify(value)
const inHeading = (value: string) => value.replace(/[\r\n]+/g, ' ')

/** The same text that Android exports (NotesMarkdownExport.kt), so that a notebook does not change with the device. */
export function toMarkdown(book: Book, all: readonly Note[]): string {
  const notes = all.filter(({ type, text }) => type !== 'BOOKMARK' || text)
  const tags = new Set([...book.tags, ...notes.flatMap(({ note }) => [...note.matchAll(Tag)].map(match => match[1]!.toLowerCase()))])
  const lines = ['---', `title: ${inYaml(book.title)}`]
  if (book.author) lines.push(`author: ${inYaml(book.author)}`)
  lines.push(`tags: [${[...tags].map(inYaml).join(', ')}]`, '---', '', `# ${inHeading(book.title)}`)
  if (book.author) lines.push(`*${inHeading(book.author)}*`)
  lines.push('')
  for (const [chapter, entries] of Map.groupBy(notes, note => note.chapter)) {
    if (chapter) lines.push(`## ${inHeading(chapter)}`, '')
    for (const { id, text, note, question } of entries) {
      if (question) lines.push(`**${question}**`, '')
      if (text) lines.push(`> ${text.replaceAll('\r\n', '\n').replaceAll('\n', '\n> ')}`, '')
      lines.push(`[↗](vayana://passage?book=${encodeURIComponent(book.id)}&annotation=${encodeURIComponent(id)})`, '')
      if (note) lines.push(note, '')
    }
  }
  return lines.join('\n').trim()
}
