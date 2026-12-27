/** Searching everything at once, as the search of the Android app does: books, notes, and what is inside the books kept here. */
import { useEffect, useMemo, useState } from 'preact/hooks'
import { canOpen, type Book } from '../library/books.ts'
import { bookFile } from '../library/files.ts'
import { epubText, findBooks, findNotes, findPassages, queryParts, type Chapter, type Passage } from '../library/search.ts'
import type { Session } from '../sync/connection.ts'
import { text } from '../text.ts'
import { BookList, useLibrary } from './books.tsx'
import { NoteItem } from './notebook.tsx'
import { Chips, Page, Search, Select } from './parts.tsx'
import { fill } from './reader-tools.tsx'
import { bookLink, passageLink } from './router.ts'

const words = text.find
const Shown = 50
/** The text of the books, as long as the library stays unlocked. Null for a file that could not be read. */
const texts = new WeakMap<Session, Map<string, Chapter[] | null>>()

export interface FindState { query: string; kind: string; book: string; shelf: string }
export const findNothing: FindState = { query: '', kind: '', book: '', shelf: '' }

export function FindPage({ state, setState, commit }: { state: FindState; setState: (state: FindState) => void; commit: string }) {
  const { view, kept, store, session } = useLibrary()
  const { query, kind, book: only, shelf } = state
  const change = (changes: Partial<FindState>) => setState({ ...state, ...changes })
  const parts = useMemo(() => queryParts(query), [query])
  const onShelf = useMemo(() => shelf ? new Set(view.shelves.find(({ id }) => id === shelf)?.books) : null, [view, shelf])
  const wanted = (book: Book) => (!only || book.id === only) && (!onShelf || onShelf.has(book))
  const books = useMemo(() => findBooks(view, parts).filter(wanted), [view, parts, only, onShelf])
  const notes = useMemo(() => findNotes(view, parts).filter(({ bookId }) => wanted(view.byId.get(bookId)!)), [view, parts, only, onShelf])

  if (!texts.has(session)) texts.set(session, new Map())
  const read = texts.get(session)!
  const here = view.books.filter(book => canOpen(book) && book.format === 'EPUB' && Boolean(kept?.has(book.file!.id)) && wanted(book))
  const [inside, setInside] = useState(false)
  const [done, setDone] = useState(0)
  const missing = here.filter(({ file }) => !read.has(file!.id))
  // One after the other: each has to be decrypted first.
  useEffect(() => {
    if (!inside || !missing.length) return
    let gone = false
    void (async () => {
      for (const book of missing) {
        const chapters = await bookFile(store, session, book, commit).then(async file => epubText(new Uint8Array(await file.arrayBuffer()))).catch(() => null)
        if (gone) return
        read.set(book.file!.id, chapters)
        setDone(count => count + 1)
      }
    })()
    return () => { gone = true }
  }, [inside, only, shelf, kept])
  const passages = useMemo(() => inside && parts.join('').length > 1
    ? here.flatMap(book => findPassages(book, read.get(book.file!.id) ?? [], parts)) : [], [inside, parts, done, only, shelf, kept])

  const kinds: [string, string][] = [
    ['', fill(words.all, books.length + notes.length + passages.length)],
    ['books', fill(words.books, books.length)], ['notes', fill(words.notes, notes.length)], ['inside', words.inside],
  ]
  const show = (one: string) => !kind || kind === one
  const failed = here.filter(({ file }) => read.get(file!.id) === null).length
  const total = books.length + notes.length + passages.length
  return (
    <Page title={words.title}>
      <Search label={words.label} value={query} focus onChange={to => change({ query: to })} />
      <p class="hint">{words.phrase}</p>
      <Chips label={words.show} value={kind} options={kinds} onChange={to => change({ kind: to })} />
      <div class="filters"><div>
        <Select id="find-book" label={words.book} value={only} onChange={to => change({ book: to })}
          options={[['', words.anyBook], ...[...view.books].sort((a, b) => a.title.localeCompare(b.title)).map((book): [string, string] => [book.id, book.title || text.book.untitled])]} />
        {view.shelves.length > 0 && <Select id="find-shelf" label={text.bookList.shelf} value={shelf} onChange={to => change({ shelf: to })}
          options={[['', words.anyShelf], ...view.shelves.map((one): [string, string] => [one.id, one.name])]} />}
      </div></div>
      <div role="status">
        {parts.length === 0 ? <><h2>{words.emptyTitle}</h2><p>{words.empty}</p></>
          : total === 0 && !(inside && missing.length) && <><h2>{words.noneTitle}</h2><p>{words.none}</p></>}
      </div>
      {show('books') && books.length > 0 && <section><h2>{fill(words.booksTitle, books.length)}</h2><BookList asList books={books.slice(0, Shown)} /></section>}
      {show('notes') && notes.length > 0 && (
        <section>
          <h2>{fill(words.notesTitle, notes.length)}</h2>
          <ul class="notes">
            {notes.slice(0, Shown).map(note => {
              const book = view.byId.get(note.bookId)!
              return (
                <NoteItem key={note.id} note={note}>
                  <p><a href={canOpen(book) && note.locator ? passageLink(book.id, note.locator) : bookLink(book.id)}>{book.title || text.book.untitled}</a></p>
                </NoteItem>
              )
            })}
          </ul>
        </section>
      )}
      {(books.length > Shown || notes.length > Shown) && <p class="hint">{text.reader.firstResults(Shown)}</p>}
      {show('inside') && parts.length > 0 && (
        <section>
          <h2>{words.inside}</h2>
          <p class="hint">{here.length ? words.insideHint(here.length) : words.nothingKept}</p>
          {!inside && here.length > 0 && <div class="actions"><button type="button" class="quiet" onClick={() => setInside(true)}>{words.lookInside}</button></div>}
          <div role="status">
            {inside && missing.length > 0 && <p>{fill(words.reading, here.length - missing.length, here.length)}</p>}
            {inside && missing.length === 0 && here.length > 0 && passages.length === 0 && <p>{words.noPassages}</p>}
            {failed > 0 && <p>{fill(words.failed, failed)}</p>}
          </div>
          <ul class="passages">{passages.slice(0, Shown * 2).map((passage, index) => <FoundPassage key={index} {...passage} />)}</ul>
        </section>
      )}
    </Page>
  )
}

const FoundPassage = ({ book, chapter, path, before, match, after, count }: Passage) => (
  <li class="panel">
    <a href={passageLink(book.id, `text:search:${encodeURIComponent(path)}:${encodeURIComponent(match + after.replace(/\s*\S*$/, ''))}`)}>{book.title || text.book.untitled}</a>
    <p class="prose">…{before}<mark>{match}</mark>{after}…</p>
    <p class="hint">{[chapter, words.inBook(count)].filter(Boolean).join(' · ')}</p>
  </li>
)
