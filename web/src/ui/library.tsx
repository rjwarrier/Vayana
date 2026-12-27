/** The app once it is unlocked: the pages of the library, and keeping it up to date. */
import type { ComponentChildren } from 'preact'
import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { canOpen, everything, viewLibrary, type Selection } from '../library/books.ts'
import { Covers } from '../library/covers.ts'
import type { Store } from '../store/db.ts'
import type { Session } from '../sync/connection.ts'
import { GitHubError } from '../sync/github.ts'
import { loadLibrary, syncLibrary, type Library } from '../sync/library.ts'
import { text } from '../text.ts'
import { BookPage } from './book.tsx'
import { BooksPage, LibraryContext, ShelvesPage, type ListState } from './books.tsx'
import { HomePage } from './home.tsx'
import { NotebookPage, type NotebookState } from './notebook.tsx'
import { clock, DisconnectButton, Mark, Page, Problem, Status, useWork } from './parts.tsx'
import { ReaderScreen } from './reader.tsx'
import { useRoute } from './router.ts'

const Interval = 5 * 60_000
/** Going back and forth between tabs must not ask GitHub each time. */
const Pause = 30_000
const ViewKey = 'vayana.view'

interface Sync { library: Library | null; busy: boolean; problem: unknown; at: number; check: () => Promise<void> }

/** Shows what is stored, then checks GitHub: now, every five minutes, on coming back to the tab and on coming online. */
function useSync(store: Store, session: Session, first: Library | null): Sync {
  const [library, setLibrary] = useState(first)
  const [state, setState] = useState({ busy: !first, problem: null as unknown, at: first ? Date.now() : 0 })
  const latest = useRef({ library: first, running: false, checkedAt: first ? Date.now() : 0, waitUntil: 0 }).current

  function show(next: Library | null) {
    latest.library = next
    setLibrary(next)
  }
  async function check() {
    if (latest.running) return
    latest.running = true
    latest.checkedAt = Date.now()
    setState(last => ({ ...last, busy: true }))
    try {
      const changed = await syncLibrary(store, session.github, latest.library)
      if (changed) show(changed)
      setState({ busy: false, problem: null, at: Date.now() })
    } catch (problem) {
      latest.waitUntil = (problem instanceof GitHubError && problem.retryAt) || 0
      setState(last => ({ ...last, busy: false, problem }))
    } finally {
      latest.running = false
    }
  }

  useEffect(() => {
    if (!first) {
      // A stored library that cannot be read is no reason to stop: the check fetches it again.
      void loadLibrary(store).catch(() => null).then(saved => {
        show(saved)
        return check()
      })
    }
    const due = (pause: number) => {
      if (document.visibilityState === 'visible' && Date.now() >= Math.max(latest.waitUntil, latest.checkedAt + pause)) void check()
    }
    const returned = () => due(Pause)
    const online = () => due(0)
    document.addEventListener('visibilitychange', returned)
    addEventListener('online', online)
    const timer = setInterval(returned, Interval)
    return () => {
      document.removeEventListener('visibilitychange', returned)
      removeEventListener('online', online)
      clearInterval(timer)
    }
  }, [])
  return { library, ...state, check }
}

/** How the user last sorted the list. Nothing about the library itself is kept here. */
function savedView(): ListState {
  try {
    const { sort, descending, asList } = JSON.parse(localStorage.getItem(ViewKey)!)
    if (sort in text.bookList.sorts) {
      return { selection: { ...everything, sort, descending: descending === true }, asList: asList === true, shown: 1 }
    }
  } catch {
    // Nothing saved yet.
  }
  return { selection: everything, asList: false, shown: 1 }
}

const Icons = {
  home: 'M4 11 12 4l8 7v9h-5v-6H9v6H4z',
  books: 'M5 4h4v16H5zM9 7h4v13H9zM14.5 7.5l3.8-1 3.2 12-3.8 1z',
  shelves: 'M4 5h16v14H4zM4 12h16M8 5v7M13 5v7M10 12v7M16 12v7',
  notebook: 'M6 3h13v18H6zM6 8H3M6 12H3M6 16H3M10 8h5M10 12h5',
  settings: 'M4 7h9M19 7h1M4 17h1M11 17h9M16 4v6M8 14v6',
}

