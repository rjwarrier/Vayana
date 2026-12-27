import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { sends } from '../flags.ts'
import type { Store, Waiting } from '../store/db.ts'
import type { Session } from '../sync/connection.ts'
import type { Change } from '../sync/draft.ts'
import { GitHubError } from '../sync/github.ts'
import type { Step } from '../sync/pull.ts'
import { canSend, loadLibrary, syncLibrary, withChanges, type Library } from '../sync/library.ts'
import { saveLocally } from '../sync/local.ts'
import { text } from '../text.ts'
import { describe } from './parts.tsx'

const Interval = 5 * 60_000
/** Going back and forth between tabs must not ask GitHub each time. */
const Pause = 30_000
/** Between two commits that nobody asked for (DESIGN.md 6.4), and how long a page turn may wait for its. */
const Minute = 60_000
/** The Kindle's choices for a sync while reading, and 0 for none until the book is closed. Every one that sends is a commit. */
export const Minutes = [0, 1, 5, 10, 30]
const MinutesKey = 'vayana.autosync'
const LogKey = 'vayana.log'
const SyncedKey = 'vayana.synced'
const LogLines = 50

/**
 * [soon]: send it now, unless something was sent just before. [later]: within a minute, without drawing the library again.
 * While a book is open both wait for the interval the user chose. [left]: the book was put down, so nothing waits any more.
 */
export type When = 'soon' | 'later' | 'left'

/** Apart from the state of the app: a step must not draw the whole library again. */
export class Progress {
  now = { state: 'done' as 'running' | 'done' | 'failed', step: { stage: 'prepare' } as Step, sent: 0, received: false, problem: null as unknown }
  private readonly listeners = new Set<() => void>()

  start = () => this.set({ state: 'running', step: { stage: 'prepare' }, sent: 0, received: false, problem: null })
  step = (step: Step) => this.set({ step })
  set(changes: Partial<Progress['now']>): void {
    this.now = { ...this.now, ...changes }
    for (const listener of this.listeners) listener()
  }
  listen(listener: () => void): () => void {
    this.listeners.add(listener)
    listener() // something may have happened since it was drawn
    return () => this.listeners.delete(listener)
  }
}

export interface Sync {
  /** The library is only in this browser. */
  local: boolean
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
  progress: Progress
  /** Whether the window with the progress is open. */
  shown: boolean
  /** Opens it, and syncs. */
  show: () => void
  hide: () => void
  /** Between two syncs while reading. 0: only when the book is closed. */
  minutes: number
  setMinutes: (minutes: number) => void
  /** Says that a book was opened or closed. */
  reading: (open: boolean) => void
}

