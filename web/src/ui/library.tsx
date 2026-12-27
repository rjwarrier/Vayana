/** The app once it is unlocked: the pages of the library, and keeping it up to date. */
import type { ComponentChildren, TargetedSubmitEvent } from 'preact'
import { useEffect, useMemo, useState } from 'preact/hooks'
import { sends } from '../flags.ts'
import { allNotes, canOpen, everything, viewLibrary, type Note, type Selection } from '../library/books.ts'
import { Covers } from '../library/covers.ts'
import { allowLookup, lookupAllowed } from '../library/dictionary.ts'
import { keepBook } from '../library/files.ts'
import { deleteNote, undelete, UndoMillis } from '../library/notes.ts'
import { recognizedIds } from '../library/recognized.ts'
import type { Period } from '../library/statistics.ts'
import type { Store } from '../store/db.ts'
import { replaceToken, type Session } from '../sync/connection.ts'
import { GitHubError } from '../sync/github.ts'
import type { Change } from '../sync/draft.ts'
import type { Library } from '../sync/library.ts'
import { language, Languages, setLanguage } from '../language.ts'
import { text } from '../text.ts'
import { AddOfflinePage, AddPage } from './add.tsx'
import { BookPage } from './book.tsx'
import { BooksPage, LibraryContext, ShelvesPage, useLibrary, type LibraryTools, type ListState } from './books.tsx'
import { HighlightsPage } from './highlights.tsx'
import { HomePage } from './home.tsx'
import { DeletedPage, UndoneEdits } from './manage.tsx'
import { NotebookPage, type NotebookState } from './notebook.tsx'
import { clock, day, DisconnectButton, Field, Mark, NewTabLink, Page, Problem, Select, Status, useWork } from './parts.tsx'
import { ReaderScreen } from './reader.tsx'
import { useRoute } from './router.ts'
import { StatisticsPage } from './statistics.tsx'
import { syncLog, useSync, type Sync } from './sync.ts'
import { LookupsPage, WordsPage } from './words.tsx'
import { YearPage } from './year.tsx'

const ViewKey = 'vayana.view'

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

function Shell({ path, notice, state, children }: {
  path: string; notice: ComponentChildren; state: string; children: ComponentChildren
}) {
  const here = ['/', '/statistics', '/words', '/lookups', '/highlights', '/year'].includes(path) ? 'home' : /^\/(book|read|deleted|add)/.test(path) ? 'books' : path.slice(1)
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
        <p class="sync" role="status">{state}</p>
      </header>
      <main class="wide">
        {notice}
        {children}
      </main>
    </>
  )
}

