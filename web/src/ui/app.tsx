import { render } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { Store, type SavedConnection } from '../store/db.ts'
import { lock, resume, type Session } from '../sync/connection.ts'
import { onLanguage, startLanguage } from '../language.ts'
import { startOffline } from '../offline.ts'
import type { Library } from '../sync/library.ts'
import { text } from '../text.ts'
import { applyTheme, readTheme } from '../theme.ts'
import { ConnectScreen, UnlockScreen } from './connect.tsx'
import { readFontsAgain } from './fonts.ts'
import { LibraryScreen } from './library.tsx'
import { Screen } from './parts.tsx'
import './style.css'
import './motion.css'

type State =
  | { screen: 'starting' }
  | { screen: 'failed'; message: string }
  | { screen: 'connect'; note?: string }
  | { screen: 'unlock'; connection: SavedConnection }
  | { screen: 'library'; session: Session; library: Library | null }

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
      if (!connection) return setState({ screen: 'connect' })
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
    readTheme()
    void readFontsAgain(store.current!)
    history.replaceState(null, '', location.pathname + location.search)
    tellOtherTabs()
    setState({ screen: 'connect', note: text.disconnect.done })
  }

  switch (state.screen) {
    case 'starting': return <Screen title="Vayana"><p role="status">{text.loading}</p></Screen>
    case 'failed': return <Screen title="Vayana"><p class="alert" role="alert">{state.message}</p></Screen>
    case 'connect': return (
      <ConnectScreen store={store.current!} api={api} note={state.note} onConnected={(session, library) => {
        tellOtherTabs()
        setState({ screen: 'library', session, library })
      }} />
    )
    case 'unlock': return (
      <UnlockScreen store={store.current!} api={api} connection={state.connection} onDisconnect={disconnect}
        onUnlocked={session => setState({ screen: 'library', session, library: null })} />
    )
    case 'library': return (
      <LibraryScreen store={store.current!} session={state.session} library={state.library} api={api} onUpdate={update && update.use} onDisconnect={disconnect}
        onSession={session => {
          tellOtherTabs()
          setState({ ...state, session })
        }}
        onLock={async () => {
          const connection = await lock(store.current!, state.session)
          tellOtherTabs()
          setState({ screen: 'unlock', connection })
        }} />
    )
  }
}

export function start(root: HTMLElement, api?: string): void {
  applyTheme()
  void startLanguage().then(() => render(<App api={api} />, root))
}
