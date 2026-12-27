import { createContext } from 'preact'
import { useContext, useEffect, useMemo, useRef, useState } from 'preact/hooks'
import {
  allTags, canOpen, everything, inSeries, selectBooks, seriesKey, withSeries, shownPercent, Sorts, Statuses, statusOf, type Book, type LibraryView, type Note, type Selection, type Series,
} from '../library/books.ts'
import type { Covers } from '../library/covers.ts'
import type { Store } from '../store/db.ts'
import type { Session } from '../sync/connection.ts'
import type { Change } from '../sync/draft.ts'
import { text } from '../text.ts'
import { sends } from '../flags.ts'
import { EditShelf, PickedBooks } from './manage.tsx'
import { Chips, Icon, Page, Progress, Search, Select } from './parts.tsx'
import { bookLink } from './router.ts'

export interface LibraryTools {
  store: Store
  session: Session
  view: LibraryView
  covers: Covers
  /** The files of books that are in this browser, by asset id. */
  /** The files in this browser. Null until that is known. */
  kept: ReadonlySet<string> | null
  keep: (book: Book) => Promise<void>
  unkeep: (assetIds: Iterable<string>) => Promise<void>
  /** Shows [changes] at once and sends them. */
  change: (changes: Change[]) => void
  /** Deletes a note, and offers for a moment to take that back. */
  remove: (note: Note) => void
}
export const LibraryContext = createContext<LibraryTools | null>(null)
export const useLibrary = () => useContext(LibraryContext)!

