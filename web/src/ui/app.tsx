import { render } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { Store, type SavedConnection } from '../store/db.ts'
import { sends } from '../flags.ts'
import { lock, resume, type Session } from '../sync/connection.ts'
import { Here, localSession } from '../sync/local.ts'
import { onLanguage, startLanguage } from '../language.ts'
import { canBadge } from '../badge.ts'
import { startOffline } from '../offline.ts'
import type { Library } from '../sync/library.ts'
import { startLaunchScreens } from '../launch.ts'
import { text } from '../text.ts'
import { applyTheme, readTheme } from '../theme.ts'
import { ConnectScreen, suggestedName, UnlockScreen, WelcomeScreen } from './connect.tsx'
import { readFontsAgain } from './fonts.ts'
import { LibraryScreen } from './library.tsx'
import { Screen } from './parts.tsx'
import './style.css'
import './motion.css'

type State =
  | { screen: 'starting' }
  | { screen: 'failed'; message: string }
  | { screen: 'welcome' | 'connect'; note?: string }
  | { screen: 'unlock'; connection: SavedConnection }
  | { screen: 'library'; session: Session; library: Library | null; /** Shows how the first sync goes, which may send many books. */ watched?: boolean }

/** Where a new user begins. What only reads has nothing to offer without a library. */
const first = sends.has('book') ? 'welcome' : 'connect'

/** [api] is only given by tests. */
function App({ api }: { api?: string }) {
  const [state, setState] = useState<State>({ screen: 'starting' })
  const store = useRef<Store>(null)
  const [update, setUpdate] = useState<{ use: () => void } | null>(null)
  const tabs = useRef<BroadcastChannel>(null)
  const [, redraw] = useState(0)
  useEffect(() => onLanguage(() => redraw(count => count + 1)), [])

  useEffect(() => {
    // Locking or disconnecting counts for every tab: a reload drops the key and token that another tab holds.
    tabs.current = new BroadcastChannel('vayana')
    tabs.current.onmessage = () => location.reload()
    void start()
    // Without it the app still works, only not offline.
    void startOffline(use => setUpdate({ use })).catch(() => undefined)
    return () => tabs.current?.close()
  }, [])

  async function start() {
    if (!isSecureContext) return setState({ screen: 'failed', message: text.problems.insecure })
    try {
      store.current = await Store.open()
      const connection = await store.current.connection()
      if (!connection) {
        return setState(await store.current.repository() === Here ? { screen: 'library', session: localSession(suggestedName()), library: null } : { screen: first })
      }
      const session = await resume(connection, api).catch(() => null)
      setState(session ? { screen: 'library', session, library: null } : { screen: 'unlock', connection })
    } catch {
      setState({ screen: 'failed', message: text.problems.storage })
    }
  }
  const tellOtherTabs = () => tabs.current?.postMessage('changed')

  async function disconnect() {
    await store.current!.wipe()
    localStorage.clear()
    if (canBadge) void navigator.clearAppBadge().catch(() => undefined)
    readTheme()
    void readFontsAgain(store.current!)
    history.replaceState(null, '', location.pathname + location.search)
    tellOtherTabs()
    setState({ screen: first, note: text.disconnect.done })
  }

  function connected(session: Session, library: Library) {
    tellOtherTabs()
    // What was only here waits in the storage, and is shown together with the library.
    const moved = state.screen === 'library'
    setState({ screen: 'library', session, library: moved ? null : library, watched: moved })
  }

  switch (state.screen) {
    case 'starting': return <Screen title="Vayana"><p role="status">{text.loading}</p></Screen>
    case 'failed': return <Screen title="Vayana"><p class="alert" role="alert">{state.message}</p></Screen>
    case 'welcome': return (
      <WelcomeScreen note={state.note} onConnect={() => setState({ screen: 'connect' })} onStart={async () => {
        await store.current!.useRepository(Here)
        tellOtherTabs()
        setState({ screen: 'library', session: localSession(suggestedName()), library: null })
      }} />
    )
    case 'connect': return (
      <ConnectScreen store={store.current!} api={api} note={state.note} onConnected={connected}
        onBack={first === 'welcome' ? () => setState({ screen: 'welcome' }) : null} />
    )
    case 'unlock': return (
      <UnlockScreen store={store.current!} api={api} connection={state.connection} onDisconnect={disconnect}
        onUnlocked={session => setState({ screen: 'library', session, library: null })} />
    )
    case 'library': return (
      <LibraryScreen key={state.session.github.id} store={store.current!} session={state.session} library={state.library} watched={state.watched === true} api={api}
        onConnected={connected} onUpdate={update && update.use} onDisconnect={disconnect}
        onSession={session => {
          tellOtherTabs()
          setState({ ...state, session })
        }}
        onLock={async () => {
          if (state.session.local) return
          const connection = await lock(store.current!, state.session)
          tellOtherTabs()
          setState({ screen: 'unlock', connection })
        }} />
    )
  }
}

export function start(root: HTMLElement, api?: string): void {
  applyTheme()
  startLaunchScreens()
  void startLanguage().then(() => render(<App api={api} />, root))
}