export function LibraryScreen({ store, session, api, library: first, onUpdate, onSession, onLock, onDisconnect }: {
  store: Store; session: Session; api?: string; library: Library | null; onUpdate: (() => void) | null
  onSession: (session: Session) => void; onLock: () => Promise<void>; onDisconnect: () => Promise<void>
}) {
  const path = useRoute()
  const sync = useSync(store, session, first)
  const { library, busy, problem } = sync
  const view = useMemo(() => library && viewLibrary(library), [library])
  const covers = useMemo(() => new Covers(store, session), [store, session])
  if (library) covers.commit = library.commit
  useEffect(() => () => covers.close(), [covers])

  const [kept, setKept] = useState<ReadonlySet<string>>(new Set())
  const refresh = async () => setKept(await store.fileIds())
  // Reading a book leaves its file here too.
  useEffect(() => void refresh().catch(() => undefined), [path])
  useEffect(() => {
    if (!view) return
    const assets = view.books.flatMap(({ file, cover, format, fileHash }) =>
      [file?.id, cover?.id, ...file && format === 'PDF' ? recognizedIds(fileHash) : []]).filter(id => id !== undefined)
    void store.keepOnly(session.github.id, new Set(assets)).then(refresh).catch(() => undefined)
  }, [view])
  const [removed, setRemoved] = useState<{ note: Note; deletion: Change } | null>(null)
  useEffect(() => {
    if (!removed) return
    const timer = setTimeout(() => setRemoved(null), UndoMillis)
    return () => clearTimeout(timer)
  }, [removed])
  const tools: LibraryTools | null = view && {
    store, session, view, covers, kept, change: changes => void sync.change(changes),
    remove: note => {
      const deletion = deleteNote(note)
      void sync.change([deletion])
      setRemoved({ note, deletion })
    },
    keep: async book => {
      await keepBook(store, session, book, library!.commit)
      await refresh()
    },
    unkeep: async assetIds => {
      const gone = new Set(assetIds)
      const texts = view.books.filter(({ file }) => file && gone.has(file.id)).flatMap(({ fileHash }) => recognizedIds(fileHash))
      await store.removeFiles(session.github.id, [...gone, ...texts])
      await refresh()
    },
  }

  // Kept here, so that a search is still there after looking at a book.
  const [list, setList] = useState(savedView)
  const { selection, asList } = list
  const [notebook, setNotebook] = useState<NotebookState>({ ...allNotes, shown: 1 })
  const [period, setPeriod] = useState<Period>('week')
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
  const notice = (
    <>
      {onUpdate && (
        <p class="note" role="status">{text.update.ready} <button type="button" class="quiet" onClick={onUpdate}>{text.update.use}</button></p>
      )}
      {offline && view ? <p class="note" role="status">{text.offline}</p> : <Problem error={problem} />}
      {problem instanceof GitHubError && ['token', 'read-only'].includes(problem.reason) && path !== '/settings' &&
        <p><a href="#/settings">{text.token.replace}</a></p>}
      {tools && sends.has('detail') && <UndoneEdits store={store} repository={session.github.id} />}
    </>
  )

  function page() {
    if (path === '/settings') return (
      <SettingsPage session={session} sync={sync} onLock={onLock} onDisconnect={onDisconnect} onToken={async token => {
        onSession(await replaceToken(store, session, token, sends.size > 0, api))
      }} />
    )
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
      case '/add': return sends.has('book') ? <AddPage /> : <HomePage />
      case '/add/offline': return sends.has('book') ? <AddOfflinePage /> : <HomePage />
      case '/deleted': return <DeletedPage />
      case '/notebook': return <NotebookPage state={notebook} setState={setNotebook} />
      case '/words': return sends.has('word') ? <WordsPage /> : <HomePage />
      case '/lookups': return <LookupsPage />
      case '/highlights': return <HighlightsPage />
      case '/year': return <YearPage />
      case '/statistics': return <StatisticsPage period={period} setPeriod={setPeriod} />
      default: return <HomePage />
    }
  }
  const undo = (
    <div role="status">
      {removed && (
        <div class="offer undo">
          <p>{text.notebook.removed}</p>
          <button type="button" onClick={() => {
            void sync.change([undelete(removed.note, removed.deletion)])
            setRemoved(null)
          }}>{text.notebook.undo}</button>
        </div>
      )}
    </div>
  )
  const reading = view?.byId.get(/^\/read\/(.+)/.exec(path)?.[1] ?? '')
  if (reading && canOpen(reading)) {
    return (
      <LibraryContext.Provider value={tools}>
        <ReaderScreen key={reading.id} book={reading} store={store} session={session} library={library!} sync={sync} />
        {undo}
      </LibraryContext.Provider>
    )
  }
  return (
    <LibraryContext.Provider value={tools}>
      <Shell path={path} notice={notice} state={syncState(sync)}>{page()}</Shell>
      {undo}
    </LibraryContext.Provider>
  )
}

/** In a few words, for the corner of the screen. Nothing when there is nothing to say. */
function syncState({ problem, waiting }: Sync): string {
  if (problem instanceof GitHubError && problem.reason === 'offline') return waiting ? text.state.waiting : text.state.offline
  if (problem) return text.state.failed
  return waiting ? text.state.waiting : ''
}