function Shell({ path, notice, children }: { path: string; notice: ComponentChildren; children: ComponentChildren }) {
  const here = path === '/' ? 'home' : /^\/(book|read)/.test(path) ? 'books' : path.slice(1)
  return (
    <>
      <header>
        <a class="brand" href="#/" aria-hidden="true" tabIndex={-1}><Mark /></a>
        <nav aria-label={text.nav.label}>
          {(Object.keys(Icons) as (keyof typeof Icons)[]).map(name => (
            <a key={name} href={name === 'home' ? '#/' : `#/${name}`} aria-current={here === name ? 'page' : undefined}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d={Icons[name]} /></svg>
              {text.nav[name]}
            </a>
          ))}
        </nav>
      </header>
      <main class="wide">
        {notice}
        {children}
      </main>
    </>
  )
}

export function LibraryScreen({ store, session, library: first, onLock, onDisconnect }: {
  store: Store; session: Session; library: Library | null; onLock: () => Promise<void>; onDisconnect: () => Promise<void>
}) {
  const path = useRoute()
  const sync = useSync(store, session, first)
  const { library, busy, problem } = sync
  const view = useMemo(() => library && viewLibrary(library), [library])
  const covers = useMemo(() => new Covers(store, session), [store, session])
  if (library) covers.commit = library.commit
  useEffect(() => () => covers.close(), [covers])

  // Kept here, so that a search is still there after looking at a book.
  const [list, setList] = useState(savedView)
  const { selection, asList } = list
  const [notebook, setNotebook] = useState<NotebookState>({ query: '', type: '', popular: false, shown: 1 })
  useEffect(() => {
    const { sort, descending } = selection
    if (sort !== everything.sort || !descending || asList || localStorage.getItem(ViewKey)) {
      localStorage.setItem(ViewKey, JSON.stringify({ sort, descending, asList }))
    }
  }, [selection.sort, selection.descending, asList])
  const select = (changes: Partial<Selection>) =>
    setList(last => ({ ...last, shown: 1, selection: { ...last.selection, ...changes } }))
  /** For a link that shows only the books of one shelf or tag. */
  const only = (changes: Partial<Selection>) =>
    select({ ...everything, sort: selection.sort, descending: selection.descending, ...changes })

  const offline = problem instanceof GitHubError && problem.reason === 'offline'
  const notice = offline && view ? <p class="note" role="status">{text.offline}</p> : <Problem error={problem} />

  function page() {
    if (path === '/settings') return <SettingsPage session={session} sync={sync} onLock={onLock} onDisconnect={onDisconnect} />
    if (!view) {
      return (
        <Page title="Vayana">
          {busy ? <p role="status">{text.loading}</p> : <button type="button" onClick={() => void sync.check()}>{text.tryAgain}</button>}
        </Page>
      )
    }
    const book = /^\/(?:book|read)\/(.+)/.exec(path)
    if (book) return <BookPage key={book[1]} book={view.byId.get(book[1]!)} only={only} />
    switch (path) {
      case '/books': return (
        <BooksPage list={list} select={select} setList={changes => setList(last => ({ ...last, ...changes }))} />
      )
      case '/shelves': return <ShelvesPage only={only} />
      case '/notebook': return <NotebookPage state={notebook} setState={setNotebook} />
      default: return <HomePage />
    }
  }
  const reading = view?.byId.get(/^\/read\/(.+)/.exec(path)?.[1] ?? '')
  if (reading && canOpen(reading)) {
    return (
      <LibraryContext.Provider value={{ view: view!, covers }}>
        <ReaderScreen key={reading.id} book={reading} store={store} session={session} library={library!} />
      </LibraryContext.Provider>
    )
  }
  return (
    <LibraryContext.Provider value={view && { view, covers }}>
      <Shell path={path} notice={notice}>{page()}</Shell>
    </LibraryContext.Provider>
  )
}

function SettingsPage({ session: { connection }, sync, onLock, onDisconnect }: {
  session: Session; sync: Sync; onLock: () => Promise<void>; onDisconnect: () => Promise<void>
}) {
  const words = text.settings
  const { problem, run } = useWork()
  return (
    <Page title={words.title}>
      <h2>{words.connection}</h2>
      <dl class="panel">
        <dt>{words.repository}</dt>
        <dd>{connection.owner}/{connection.repository} ({connection.branch})</dd>
        <dt>{words.deviceName}</dt>
        <dd>{connection.deviceName}</dd>
      </dl>
      <Problem error={problem} />
      <Status>{sync.busy ? words.syncing : !sync.problem && sync.at > 0 && words.synced(clock(sync.at))}</Status>
      <div class="actions">
        <button type="button" disabled={sync.busy} onClick={() => void sync.check()}>{words.sync}</button>
        <button type="button" class="quiet" onClick={() => void run(onLock)}>{words.lock}</button>
        <DisconnectButton onDisconnect={onDisconnect} />
      </div>
      <p class="hint">{text.unlock.visible}</p>
    </Page>
  )
}