/** The book's cover, or a plain one with its title. Loads when it is about to come on the screen. */
export function Cover({ book }: { book: Book }) {
  const { covers } = useLibrary()
  const asset = book.cover
  const box = useRef<HTMLDivElement>(null)
  const [address, setAddress] = useState(asset && covers.address(asset))
  /** Only one that comes in later fades in. */
  const [atOnce] = useState(address)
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
      {address ? <img class={address === atOnce ? undefined : 'late'} src={address} alt="" /> : <><b>{book.title}</b><span>{book.author}</span></>}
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

export const NoBooks = () => sends.has('book') ? <>{text.home.none} <a href="#/add">{text.add.title}</a></> : <>{text.home.empty}</>

const Clouds = {
  onDevice: 'M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM8 12.5l2.75 2.75L16 9.5',
  inCloud: 'M7 19a4.5 4.5 0 0 1-.6-8.96 6 6 0 0 1 11.6 1A4 4 0 0 1 18 19M12 11v7M9 15.25l3 3 3-3',
}

/** Whether the file is here or has to be downloaded first. Android only marks the latter, as most of its books are there. */
export function FileState({ book, small }: { book: Book; /** Without its words on the screen. */ small?: boolean }) {
  const { kept, session } = useLibrary()
  if (!kept || session.local || !canOpen(book)) return null
  const where = kept.has(book.file!.id) ? 'onDevice' : 'inCloud'
  const label = text.bookList[where]
  return <span class={`state file-state ${where}`} title={small ? label : undefined}><Icon path={Clouds[where]} /><span class={small ? 'unseen' : undefined}>{label}</span></span>
}

/** With [onPick], a list to choose from instead of links. */
export function BookList({ books, asList, open, picked, onPick, onSeries }: {
  books: (Book | Series)[]; onSeries?: (key: string) => void; asList?: boolean; /** The one shown beside the list. */ open?: string; picked?: ReadonlySet<string>; onPick?: (id: string) => void
}) {
  const inside = (book: Book) => (
    <>
      <Cover book={book} />
      <span class="words">
        <b>{book.title || text.book.untitled}</b>
        <span>{book.author}</span>
        <StatusLine book={book} />
        <FileState book={book} />
      </span>
    </>
  )
  return (
    <ul class={asList ? 'rows' : 'covers'}>
      {books.map(book => 'books' in book ? (
        <li key={`series ${book.key}`}>
          <button type="button" class="series" onClick={() => onSeries!(book.key)}>
            <span class="stack">{book.books.slice(0, 3).map(one => <Cover key={one.id} book={one} />)}</span>
            <span class="words"><b>{book.name}</b><span>{text.books(book.books.length)}</span></span>
          </button>
        </li>
      ) : (
        <li key={book.id}>
          {onPick
            ? <label class="pick"><input type="checkbox" checked={picked!.has(book.id)} onChange={() => onPick(book.id)} />{inside(book)}</label>
            : <a href={bookLink(book.id)} aria-current={book.id === open ? 'true' : undefined}>{inside(book)}</a>}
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

const canPick = (['status', 'shelfBook', 'detail', 'deletion'] as const).some(kind => sends.has(kind))

export interface ListState { selection: Selection; asList: boolean; /** One entry for each series. */ folders: boolean; /** Counted in pages. */ shown: number }

export function BooksPage({ list: { selection, asList, folders, shown }, open, searching, setList, select, onFind }: {
  list: ListState; open?: string; searching?: boolean; setList: (changes: Partial<ListState>) => void; onFind: (query: string) => void; select: (changes: Partial<Selection>) => void
}) {
  const words = text.bookList
  const { view } = useLibrary()
  const books = useMemo(() => {
    const found = selectBooks(view, selection)
    return selection.series ? inSeries(found) : found
  }, [view, selection])
  const tags = useMemo(() => allTags(view.books), [view])
  const formats = useMemo(() => [...new Set(view.books.map(book => book.format))].sort(), [view])
  const { status, shelf, tag, format, series, sort, descending, query } = selection
  const narrowed = Boolean(query || status || shelf || tag || format || series)
  const [picked, setPicked] = useState<ReadonlySet<string> | null>(null)
  const [openAtFirst] = useState(() => Boolean(shelf || tag || format))
  const any: [string, string] = ['', words.any]
  // Books are picked one by one, so then each has to be there.
  const listed = useMemo(() => folders && !series && !picked ? withSeries(books) : books, [books, folders, series, picked])
  const seriesName = series && view.books.find(book => seriesKey(book.series) === series)?.series
  // A tag can differ in case between books.
  const tagShown = tags.find(other => other.toLowerCase() === tag.toLowerCase()) ?? ''

  return (
    <Page title={words.title} fab={sends.has('book') && !picked && <a class="fab" href="#/add"><Icon path="M12 5v14M5 12h14" />{text.add.title}</a>}>
      <Search label={words.search} value={query} focus={searching} onChange={to => select({ query: to })} />
      <p class="everything"><a href="#/find" onClick={() => onFind(query)}>{text.find.link}</a></p>
      <Chips label={words.status} value={status} onChange={to => select({ status: to as Selection['status'] })}
        options={[['', words.all], ...Statuses.map((one): [string, string] => [one, text.status[one]])]} />
      <details class="filters" open={openAtFirst}>
        <summary>{words.filters}</summary>
        <div>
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
          <label><input type="checkbox" checked={folders} onChange={() => setList({ folders: !folders })} /> {words.folders}</label>
        </div>
      </details>
      <div class="section-head count">
        <p class="hint" role="status">{books.length ? text.books(books.length) : view.books.length ? words.none : <NoBooks />}</p>
        {narrowed && (
          <button type="button" class="quiet" onClick={() => select({ ...everything, sort, descending })}>{words.clear}</button>
        )}
        <a class="button quiet small no-rail" href="#/shelves">{text.shelves.title}</a>
        {!picked && canPick && books.length > 0 && <button type="button" class="quiet" onClick={() => setPicked(new Set())}>{words.pick}</button>}
      </div>
      {picked && (
        // Only those in the list: what a search hides must not be changed unseen.
        <PickedBooks books={books.filter(({ id }) => picked.has(id))} all={books.length} onAll={() => setPicked(new Set(books.map(({ id }) => id)))}
          onDone={() => setPicked(null)} />
      )}
      {seriesName && <h2>{seriesName}</h2>}
      <BookList books={listed.slice(0, shown * PageSize)} asList={asList} open={open} onSeries={key => select({ series: key })} {...picked && {
        picked,
        onPick: (id: string) => {
          const next = new Set(picked)
          if (!next.delete(id)) next.add(id)
          setPicked(next)
        },
      }} />
      {listed.length > shown * PageSize && <MoreBooks key={shown} onNear={() => setList({ shown: shown + 1 })} />}
      {view.deleted.length > 0 && <p><a href="#/deleted">{text.deleted.link(view.deleted.length)}</a></p>}
    </Page>
  )
}

export function ShelvesPage({ only }: { only: (changes: Partial<Selection>) => void }) {
  const { view } = useLibrary()
  const edits = sends.has('shelf')
  return (
    <Page title={text.shelves.title}>
      {!view.shelves.length && <p>{edits ? text.shelves.none : text.shelves.empty}</p>}
      {edits && <p><EditShelf /></p>}
      <ul class="shelves">
        {view.shelves.map(shelf => (
          <li key={shelf.id}>
            <a class="panel" href="#/books" onClick={() => only({ shelf: shelf.id })}>
              <span class="words"><b>{shelf.name}</b><span>{text.books(shelf.books.length)}</span></span>
              <span class="stack">{shelf.books.slice(0, 4).map(book => <Cover key={book.id} book={book} />)}</span>
            </a>
            {edits && <EditShelf shelf={shelf} />}
          </li>
        ))}
      </ul>
      {view.smart.length > 0 && (
        <section>
          <h2>{text.shelves.smart}</h2>
          <p class="hint">{text.shelves.smartHint}</p>
          <ul class="shelves">
            {view.smart.map(({ id, name, books }) => (
              <li key={id}>
                <a class="panel" href={`#/shelf/${encodeURIComponent(id)}`}>
                  <span class="words"><b>{name}</b><span>{text.books(books.length)}</span></span>
                  <span class="stack">{books.slice(0, 4).map(book => <Cover key={book.id} book={book} />)}</span>
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
    </Page>
  )
}

/** A shelf that fills itself, by rules made in the Android app. */
export function SmartShelfPage({ id }: { id: string }) {
  const { view } = useLibrary()
  const shelf = view.smart.find(one => one.id === id)
  return (
    <Page title={shelf?.name ?? text.shelves.smart}>
      <p class="hint" role="status">{shelf?.books.length ? text.books(shelf.books.length) : text.shelves.smartNone}</p>
      {shelf && <BookList books={shelf.books} />}
    </Page>
  )
}
