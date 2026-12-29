/** The app once it is unlocked: the pages of the library, and keeping it up to date. */
import type { ComponentChildren, TargetedSubmitEvent } from 'preact'
import { useContext, useEffect, useMemo, useState } from 'preact/hooks'
import { badgeOn, canBadge, setBadge, useBadge } from '../badge.ts'
import { canGoHome } from '../device.ts'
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
import {
  AppColors, AppFonts, iconFile, setColor, setDateStyle, setFont, setIcon, setMenuLabels, setMotion, setTextSize, setTheme, useDatesOf, useTheme,
  type AppTheme, type DateStyle, type Motion, type TextSize,
} from '../theme.ts'
import { About } from './about.tsx'
import { AddOfflinePage, AddPage } from './add.tsx'
import { BookPage } from './book.tsx'
import { BooksPage, LibraryContext, ShelvesPage, SmartShelfPage, useLibrary, type LibraryTools, type ListState } from './books.tsx'
import { ConnectForm } from './connect.tsx'
import { DeskPage } from './desk.tsx'
import { OfflineDictionaries, useDictionaries } from './dictionary.tsx'
import { FindPage, findNothing } from './find.tsx'
import { HighlightsPage } from './highlights.tsx'
import { DeletedPage, UndoneEdits } from './manage.tsx'
import { BookNotesPage, NotebookPage } from './notebook.tsx'
import {
  Chips, clock, day, DisconnectButton, Field, Icon, Mark, NewTabLink, Page, PlaceContext, Problem, Select, Status, useMedia, useWork, type Place,
} from './parts.tsx'
import { ReaderScreen } from './reader.tsx'
import { ReadingSettings } from './reader-tools.tsx'
import { useRoute } from './router.ts'
import { StatisticsPage } from './statistics.tsx'
import { syncLog, useSync, type Sync } from './sync.ts'
import { AutoSync, SyncWindow } from './syncing.tsx'
import { LookupsPage, WordsPage } from './words.tsx'
import { YearPage } from './year.tsx'

const ViewKey = 'vayana.view'

/** How the user last sorted the list. Nothing about the library itself is kept here. */
function savedView(): ListState {
  try {
    const { sort, descending, asList, folders } = JSON.parse(localStorage.getItem(ViewKey)!)
    if (sort in text.bookList.sorts) {
      return { selection: { ...everything, sort, descending: descending === true }, asList: asList === true, folders: folders === true, shown: 1 }
    }
  } catch {
    // Nothing saved yet.
  }
  return { selection: everything, asList: false, folders: false, shown: 1 }
}

/** The screens of the menu, in the order of the app's rail. A phone has the first four, in a bar at the bottom. */
const Menu = {
  desk: 'M12 7C10 5 7 4.5 3 5v13c4-.5 7 0 9 2 2-2 5-2.5 9-2V5c-4-.5-7 0-9 2zM12 7v13',
  books: 'M5 4h4v16H5zM9 7h4v13H9zM14.5 7.5l3.8-1 3.2 12-3.8 1z',
  notebook: 'M6 3h13v18H6zM6 8H3M6 12H3M6 16H3M10 8h5M10 12h5',
  statistics: 'M5 20v-8M12 20V4M19 20v-5',
  shelves: 'M4 5h16v14H4zM4 12h16M8 5v7M13 5v7M10 12v7M16 12v7',
  deleted: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13M10.5 11v5M13.5 11v5',
  settings: 'M4 7h9M19 7h1M4 17h1M11 17h9M16 4v6M8 14v6',
}
type MenuItem = keyof typeof Menu

/** The app's window sizes. Its list of books takes 520 dp, so a window as wide as a small tablet's shows one page at a time. */
const Sizes = {
  rail: '(min-width: 37.5rem)', settings: '(min-width: 48.5rem)', notes: '(min-width: 52.5rem)',
  books: '(min-width: 64rem) and (orientation: landscape)',
}

