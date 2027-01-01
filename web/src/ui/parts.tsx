import { createContext, type ComponentChildren, type InputHTMLAttributes } from 'preact'
import { useContext, useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { EnvelopeError } from '../crypto/envelope.ts'
import { FontError } from '../fonts.ts'
import { DictionaryError } from '../library/pack.ts'
import { AddError } from '../library/add.ts'
import { ConnectionError } from '../sync/connection.ts'
import { GitHubError } from '../sync/github.ts'
import { PublishError } from '../sync/publish.ts'
import { SnapshotError } from '../sync/snapshot.ts'
import { text } from '../text.ts'
import { dateStyle } from '../theme.ts'
import { farewell } from './motion.ts'
import { goBack } from './router.ts'

/** Made once: a long page has hundreds of dates, and toLocaleDateString makes a new one for each. */
export function dates(options: Intl.DateTimeFormatOptions): (date: Date) => string {
  const { format } = new Intl.DateTimeFormat([], options)
  return format
}
const time = dates({ hour: 'numeric', minute: '2-digit' })
const mediumDay = dates({ dateStyle: 'medium' })
const shortMonth = dates({ month: 'short' })
export const clock = (at: number) => time(new Date(at))
/** As chosen in the settings: 4 Jul 2026, Jul 4, 2026 or 2026-07-04. */
export function day(at: number): string {
  const date = new Date(at)
  const style = dateStyle()
  if (style === 'SYSTEM') return mediumDay(date)
  const [year, month, of] = [date.getFullYear(), shortMonth(date), date.getDate()]
  const two = (number: number) => String(number).padStart(2, '0')
  return style === 'ISO' ? `${year}-${two(date.getMonth() + 1)}-${two(of)}` : style === 'DAY_FIRST' ? `${of} ${month} ${year}` : `${month} ${of}, ${year}`
}

/** The time, with the day only when it was not today. */
export const moment = (at: number) => day(at) === day(Date.now()) ? clock(at) : `${day(at)}, ${clock(at)}`

/** What to tell the user about [error]. */
export function describe(error: unknown): string {
  if (error instanceof GitHubError) {
    return error.retryAt ? `${error.message}. ${text.problems.tryAgainAt(clock(error.retryAt))}` : `${error.message}.`
  }
  if (error instanceof ConnectionError || error instanceof FontError) return error.message
  if (error instanceof DictionaryError) return text.dictionary.offline[error.reason]
  if (error instanceof AddError) return text.add.problems[error.reason]
  if (error instanceof SnapshotError || error instanceof EnvelopeError || error instanceof PublishError) return `${error.message}.`
  if (error instanceof DOMException && error.name === 'QuotaExceededError') return text.problems.storageFull
  if (error instanceof DOMException && error.name === 'InvalidStateError') return text.problems.outdatedTab
  return `${text.problems.unknown} ${error instanceof Error ? error.message : ''}`.trim()
}

export const Mark = () => (
  <svg class="mark" viewBox="14 14 80 80" aria-hidden="true">
    <circle cx="54" cy="31.05" r="12.99" fill="currentColor" />
    <path d="M24.93 46.22 54 81.41l29.07-35.19" fill="none" stroke="currentColor" stroke-width="11.5" />
    <path class="fold" d="M30.41 51.2 54 79.63 77.59 51.2" fill="none" stroke-width="1.4" />
  </svg>
)

export function useMedia(query: string): boolean {
  const [matches, setMatches] = useState(() => matchMedia(query).matches)
  useEffect(() => {
    const media = matchMedia(query)
    const changed = () => setMatches(media.matches)
    media.addEventListener('change', changed)
    return () => media.removeEventListener('change', changed)
  }, [query])
  return matches
}

/** Where a page is drawn: what the app shows at its top, and whether it only stands beside the page the user is on. */
export interface Place { state?: ComponentChildren; tools?: ComponentChildren; settings?: ComponentChildren; back?: string; beside?: boolean }
export const PlaceContext = createContext<Place>({})

/**
 * One page of the app. Its title takes the focus, so that a screen reader says where the user has arrived.
 * [apart]: the title is not in the bar at the top but in the page itself, for a long one.
 */
export function Page({ title, class: name = '', tools, apart, fab, children }: {
  title: string; class?: string; tools?: ComponentChildren; apart?: boolean; /** Floats over the end of the page. */ fab?: ComponentChildren; children: ComponentChildren
}) {
  const place = useContext(PlaceContext)
  const Title = place.beside ? 'h2' : 'h1'
  const heading = useRef<HTMLHeadingElement>(null)
  useLayoutEffect(() => {
    if (place.beside) return
    document.title = title === 'Vayana' ? title : `${title} · Vayana`
    heading.current?.focus({ preventScroll: true })
  }, [title, place.beside])
  const shown = <Title ref={heading} class="title" tabIndex={-1}>{title}</Title>
  return (
    <div class={`page ${name}`}>
      <div class="top">
        {place.back && (
          <a class="tool" href={place.back} aria-label={text.nav.back} title={text.nav.back} onClick={event => {
            event.preventDefault()
            goBack(place.back!)
          }}><Icon path="M19 12H5M11 6l-6 6 6 6" /></a>
        )}
        {!apart && shown}
        {place.state}
        {(tools || place.tools) && <div class="capsule">{place.tools}{tools}{place.settings}</div>}
      </div>
      {apart && shown}
      {children}
      {fab}
    </div>
  )
}

export const Icon = ({ path }: { path: string }) => <svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d={path} /></svg>

/** A page before the library is open. */
export const Screen = ({ title, children }: { title: string; children: ComponentChildren }) =>
  <main><Mark /><Page title={title}>{children}</Page></main>

/** Only a picture of a number that is also written out. */
export const Progress = ({ fraction, wavy }: { fraction: number; /** For the few that matter most on a page. */ wavy?: boolean }) =>
  <span class={wavy ? 'progress wavy' : 'progress'} aria-hidden="true"><span style={{ width: `${fraction * 100}%` }} /></span>

/** With [focus], ready to type in. */
export function Search({ label, value, focus, onChange }: { label: string; value: string; focus?: boolean; onChange: (value: string) => void }) {
  const field = useRef<HTMLInputElement>(null)
  // After the title of the page has taken it.
  useEffect(() => { if (focus) field.current!.focus() }, [focus])
  return <input ref={field} class="search" type="search" aria-label={label} placeholder={label} value={value} onInput={event => onChange(event.currentTarget.value)} />
}

/** One choice of a few, all of them in sight. */
export const Chips = ({ label, value, options, joined, onChange }: {
  /** As one block, for a few short ones. */ joined?: boolean; label: string; value: string; options: [value: string, label: string][]; onChange: (value: string) => void
}) => (
  <div class={joined ? 'tabs chips joined' : 'tabs chips'} role="group" aria-label={label}>
    {options.map(([option, name]) =>
      <button key={option} type="button" class="quiet small" aria-pressed={value === option} onClick={() => onChange(option)}>{name}</button>)}
  </div>
)

export const Select = ({ id, label, value, options, onChange }: {
  id: string; label: string; value: string; options: [value: string, label: string][]; onChange: (value: string) => void
}) => (
  <span class="select">
    <label for={id}>{label}</label>
    <select id={id} value={value} onChange={event => onChange(event.currentTarget.value)}>
      {options.map(([option, name]) => <option key={option} value={option}>{name}</option>)}
    </select>
  </span>
)

type InputProps = Pick<InputHTMLAttributes<HTMLInputElement>,
  'required' | 'pattern' | 'min' | 'max' | 'accept' | 'multiple' | 'onInput' | 'maxLength' | 'defaultValue' | 'autocomplete' | 'autocapitalize' | 'spellcheck'>

interface FieldProps extends InputProps {
  type?: 'text' | 'password' | 'file' | 'checkbox' | 'number' | 'date' | 'time'
  name: string
  label: string
  hint?: string
  children?: ComponentChildren
}

export function Field({ name, label, hint, children, ...input }: FieldProps) {
  return (
    <div class={input.type === 'checkbox' ? 'field check' : 'field'}>
      <label for={name}>{label}</label>
      <input id={name} name={name} aria-describedby={hint && `${name}-hint`} title={input.pattern && hint}
        {...input as InputHTMLAttributes<HTMLInputElement>} />
      {hint && <p class="hint" id={`${name}-hint`}>{hint} {children}</p>}
    </div>
  )
}

/** How far an upload is. */
export const Uploading = ({ fraction }: { fraction: number }) => (
  <>
    <progress aria-label={text.add.uploading} value={fraction} />
    <p class="hint">{text.add.stay}</p>
  </>
)

/** Runs a form's work once at a time, and puts the focus on the field that caused a problem. */
export function useWork(fieldFor: (error: unknown) => string | undefined = () => undefined) {
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<unknown>(null)
  const form = useRef<HTMLFormElement>(null)
  useEffect(() => {
    if (!problem) return
    const field = form.current?.elements.namedItem(fieldFor(problem) ?? '')
    if (field instanceof HTMLElement) field.focus()
  }, [problem])

  async function run(work: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setProblem(null)
    try {
      await work()
    } catch (error) {
      setProblem(error)
    } finally {
      setBusy(false)
    }
  }
  return { busy, problem, form, run }
}

export const Problem = ({ error }: { error: unknown }) =>
  <div role="alert">{error ? <p class="alert">{describe(error)}</p> : null}</div>

export const Status = ({ children }: { children: ComponentChildren }) => <p class="status" role="status">{children}</p>

export const NewTabLink = ({ href, children }: { href: string; children: ComponentChildren }) =>
  <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>

/** A dialog that is open for as long as it is drawn. [side]: along the edge of the window, for long lists. [lead] and [hint] say what it is about. */
export function Sheet({ title, lead, hint, side = false, onClose, children }: {
  title: string; lead?: ComponentChildren; hint?: string | null; side?: boolean; onClose: () => void; children: ComponentChildren
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const shown = dialog.current!
    shown.showModal()
    return () => {
      farewell(shown)
      shown.close() // gives the focus back to where it was
    }
  }, [])
  return (
    <dialog ref={dialog} class={side ? 'framed side' : 'framed'} aria-labelledby="sheet-title"
      onCancel={event => {
        event.preventDefault()
        onClose()
      }}
      onClick={event => { if (event.target === dialog.current) onClose() }}>
      <div class="sheet">
        <div class="sheet-title">
          {lead}
          <div>
            <h2 id="sheet-title">{title}</h2>
            {hint && <p class="hint">{hint}</p>}
          </div>
          <button type="button" class="tool" aria-label={text.reader.close} title={text.reader.close} onClick={onClose}><Icon path="M6 6l12 12M18 6 6 18" /></button>
        </div>
        {children}
      </div>
    </dialog>
  )
}

