import { createContext } from 'preact'
import { useContext, useEffect, useMemo, useRef, useState } from 'preact/hooks'
import {
  allTags, everything, selectBooks, shownPercent, Sorts, Statuses, statusOf, type Book, type LibraryView, type Selection,
} from '../library/books.ts'
import type { Covers } from '../library/covers.ts'
import type { Change } from '../sync/draft.ts'
import { text } from '../text.ts'
import { Page, Progress, Search, Select } from './parts.tsx'
import { bookLink } from './router.ts'

export interface LibraryTools {
  view: LibraryView
  covers: Covers
  /** The files of books that are in this browser, by asset id. */
  kept: ReadonlySet<string>
  keep: (book: Book) => Promise<void>
  unkeep: (assetIds: Iterable<string>) => Promise<void>
  /** Shows [changes] at once and sends them. */
  change: (changes: Change[]) => void
}
export const LibraryContext = createContext<LibraryTools | null>(null)
export const useLibrary = () => useContext(LibraryContext)!

/** The book's cover, or a plain one with its title. Loads when it is about to come on the screen. */
export function Cover({ book }: { book: Book }) {
  const { covers } = useLibrary()
  const asset = book.cover
  const box = useRef<HTMLDivElement>(null)
  const [address, setAddress] = useState(asset && covers.address(asset))
  useEffect(() => {
    const known = asset && covers.address(asset)
    setAddress(known)
    if (!asset || known) return
    let gone = new AbortController()
    let shown = false
    const observer = new IntersectionObserver(entries => {
      gone.abort()
      if (!entries.at(-1)!.isIntersecting) return
      const { signal } = gone = new AbortController()
      void covers.load(asset, signal).then(loaded => {
        if (!loaded || shown) return
        shown = true
        observer.disconnect()
        setAddress(loaded)
      })
    }, { rootMargin: '300px' })
    observer.observe(box.current!)
    return () => {
      shown = true
      gone.abort()
      observer.disconnect()
    }
  }, [asset?.id])

  let tint = 0
  for (const letter of book.title) tint = (tint * 31 + letter.codePointAt(0)!) % 9973
  return (
    <div ref={box} class={`cover tint${tint % 5}`} aria-hidden="true">
      {address ? <img src={address} alt="" /> : <><b>{book.title}</b><span>{book.author}</span></>}
    </div>
  )
}

export function StatusLine({ book }: { book: Book }) {
  const { view } = useLibrary()
  const status = statusOf(book, view.finishedFrom)
  const percent = shownPercent(book)
  const partly = status !== 'finished' && percent > 0
  return (
    <span class="state">
      {text.status[status]}{partly && ` · ${text.percent(percent)}`}
      {partly && <Progress fraction={percent} />}
    </span>
  )
}

export function BookList({ books, asList }: { books: Book[]; asList?: boolean }) {
  return (
    <ul class={asList ? 'rows' : 'covers'}>
      {books.map(book => (
        <li key={book.id}>
          <a href={bookLink(book.id)}>
            <Cover book={book} />
            <span class="words">
              <b>{book.title || text.book.untitled}</b>
              <span>{book.author}</span>
              <StatusLine book={book} />
            </span>
          </a>
        </li>
      ))}
    </ul>
  )
}

/** Books are added to the page as the user nears its end: drawing thousands at once would make each typed letter slow. */
const PageSize = 100

function MoreBooks({ onNear }: { onNear: () => void }) {
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const observer = new IntersectionObserver(entries => {
      if (entries.at(-1)!.isIntersecting) onNear()
    }, { rootMargin: '1500px' })
    observer.observe(end.current!)
    return () => observer.disconnect()
  })
  return <div ref={end} class="end" />
}

export interface ListState { selection: Selection; asList: boolean; /** Counted in pages. */ shown: number }

export function BooksPage({ list: { selection, asList, shown }, setList, select }: {
  list: ListState; setList: (changes: Partial<ListState>) => void; select: (changes: Partial<Selection>) => void
}) {
  const words = text.bookList
  const { view } = useLibrary()
  const books = useMemo(() => selectBooks(view, selection), [view, selection])
  const tags = useMemo(() => allTags(view.books), [view])
  const formats = useMemo(() => [...new Set(view.books.map(book => book.format))].sort(), [view])
  const { status, shelf, tag, format, sort, descending, query } = selection
  const narrowed = Boolean(query || status || shelf || tag || format)
  const [openAtFirst] = useState(() => matchMedia('(min-width: 48rem)').matches || Boolean(status || shelf || tag || format))
  const any: [string, string] = ['', words.any]
  // A tag can differ in case between books.
  const tagShown = tags.find(other => other.toLowerCase() === tag.toLowerCase()) ?? ''

  return (
    <Page title={words.title}>
      <Search label={words.search} value={query} onChange={to => select({ query: to })} />
      <details class="filters" open={openAtFirst}>
        <summary>{words.filters}</summary>
        <div>
          <Select id="status" label={words.status} value={status} onChange={to => select({ status: to as Selection['status'] })}
            options={[any, ...Statuses.map((one): [string, string] => [one, text.status[one]])]} />
          <Select id="shelf" label={words.shelf} value={shelf} onChange={to => select({ shelf: to })}
            options={[any, ...view.shelves.map((one): [string, string] => [one.id, one.name])]} />
          <Select id="tag" label={words.tag} value={tagShown} onChange={to => select({ tag: to })}
            options={[any, ...tags.map((one): [string, string] => [one, one])]} />
          <Select id="format" label={words.format} value={format} onChange={to => select({ format: to })}
            options={[any, ...formats.map((one): [string, string] => [one, text.formats[one] ?? one])]} />
          <Select id="sort" label={words.sort} value={sort} onChange={to => select({ sort: to as Selection['sort'] })}
            options={Sorts.map((one): [string, string] => [one, words.sorts[one]])} />
          <label><input type="checkbox" checked={descending} onChange={() => select({ descending: !descending })} /> {words.descending}</label>
          <label><input type="checkbox" checked={asList} onChange={() => setList({ asList: !asList })} /> {words.asList}</label>
        </div>
      </details>
      <p class="hint" role="status">{books.length ? text.books(books.length) : view.books.length ? words.none : text.home.empty}</p>
      {narrowed && (
        <button type="button" class="quiet" onClick={() => select({ ...everything, sort, descending })}>{words.clear}</button>
      )}
      <BookList books={books.slice(0, shown * PageSize)} asList={asList} />
      {books.length > shown * PageSize && <MoreBooks key={shown} onNear={() => setList({ shown: shown + 1 })} />}
    </Page>
  )
}

export function ShelvesPage({ only }: { only: (changes: Partial<Selection>) => void }) {
  const { view } = useLibrary()
  return (
    <Page title={text.shelves.title}>
      {!view.shelves.length && <p>{text.shelves.empty}</p>}
      <ul class="shelves">
        {view.shelves.map(shelf => (
          <li key={shelf.id}>
            <a class="panel" href="#/books" onClick={() => only({ shelf: shelf.id })}>
              <span class="words"><b>{shelf.name}</b><span>{text.books(shelf.books.length)}</span></span>
              <span class="stack">{shelf.books.slice(0, 4).map(book => <Cover key={book.id} book={book} />)}</span>
            </a>
          </li>
        ))}
      </ul>
    </Page>
  )
}