/** The page to go back to from [path], where the menu does not lead to it. */
function parentOf(path: string, rail: boolean): string | undefined {
  if (/^\/(book|read)\//.test(path) || path === '/add' || path === '/find') return '#/books'
  if (path.startsWith('/shelf/')) return '#/shelves'
  if (path === '/add/offline') return '#/add'
  if (path === '/year' || path === '/lookups') return '#/statistics'
  if (path === '/words' || path === '/highlights') return '#/'
  if (path.startsWith('/notebook/')) return '#/notebook'
  if (rail) return undefined
  if (path === '/shelves' || path === '/deleted') return '#/books'
  if (path === '/settings') return '#/'
  return path.startsWith('/settings/') ? '#/settings' : undefined
}

function menuItem(path: string, rail: boolean): MenuItem | undefined {
  const [, first = ''] = path.split('/')
  if (first === 'shelf') return rail ? 'shelves' : 'books'
  if (['shelves', 'deleted'].includes(first)) return rail ? first as MenuItem : 'books'
  if (first === 'settings') return rail ? first : undefined
  if (['book', 'books', 'read', 'add', 'search', 'find'].includes(first)) return 'books'
  if (['statistics', 'year', 'lookups'].includes(first)) return 'statistics'
  return first === 'notebook' ? first : 'desk'
}

/** In words: when GitHub last answered. The day only when it was not today. */
function lastSync({ busy, at }: Sync): string {
  if (busy) return text.sync.busy
  if (!at) return text.sync.never
  return text.sync.last.replace('%1$s', day(at) === day(Date.now()) ? clock(at) : `${day(at)}, ${clock(at)}`)
}

const CloudOff = 'M4 4l16 16M8.3 8.4A6 6 0 0 0 6.4 10 4.5 4.5 0 0 0 7 19h11.6M11 6.1A6 6 0 0 1 18 11a4 4 0 0 1 3 6.2'

/** Says when it last synced. */
function SyncState({ sync }: { sync: Sync }) {
  if (sync.local) return <div class="sync-state"><p class="last-sync">{text.local.only}</p></div>
  return (
    <div class="sync-state">
      <p class="sync" role="status">{syncState(sync)}</p>
      {/* Not read out: it changes every five minutes. */}
      <p class="last-sync">{lastSync(sync)}</p>
    </div>
  )
}

function Shell({ path, notice, sync, back, full, children }: {
  path: string; notice: ComponentChildren; sync: Sync; back: boolean; /** Its panes scroll, not the page. */ full: boolean; children: ComponentChildren
}) {
  const rail = useMedia(Sizes.rail)
  const labels = useTheme()[6]
  const here = menuItem(path, rail)
  const names = Object.keys(Menu) as MenuItem[]
  const place: Place = {
    state: <SyncState sync={sync} />,
    back: back ? parentOf(path, rail) : undefined,
    tools: sync.local ? <a class="tool" href="#/settings/connection" aria-label={text.local.setUp} title={text.local.setUp}><Icon path={CloudOff} /></a> : (
      // Also while it is busy: then it shows how far it is.
      <button type="button" class="tool sync-now" aria-label={text.sync.now} title={text.sync.now} aria-busy={sync.busy} onClick={sync.show}><Icon path="M19 12a7 7 0 0 1-12.4 4.4M5 12a7 7 0 0 1 12.4-4.4M17.8 3.5v4.3h-4.3M6.2 20.5v-4.3h4.3" /></button>
    ),
    settings: !rail && !path.startsWith('/settings') &&
      <a class="tool" href="#/settings" aria-label={text.nav.settings} title={text.nav.settings}><Icon path={Menu.settings} /></a>,
  }
  return (
    <div class={rail ? 'app with-rail' : 'app'}>
      <nav aria-label={text.nav.label}>
        {rail && <a class="brand" href="#/" aria-hidden="true" tabIndex={-1}><Mark /></a>}
        {names.slice(0, rail ? undefined : 4).map(name => (
          <a key={name} class={`to-${name}`} href={name === 'desk' ? '#/' : `#/${name}`} aria-current={here === name ? 'page' : undefined} title={labels ? undefined : text.nav[name]}>
            <span class="pill"><Icon path={Menu[name]} /></span>
            <span class="name">{text.nav[name]}</span>
          </a>
        ))}
      </nav>
      <main class={full ? 'wide full' : 'wide'}>
        {notice}
        <PlaceContext.Provider value={place}>{children}</PlaceContext.Provider>
      </main>
    </div>
  )
}

/** Two pages side by side, as on a tablet. [open]: the user is on the one that is [beside] the list. */
function Panes({ name, open, id, list, children }: { name: string; open: boolean; id: string; list: ComponentChildren; children: ComponentChildren }) {
  const place = useContext(PlaceContext)
  return (
    <div class={`panes ${name}`}>
      <PlaceContext.Provider value={{ ...place, back: undefined, beside: open }}><div class="pane">{list}</div></PlaceContext.Provider>
      <PlaceContext.Provider value={{ beside: !open }}><div key={id} class="pane">{children}</div></PlaceContext.Provider>
    </div>
  )
}

export function LibraryScreen({ store, session, api, library: first, watched, onUpdate, onSession, onConnected, onLock, onDisconnect }: {
  store: Store; session: Session; api?: string; library: Library | null; watched: boolean; onUpdate: (() => void) | null; onConnected: (session: Session, library: Library) => void
  onSession: (session: Session) => void; onLock: () => Promise<void>; onDisconnect: () => Promise<void>
}) {
  const path = useRoute()
  const sync = useSync(store, session, first, watched)
  const { library, busy, problem } = sync
  const view = useMemo(() => library && viewLibrary(library), [library])
  useBadge(view?.cards)
  const covers = useMemo(() => new Covers(store, session), [store, session])
  if (library) covers.commit = library.commit
  useEffect(() => () => covers.close(), [covers])

  const [kept, setKept] = useState<ReadonlySet<string> | null>(null)
  const refresh = async () => setKept(await store.fileIds())
  // Reading a book leaves its file here too.
  useEffect(() => void refresh().catch(() => undefined), [path])
  useEffect(() => {
    // Without a repository this is the only copy: there, what nothing uses any more goes when the library is saved.
    if (!view || session.local) return
    const files = view.books.flatMap(({ file, format, fileHash }) => file ? [file.id, ...format === 'PDF' ? recognizedIds(fileHash) : []] : [])
    const covers = view.books.flatMap(({ cover }) => cover ? [cover.id] : [])
    void store.keepOnly(session.github.id, new Set(files), new Set(covers)).then(refresh).catch(() => undefined)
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
  const { selection, asList, folders } = list
  const [find, setFind] = useState(findNothing)
  const [notebook, setNotebook] = useState(allNotes)
  const [period, setPeriod] = useState<Period>('week')
  useEffect(() => {
    const { sort, descending } = selection
    if (sort !== everything.sort || !descending || asList || folders || localStorage.getItem(ViewKey)) {
      localStorage.setItem(ViewKey, JSON.stringify({ sort, descending, asList, folders }))
    }
  }, [selection.sort, selection.descending, asList, folders])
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
      {canGoHome && view && path === '/' && <GoHome sync={sync} />}
      {offline && view ? <p class="note" role="status">{text.offline}</p> : <Problem error={problem} />}
      {problem instanceof GitHubError && ['token', 'read-only'].includes(problem.reason) && !path.startsWith('/settings') &&
        <p><a href="#/settings/connection">{text.token.replace}</a></p>}
      {tools && sends.has('detail') && <UndoneEdits store={store} repository={session.github.id} />}
    </>
  )

  const side = { books: useMedia(Sizes.books), notes: useMedia(Sizes.notes), settings: useMedia(Sizes.settings) }
  const twoPanes = path.startsWith('/settings') ? side.settings : !view?.books.length ? false
    : path.startsWith('/notebook') ? side.notes : side.books && view.sideBySide && /^\/(books?|search|read)(\/|$)/.test(path)

  useDatesOf(library?.settings)

  function page() {
    if (path.startsWith('/settings')) return (
      <SettingsPage store={store} section={path.split('/')[2]} library={view && library} twoPanes={twoPanes} session={session} sync={sync} onLock={onLock} onDisconnect={onDisconnect} onToken={async token => {
        if (!session.local) onSession(await replaceToken(store, session, token, sends.size > 0, api))
      }}>{session.local && <LocalOnly deleted={Boolean(view?.deleted.length)}><ConnectForm store={store} api={api} onConnected={onConnected} /></LocalOnly>}</SettingsPage>
    )
    if (!view) {
      return (
        <Page title="Vayana">
          {busy ? <p role="status">{text.loading}</p> : <button type="button" onClick={() => void sync.check()}>{text.tryAgain}</button>}
        </Page>
      )
    }
    const [, first = '', ...rest] = path.split('/')
    const id = rest.join('/')
    if (['book', 'read', 'books', 'search'].includes(first)) {
      // Beside the list the book read last, until another is chosen.
      const shown = id ? view.byId.get(id) : view.lastRead
      const page = id || shown ? <BookPage key={id || shown!.id} book={shown} only={only} /> : <Choose title={text.bookList.chooseTitle}>{text.bookList.chooseBody}</Choose>
      if (id && !twoPanes) return page
      const books = <BooksPage list={list} open={twoPanes ? shown?.id : undefined} searching={first === 'search'} select={select} onFind={query => setFind({ ...findNothing, query })}
        setList={changes => setList(last => ({ ...last, ...changes }))} />
      return twoPanes ? <Panes name="library" open={Boolean(id)} id={id || shown?.id || ''} list={books}>{page}</Panes> : books
    }
    if (first === 'notebook') {
      const page = id ? <BookNotesPage key={id} id={id} state={notebook} setState={setNotebook} filters={!twoPanes} /> : <Choose title={text.notebook.choose} />
      if (id && !twoPanes) return page
      const books = <NotebookPage state={notebook} setState={setNotebook} open={id} />
      return twoPanes ? <Panes name="notebook" open={Boolean(id)} id={id} list={books}>{page}</Panes> : books
    }
    if (first === 'shelf') return <SmartShelfPage key={id} id={id} />
    switch (path) {
      case '/find': return <FindPage state={find} setState={setFind} commit={library!.commit} />
      case '/shelves': return <ShelvesPage only={only} />
      case '/add': return sends.has('book') ? <AddPage /> : <DeskPage />
      case '/add/offline': return sends.has('book') ? <AddOfflinePage /> : <DeskPage />
      case '/deleted': return <DeletedPage />
      case '/words': return sends.has('word') ? <WordsPage /> : <DeskPage />
      case '/lookups': return <LookupsPage />
      case '/highlights': return <HighlightsPage />
      case '/year': return <YearPage />
      case '/statistics': return <StatisticsPage period={period} setPeriod={setPeriod} />
      default: return <DeskPage />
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
  const syncing = sync.shown && <SyncWindow sync={sync} last={lastSync(sync)} />
  const reading = view?.byId.get(/^\/read\/(.+)/.exec(path)?.[1] ?? '')
  if (reading && canOpen(reading)) {
    return (
      <LibraryContext.Provider value={tools}>
        <ReaderScreen key={reading.id} book={reading} store={store} session={session} library={library!} sync={sync} />
        {syncing}
        {undo}
      </LibraryContext.Provider>
    )
  }
  return (
    <LibraryContext.Provider value={tools}>
      <Shell path={path} notice={notice} sync={sync} back={!twoPanes} full={twoPanes}>{page()}</Shell>
      {syncing}
      {undo}
    </LibraryContext.Provider>
  )
}

const HomeKey = 'vayana.home-hint'
/** On an iPad or iPhone, in Safari. An app on the Home Screen has a storage of its own there, which has to be said. */
function GoHome({ sync }: { sync: Sync }) {
  const words = text.install
  const [shown, setShown] = useState(() => localStorage.getItem(HomeKey) !== 'off')
  if (!shown) return null
  return (
    <section class="panel go-home" aria-labelledby="go-home">
      <h2 id="go-home">{words.title}</h2>
      <p>{words.body}</p>
      <p>{sync.local ? words.local : sync.waiting ? words.waiting : words.synced}</p>
      <div class="actions">
        {sync.local && <a class="button" href="#/settings/connection">{text.local.setUp}</a>}
        <button type="button" class="quiet" onClick={() => {
          localStorage.setItem(HomeKey, 'off')
          setShown(false)
        }}>{words.dismiss}</button>
      </div>
    </section>
  )
}

/** In a few words, for the corner of the screen. Nothing when there is nothing to say. */
function syncState({ problem, waiting }: Sync): string {
  if (problem instanceof GitHubError && problem.reason === 'offline') return waiting ? text.state.waiting : text.state.offline
  if (problem) return text.state.failed
  return waiting ? text.state.waiting : ''
}

const Choose = ({ title, children }: { title: string; children?: ComponentChildren }) =>
  <div class="choose"><h2>{title}</h2>{children && <p>{children}</p>}</div>

interface ConnectionProps {
  session: Session; sync: Sync; onLock: () => Promise<void>; onDisconnect: () => Promise<void>; onToken: (token: string) => Promise<void>
}

/** The list of settings and one group of them: side by side, or one after the other. */
function SettingsPage({ store, section, twoPanes, library, children, ...connection }: ConnectionProps & {
  store: Store; section: string | undefined; twoPanes: boolean; library: Library | null; /** In place of the connection, when there is none. */ children?: ComponentChildren
}) {
  const { local } = connection.sync
  const [theme, color, , , font] = useTheme()
  const groups: Record<string, [title: string, hint: string, page: ComponentChildren]> = {
    connection: local ? [text.local.title, text.local.only, children] : [text.settings.connection, lastSync(connection.sync), <Connection {...connection} />],
    ...!local && { sync: [text.autoSync.title, text.autoSync.every(connection.sync.minutes), <AutoSync sync={connection.sync} />] },
    theme: [text.theme.page, `${text.theme.modes[theme]} · ${text.theme.colors[color]} · ${text.theme.fonts[font]}`, <Theme />],
    ...library && { reading: [text.appearance.reading, '', <ReadingSettings synced={library.settings} />] },
    language: [text.language.title, Languages[language()]!, <Language />],
    dictionary: [text.dictionary.setting, '', <Dictionary store={store} />],
    storage: [text.storage.title, '', <Storage />],
    ...!local && syncLog().length > 0 && { log: [text.log.title, '', <Log />] },
    about: [text.about.title, 'Vayana', <About />],
  }
  const shown = groups[section ?? ''] ? section! : 'connection'
  const [title, , inside] = groups[shown]!
  const page = <Page title={title}>{inside}</Page>
  if (section && !twoPanes) return page
  const list = (
    <Page title={text.settings.title}>
      <ul class="rows settings">
        {Object.entries(groups).map(([name, [title, hint]]) => (
          <li key={name}>
            <a class="panel" href={`#/settings/${name}`} aria-current={twoPanes && name === shown ? 'true' : undefined}>
              <span class="words"><b>{title}</b>{hint && <span>{hint}</span>}</span>
              <Icon path="M9 6l6 6-6 6" />
            </a>
          </li>
        ))}
      </ul>
    </Page>
  )
  return twoPanes ? <Panes name="settings-panes" open={Boolean(section)} id={shown} list={list}>{page}</Panes> : list
}

/** Of a library that is only in this browser. */
function LocalOnly({ deleted, children }: { deleted: boolean; children: ComponentChildren }) {
  const words = text.local
  return (
    <>
      <p>{words.body}{'GestureEvent' in window && ` ${words.safari}`}</p>
      <h2>{words.setUp}</h2>
      <p class="hint">{words.setUpHint} {deleted && words.deletedHint}</p>
      {children}
    </>
  )
}

function Connection({ session: { connection }, sync, onLock, onDisconnect, onToken }: ConnectionProps) {
  const words = text.settings
  const { problem, run } = useWork()
  if (!('owner' in connection)) return null
  return (
    <>
      <dl class="panel">
        <dt>{words.repository}</dt>
        <dd>{connection.owner}/{connection.repository} ({connection.branch})</dd>
        <dt>{words.deviceName}</dt>
        <dd>{connection.deviceName}</dd>
      </dl>
      <Problem error={problem} />
      <Status>{sync.waiting > 0 && text.disconnect.waiting(sync.waiting)}</Status>
      <div class="actions">
        <button type="button" onClick={sync.show}>{text.sync.now}</button>
        <button type="button" class="quiet" onClick={() => void run(onLock)}>{words.lock}</button>
        <DisconnectButton onDisconnect={onDisconnect} waiting={sync.waiting} />
      </div>
      <p class="hint">{text.unlock.visible}</p>
      <ReplaceToken onToken={async token => {
        await onToken(token)
        void sync.check()
      }} />
    </>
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

function Dictionary({ store }: { store: Store }) {
  const words = text.dictionary
  const [allowed, setAllowed] = useState(lookupAllowed)
  const installed = useDictionaries(store)
  return (
    <>
      <OfflineDictionaries store={store} />
      <h2>{words.wiktionary}</h2>
      <label class="tick"><input type="checkbox" role="switch" checked={allowed} onChange={() => {
        allowLookup(!allowed)
        setAllowed(!allowed)
      }} /> {words.allow}</label>
      <p class="hint">{installed?.length ? words.settingHintOffline : words.settingHint}</p>
    </>
  )
}

function Theme() {
  const words = text.theme
  const [theme, color, icon, motion, font, size, labels, dates] = useTheme()
  return (
    <>
      <p class="hint">{words.hint}</p>
      <Chips joined label={words.title} value={theme} options={Object.entries(words.modes)} onChange={mode => setTheme(mode as AppTheme)} />
      <h2 id="colors" class="colors-title">{words.color}</h2>
      <p class="hint">{words.colorHint}</p>
      <div class="palettes" role="group" aria-labelledby="colors">
        {AppColors.map(one => (
          <button key={one} type="button" aria-pressed={color === one} onClick={() => setColor(one)}><span class="palette" data-color={one} aria-hidden="true"><i /><i /></span>{words.colors[one]}</button>
        ))}
      </div>
      <h2 class="colors-title">{words.font}</h2>
      <p class="hint">{words.fontHint}</p>
      <div class="tabs chips wrap" role="group" aria-label={words.font}>
        {AppFonts.map(one => <button key={one} type="button" class="quiet small" data-font={one} aria-pressed={font === one} onClick={() => setFont(one)}>{words.fonts[one]}</button>)}
      </div>
      <h2 class="colors-title">{words.size}</h2>
      <Chips joined label={words.size} value={size} options={Object.entries(words.sizes)} onChange={chosen => setTextSize(chosen as TextSize)} />
      <label class="switch"><span>{words.labels}<small>{words.labelsHint}</small></span>
        <input type="checkbox" role="switch" checked={labels} onChange={() => setMenuLabels(!labels)} /></label>
      <div class="period">
        <Select id="dates" label={words.dates} value={dates} options={Object.entries(words.dateStyles)} onChange={chosen => setDateStyle(chosen as DateStyle)} />
      </div>
      <p class="hint">{words.datesHint}</p>
      <h2 class="colors-title">{words.motion}</h2>
      <p class="hint">{words.motionHint}</p>
      <Chips joined label={words.motion} value={motion} options={Object.entries(words.motions)} onChange={chosen => setMotion(chosen as Motion)} />
      <h2 id="icons" class="colors-title">{words.icon}</h2>
      <p class="hint">{words.iconHint}</p>
      <div class="palettes" role="group" aria-labelledby="icons">
        {AppColors.map(one => (
          <button key={one} type="button" aria-pressed={icon === one} onClick={() => setIcon(one)}><img class="app-icon" src={iconFile(one)} alt="" />{words.colors[one]}</button>
        ))}
      </div>
      <p class="hint">{words.iconInstalled}</p>
      {canBadge && sends.has('word') && <Badge />}
    </>
  )
}

function Badge() {
  const words = text.theme
  const [on, setOn] = useState(badgeOn)
  const [refused, setRefused] = useState(false)
  return (
    <>
      <label class="switch"><span>{words.badge}<small>{words.badgeHint}</small></span>
        <input type="checkbox" role="switch" checked={on} onChange={async () => {
          const done = await setBadge(!on).catch(() => false)
          setRefused(!done)
          setOn(badgeOn())
        }} /></label>
      <Status>{refused && words.badgeRefused}</Status>
    </>
  )
}

function Language() {
  const words = text.language
  const [failed, setFailed] = useState(false)
  return (
    <>
      <div class="period">
        <Select id="language" label={words.title} value={language()} options={Object.entries(Languages)} onChange={code => {
          setFailed(false)
          void setLanguage(code).catch(() => setFailed(true))
        }} />
      </div>
      <p class="hint">{words.hint}</p>
      <div role="alert">{failed && <p class="alert">{words.failed}</p>}</div>
    </>
  )
}

function Log() {
  const lines = syncLog()
  return lines.length === 0 ? null : (
    <ul class="log">{lines.map(({ at, what }) => <li key={at}><span class="hint">{day(at)}, {clock(at)}</span> {what}</li>)}</ul>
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
  const files = tools.view.books.flatMap(({ file }) => file && tools.kept?.has(file.id) ? [file] : [])
  return (
    <>
      <dl class="panel">
        <dt>{words.books}</dt>
        <dd>{words.kept(files.length, text.size(files.reduce((total, { sizeBytes }) => total + sizeBytes, 0)))}</dd>
        {used !== null && <><dt>{words.used}</dt><dd>{text.size(used)}</dd></>}
      </dl>
      <Problem error={problem} />
      {files.length > 0 && !tools.session.local && (
        <div class="actions">
          <button type="button" class="quiet" disabled={busy} onClick={() => void run(() => tools.unkeep(files.map(({ id }) => id)))}>
            {words.removeAll}
          </button>
        </div>
      )}
      <p class="hint">{tools.session.local ? text.local.body : words.hint}</p>
    </>
  )
}
