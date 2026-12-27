import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { sends } from '../flags.ts'
import type { Store, Waiting } from '../store/db.ts'
import type { Session } from '../sync/connection.ts'
import type { Change } from '../sync/draft.ts'
import { GitHubError } from '../sync/github.ts'
import { canSend, loadLibrary, syncLibrary, withChanges, type Library } from '../sync/library.ts'
import { text } from '../text.ts'
import { describe } from './parts.tsx'

const Interval = 5 * 60_000
/** Going back and forth between tabs must not ask GitHub each time. */
const Pause = 30_000
/** Between two commits that nobody asked for (DESIGN.md 6.4), and how long a page turn may wait for its. */
const Minute = 60_000
const LogKey = 'vayana.log'
const SyncedKey = 'vayana.synced'
const LogLines = 50

/** [soon]: send it now, unless something was sent just before. [later]: within a minute, without drawing the library again. */
export type When = 'soon' | 'later'

export interface Sync {
  /** With the changes made here in it. */
  library: Library | null
  busy: boolean
  problem: unknown
  /** When GitHub last answered, also before the app was opened. 0: never. */
  at: number
  /** How many changes are not known to be on GitHub. */
  waiting: number
  check: () => Promise<void>
  change: (changes: Change[], when?: When) => Promise<void>
}

export interface LogLine { at: number; what: string }
export function syncLog(): LogLine[] {
  try {
    const lines: unknown = JSON.parse(localStorage.getItem(LogKey)!)
    return Array.isArray(lines) ? lines : []
  } catch {
    return []
  }
}
/** Only the app's own sentences go in here: no titles, no addresses and no tokens. */
function log(what: string): void {
  const lines = syncLog()
  if (lines[0]?.what === what) lines.shift()
  localStorage.setItem(LogKey, JSON.stringify([{ at: Date.now(), what }, ...lines].slice(0, LogLines)))
}

/**
 * Shows what is stored, then checks GitHub: now, every five minutes, on coming back to the tab and on coming online.
 * Changes are stored first, shown at once, and sent as soon as the pace allows.
 */
export function useSync(store: Store, session: Session, first: Library | null): Sync {
  const [base, setBase] = useState(first)
  const [changes, setChanges] = useState<Waiting[]>([])
  const [waiting, setWaiting] = useState(0)
  const [state, setState] = useState({ busy: !first, problem: null as unknown, at: first ? Date.now() : Number(localStorage.getItem(SyncedKey)) || 0 })
  const latest = useRef({
    session, library: first, running: false, checkedAt: first ? Date.now() : 0, waitUntil: 0, sentAt: 0, due: 0, timer: 0,
  }).current
  latest.session = session
  const library = useMemo(() => base && withChanges(base, changes.map(({ change }) => change)), [base, changes])

  function show(next: Library | null) {
    latest.library = next
    setBase(next)
  }
  async function readOutbox(): Promise<number> {
    const all = await store.outbox()
    const count = all.filter(({ change }) => sends.has(change.kind)).length
    // The same ones again are no reason to work out the whole library anew.
    setChanges(last => last.length === all.length && all.every(({ id }, index) => id === last[index]!.id) ? last : all)
    setWaiting(count)
    return count
  }
  function plan(delay: number, spacing = Minute) {
    const due = Math.max(Date.now() + delay, latest.sentAt + spacing, latest.waitUntil)
    if (latest.timer && latest.due <= due) return
    clearTimeout(latest.timer)
    latest.due = due
    latest.timer = setTimeout(() => void check(), due - Date.now()) as unknown as number
  }

  async function check() {
    clearTimeout(latest.timer)
    latest.timer = 0
    if (latest.running) return // it looks at the outbox again when it is done
    latest.running = true
    latest.checkedAt = Date.now()
    setState(last => ({ ...last, busy: true }))
    try {
      const { github, connection } = latest.session
      const before = (await store.outbox()).filter(canSend(sends))
      const sending = sends.size > 0 ? { deviceName: connection.deviceName, kinds: sends } : undefined
      if (before.length) latest.sentAt = Date.now()
      const changed = await syncLibrary(store, github, latest.library, sending)
      if (changed) show(changed)
      if (before.length) log(text.log.sent(before.length))
      else if (changed) log(text.log.received)
      const at = Date.now()
      localStorage.setItem(SyncedKey, String(at))
      setState({ busy: false, problem: null, at })
      if (await readOutbox()) plan(Minute)
    } catch (problem) {
      latest.waitUntil = (problem instanceof GitHubError && problem.retryAt) || 0
      log(describe(problem))
      setState(last => ({ ...last, busy: false, problem }))
    } finally {
      latest.running = false
    }
  }

  async function change(added: Change[], when: When = 'soon') {
    if (!added.length && when === 'later') return
    try {
      await store.putChanges(latest.session.github.id, added)
      const now = added.filter(({ kind }) => sends.has(kind)).length > 0
      if (when === 'soon') {
        const held = Math.max(...added.map(change => change.kind === 'annotation' && change.hold ? change.hold - Date.now() : 0))
        if (await readOutbox()) plan(held + 1000, 10_000)
      } else if (now) {
        setWaiting(count => count || 1)
        plan(Minute)
      }
    } catch (problem) {
      setState(last => ({ ...last, problem }))
    }
  }

  useEffect(() => {
    // The outbox comes first: it holds what no other place has.
    void readOutbox().catch(() => undefined).then(async () => {
      // A stored library that cannot be read is no reason to stop: the check fetches it again.
      if (!first) show(await loadLibrary(store).catch(() => null))
      return check()
    })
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
      clearTimeout(latest.timer)
    }
  }, [])
  return { library, ...state, waiting, check, change }
}