/** [waiting] is how many changes only this browser has. They would be lost. */
export function DisconnectButton({ onDisconnect, waiting }: { onDisconnect: () => Promise<void>; waiting: number }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const { busy, problem, run } = useWork()
  return (
    <>
      <button type="button" class="quiet" onClick={() => dialog.current!.showModal()}>{text.disconnect.action}</button>
      <dialog ref={dialog} aria-labelledby="disconnect-title">
        <h2 id="disconnect-title">{text.disconnect.title}</h2>
        <p>{text.disconnect.body}</p>
        {waiting > 0 && <p class="alert">{text.disconnect.waiting(waiting)} {text.disconnect.lost}</p>}
        <Problem error={problem} />
        <div class="actions">
          <button type="button" class="quiet" autofocus onClick={() => {
            farewell(dialog.current!)
            dialog.current!.close()
          }}>{text.disconnect.cancel}</button>
          <button type="button" class="danger" disabled={busy} onClick={() => void run(onDisconnect)}>{text.disconnect.confirm}</button>
        </div>
      </dialog>
    </>
  )
}

/** A button that opens a dialog. The dialog gets a way to close itself. */
export function Opener({ label, name, title, danger, children }: {
  label: string; name?: string; title: string; danger?: boolean; children: (close: () => void) => ComponentChildren
}) {
  const [open, setOpen] = useState(false)
  const close = () => setOpen(false)
  return (
    <>
      <button type="button" class={danger ? 'danger' : 'quiet'} aria-label={name} onClick={() => setOpen(true)}>{label}</button>
      {open && <Sheet title={title} onClose={close}>{children(close)}</Sheet>}
    </>
  )
}

/** Lets the user keep [content] as a file. */
export const saveFile = (name: string, type: string, content: string) => saveBlob(name, new Blob([content], { type }))
export function saveBlob(name: string, content: Blob): void {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(content)
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000)
}

/** The name of a day that counts from Sunday. 4 January 2026 was one. */
export const weekday = (day: number) => new Date(2026, 0, 4 + day).toLocaleDateString([], { weekday: 'long' })