function SettingsPage({ session: { connection }, sync, onLock, onDisconnect, onToken }: {
  session: Session; sync: Sync; onLock: () => Promise<void>; onDisconnect: () => Promise<void>; onToken: (token: string) => Promise<void>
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
      <Status>
        {sync.busy ? words.syncing : !sync.problem && sync.at > 0 && words.synced(clock(sync.at))}
        {sync.waiting > 0 && ` ${text.disconnect.waiting(sync.waiting)}`}
      </Status>
      <div class="actions">
        <button type="button" disabled={sync.busy} onClick={() => void sync.check()}>{words.sync}</button>
        <button type="button" class="quiet" onClick={() => void run(onLock)}>{words.lock}</button>
        <DisconnectButton onDisconnect={onDisconnect} waiting={sync.waiting} />
      </div>
      <p class="hint">{text.unlock.visible}</p>
      <ReplaceToken onToken={async token => {
        await onToken(token)
        void sync.check()
      }} />
      <Language />
      <Dictionary />
      <Storage />
      <Log />
    </Page>
  )
}

function ReplaceToken({ onToken }: { onToken: (token: string) => Promise<void> }) {
  const words = text.token
  const [done, setDone] = useState(false)
  const { busy, problem, form, run } = useWork(() => 'token')
  function submit(event: TargetedSubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    const target = event.currentTarget
    void run(async () => {
      setDone(false)
      await onToken(String(new FormData(target).get('token')).trim())
      target.reset()
      setDone(true)
    })
  }
  return (
    <section>
      <h2>{words.title}</h2>
      <form ref={form} onSubmit={submit}>
        <Field name="token" type="password" autocomplete="off" required maxLength={1024} label={words.label}
          hint={sends.size > 0 ? text.connect.tokenHintWrite : text.connect.tokenHint}>
          <NewTabLink href="https://github.com/settings/personal-access-tokens">{text.disconnect.tokens}</NewTabLink>
        </Field>
        <Problem error={problem} />
        <div class="actions"><button type="submit" class="quiet" disabled={busy}>{words.replace}</button></div>
        <Status>{busy ? words.busy : done && words.done}</Status>
      </form>
    </section>
  )
}

function Dictionary() {
  const words = text.dictionary
  const [allowed, setAllowed] = useState(lookupAllowed)
  return (
    <section>
      <h2>{words.setting}</h2>
      <label class="tick"><input type="checkbox" checked={allowed} onChange={() => {
        allowLookup(!allowed)
        setAllowed(!allowed)
      }} /> {words.allow}</label>
      <p class="hint">{words.settingHint}</p>
    </section>
  )
}

function Language() {
  const words = text.language
  const [failed, setFailed] = useState(false)
  return (
    <section>
      <h2>{words.title}</h2>
      <div class="period">
        <Select id="language" label={words.title} value={language()} options={Object.entries(Languages)} onChange={code => {
          setFailed(false)
          void setLanguage(code).catch(() => setFailed(true))
        }} />
      </div>
      <p class="hint">{words.hint}</p>
      <div role="alert">{failed && <p class="alert">{words.failed}</p>}</div>
    </section>
  )
}

function Log() {
  const lines = syncLog()
  return lines.length === 0 ? null : (
    <details>
      <summary>{text.log.title}</summary>
      <ul class="log">{lines.map(({ at, what }) => <li key={at}><span class="hint">{day(at)}, {clock(at)}</span> {what}</li>)}</ul>
    </details>
  )
}

function Storage() {
  const words = text.storage
  const tools = useLibrary()
  const [used, setUsed] = useState<number | null>(null)
  const { busy, problem, run } = useWork()
  const kept = tools?.kept
  useEffect(() => void navigator.storage.estimate?.().then(({ usage }) => setUsed(usage ?? null)).catch(() => undefined), [kept])
  if (!tools) return null
  const files = tools.view.books.flatMap(({ file }) => file && tools.kept.has(file.id) ? [file] : [])
  return (
    <section>
      <h2>{words.title}</h2>
      <dl class="panel">
        <dt>{words.books}</dt>
        <dd>{words.kept(files.length, text.size(files.reduce((total, { sizeBytes }) => total + sizeBytes, 0)))}</dd>
        {used !== null && <><dt>{words.used}</dt><dd>{text.size(used)}</dd></>}
      </dl>
      <Problem error={problem} />
      {files.length > 0 && (
        <div class="actions">
          <button type="button" class="quiet" disabled={busy} onClick={() => void run(() => tools.unkeep(files.map(({ id }) => id)))}>
            {words.removeAll}
          </button>
        </div>
      )}
      <p class="hint">{words.hint}</p>
    </section>
  )
}