function savedMinutes(): number {
  const saved = Number(localStorage.getItem(MinutesKey) ?? 10)
  return Minutes.includes(saved) ? saved : 10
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
 * Shows what is stored, then checks GitHub: now, every five minutes or as chosen while reading, on coming back to the tab and on coming online.
 * Changes are stored first, shown at once, and sent as soon as the pace allows. Without a repository they are made a part
 * of the library here at that same pace. With [watched], its progress is shown from the start.
 */
export function useSync(store: Store, session: Session, first: Library | null, watched: boolean): Sync {
  const [base, setBase] = useState(first)
  const [changes, setChanges] = useState<Waiting[]>([])
  const [waiting, setWaiting] = useState(0)
  const [state, setState] = useState({ busy: !first, problem: null as unknown, at: first ? Date.now() : Number(localStorage.getItem(SyncedKey)) || 0 })
  const [progress] = useState(() => new Progress())
  const [shown, setShown] = useState(watched)
  const [minutes, setMinutes] = useState(savedMinutes)
  const [open, setOpen] = useState(false)
  const latest = useRef({
    session, minutes, openedAt: 0, library: first, running: false, checkedAt: first ? Date.now() : 0, waitUntil: 0, sentAt: 0, due: 0, timer: 0,
  }).current
  latest.session = session
  latest.minutes = minutes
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
  /** As [plan], but at the pace the user chose while a book is open. */
  function pace(delay: number, spacing = Minute) {
    if (!latest.openedAt) return plan(delay, spacing)
    const interval = latest.minutes * Minute
    if (interval) plan(Math.max(delay, latest.openedAt + interval - Date.now()), interval)
  }

  async function check() {
    clearTimeout(latest.timer)
    latest.timer = 0
    if (latest.running) return // it looks at the outbox again when it is done
    latest.running = true
    latest.checkedAt = Date.now()
    setState(last => ({ ...last, busy: true }))
    progress.start()
    try {
      if (latest.session.local) {
        const changed = await saveLocally(store, latest.library)
        if (changed) show(changed)
        setState(last => ({ ...last, busy: false, problem: null }))
        if (await readOutbox()) pace(Minute)
        return
      }
      const { github, connection, passphrase } = latest.session
      const before = (await store.outbox()).filter(canSend(sends))
      const sending = sends.size > 0 ? { deviceName: connection.deviceName, kinds: sends, passphrase } : undefined
      if (before.length) latest.sentAt = Date.now()
      const changed = await syncLibrary(store, github, latest.library, sending, progress.step)
      if (changed) show(changed)
      if (before.length) log(text.log.sent(before.length))
      else if (changed) log(text.log.received)
      const at = Date.now()
      localStorage.setItem(SyncedKey, String(at))
      progress.set({ state: 'done', sent: before.length, received: Boolean(changed) && !before.length })
      setState({ busy: false, problem: null, at })
      if (await readOutbox()) pace(Minute)
    } catch (problem) {
      latest.waitUntil = (problem instanceof GitHubError && problem.retryAt) || 0
      if (!latest.session.local) log(describe(problem))
      progress.set({ state: 'failed', problem })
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
      if (when !== 'later') {
        const held = Math.max(...added.map(change => change.kind === 'annotation' && change.hold ? change.hold - Date.now() : 0))
        if (await readOutbox()) (when === 'left' ? plan : pace)(Math.max(held, 0) + 1000, 10_000)
      } else if (now) {
        setWaiting(count => count || 1)
        pace(Minute)
      }
    } catch (problem) {
      setState(last => ({ ...last, problem }))
    }
  }

  function due(pause: number) {
    if (document.visibilityState === 'visible' && Date.now() >= Math.max(latest.waitUntil, latest.checkedAt + pause)) void check()
  }
  useEffect(() => {
    const every = open ? minutes * Minute : Interval
    if (!every) return
    const timer = setInterval(() => due(Pause), every)
    return () => clearInterval(timer)
  }, [open, minutes])
  useEffect(() => {
    // The outbox comes first: it holds what no other place has.
    void readOutbox().catch(() => undefined).then(async () => {
      // A stored library that cannot be read is no reason to stop: the check fetches it again.
      if (!first) show(await loadLibrary(store).catch(() => null))
      return check()
    })
    const returned = () => due(Pause)
    const online = () => due(0)
    document.addEventListener('visibilitychange', returned)
    addEventListener('online', online)
    return () => {
      document.removeEventListener('visibilitychange', returned)
      removeEventListener('online', online)
      clearTimeout(latest.timer)
    }
  }, [])
  return {
    local: Boolean(session.local), library, ...state, waiting, check, change, progress, shown, minutes,
    show: () => {
      setShown(true)
      void check()
    },
    hide: () => setShown(false),
    setMinutes: chosen => {
      localStorage.setItem(MinutesKey, String(chosen))
      setMinutes(latest.minutes = chosen)
      clearTimeout(latest.timer)
      latest.timer = 0
      if (waiting) pace(Minute)
    },
    reading: isOpen => {
      latest.openedAt = isOpen ? Date.now() : 0
      setOpen(isOpen)
    },
  }
}
