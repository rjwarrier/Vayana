/** What lies over the pages of a book, as on Android (ReaderScreen.kt): small signs that go away, and the panel with the tools. */
import type { ComponentChildren, TargetedSubmitEvent } from 'preact'
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import type { Note } from '../library/books.ts'
import type { ReaderEvents } from '../reader/engine.ts'
import type { Preset } from '../library/plans.ts'
import { Ranges, readerSettings, Themes, type ReaderSettings } from '../reader/style.ts'
import { text } from '../text.ts'
import { clock, Icon, Sheet } from './parts.tsx'

const words = text.reader
export type Place = ReaderEvents['relocate']
export const Panels = ['contents', 'search', 'bookmarks', 'appearance', 'notes', 'progress'] as const
export type Panel = typeof Panels[number]

export const Icons = {
  back: 'M19 12H5M11 6l-6 6 6 6',
  contents: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
  search: 'M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM15.5 15.5 20 20',
  bookmarks: 'M8 3h11v15M5 7h10v14l-5-4-5 4z',
  bookmark: 'M7 4h10v16l-5-4-5 4z',
  appearance: 'M3 18 8 6l5 12M5 14h6M14 18l3.5-8 3.5 8M15.2 15.5h4.6',
  aloud: 'M4 10v4h4l5 4V6L8 10zM16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11',
  more: 'M5.5 12h.01M12 12h.01M18.5 12h.01',
  notes: 'M5 4h14v11l-5 5H5zM14 20v-5h5M8 8h8M8 12h5',
  progress: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4',
  fullScreen: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
  sync: 'M19 12a7 7 0 0 1-12.5 4.3M5 12a7 7 0 0 1 12.5-4.3M17.5 4v4h-4M6.5 20v-4h4',
  undo: 'M8 5 4 9l4 4M4 9h10a5 5 0 0 1 0 10h-3',
  previous: 'M15 5l-7 7 7 7',
  next: 'M9 5l7 7-7 7',
  underline: 'M7 4v7a5 5 0 0 0 10 0V4M5 20h14',
  copy: 'M9 9h11v11H9zM15 9V4H4v11h5',
  share: 'M12 15V4M8 8l4-4 4 4M5 12v8h14v-8',
  translate: 'M4 6h9M8.5 4v2M6 6c0 4 3 7 6 8M11 6c0 4-3 7-7 8M12 20l4-9 4 9M13.5 17h5',
  words: 'M4 6h16M4 11h10M4 16h7M15 18l2 2 4-5',
  journal: 'M6 3h13v18H6zM6 8H3M6 12H3M6 16H3M10 14l5-5 1.5 1.5-5 5H10z',
  define: 'M5 4h12a2 2 0 0 1 2 2v14H7a2 2 0 0 1-2-2zM5 18a2 2 0 0 1 2-2h12M9 8h6',
}

/** Puts [values] into a text of Android. */
export const fill = (template: string, ...values: (string | number)[]) => template.replace(/%(\d)\$[sd]/g, (_, at) => String(values[at - 1])).replaceAll('%%', '%')

export const pageOf = ({ currentPage, totalPages, totalPagesEstimated }: Place): string | null =>
  currentPage && totalPages ? fill(totalPagesEstimated ? words.pageOfAbout : words.pageOf, currentPage, totalPages) : null

function duration(minutes: number): string {
  const whole = Math.max(0, Math.ceil(minutes))
  return whole >= 60 ? fill(words.hours, Math.floor(whole / 60), whole % 60) : fill(words.minutes, whole)
}

export type SyncState = 'busy' | 'failed' | 'waiting' | 'done'

function Clock({ sync, state, onSync }: { sync: SyncState; state: string; onSync: () => void }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(timer)
  }, [])
  return (
    <button type="button" class="sync-link" title={state} aria-label={`${clock(now)}, ${state}`} onClick={onSync}>
      <span><i class={`dot ${sync}`} />{clock(now)}</span>
    </button>
  )
}

/** The small signs in the margins of the page. While they are hidden, the keyboard and screen readers still find them. */
export function Signs({ place, settings, shown, minutes, sync, state, onSync, onHold, onPage, onTools, onProgress, onLeave }: {
  place: Place | null; settings: ReaderSettings; shown: boolean; minutes: number; sync: SyncState; state: string
  onSync: () => void; onHold: (held: boolean) => void; onPage: () => void; onTools: () => void; onProgress: () => void; onLeave: () => void
}) {
  const [ofBook, setOfBook] = useState(false)
  const left = ofBook ? place?.bookMinutesLeft : place?.chapterMinutesLeft
  const page = place && pageOf(place)
  const hold = { onPointerEnter: () => onHold(true), onPointerLeave: () => onHold(false) }
  return (
    <>
      <div class={shown ? 'signs head' : 'signs head gone'} {...hold}>
        <div class="start">
          {/* Also without the header: an installed app has no Back of its own, and a swipe turns the page. */}
          <button type="button" class="back" aria-label={words.back} title={words.back} onClick={onLeave}><span><Icon path={Icons.back} /></span></button>
          {settings.showHeader && <p><span>{fill(words.session, minutes)}</span></p>}
        </div>
        {settings.showHeader && <Clock sync={sync} state={state} onSync={onSync} />}
        {settings.showHeader && typeof left === 'number' && (
          <button type="button" onClick={() => setOfBook(!ofBook)}><span>{fill(ofBook ? words.leftInBook : words.leftInChapter, duration(left))}</span></button>
        )}
      </div>
      <div class={shown ? 'signs foot' : 'signs foot gone'} {...hold}>
        <p class="unseen">{place && [page, text.percent(place.fraction), place.tocLabel].filter(Boolean).join(' · ')}</p>
        {settings.showFooter && page && <button type="button" onClick={onPage}><span>{page}</span></button>}
        <button type="button" class="open" aria-label={words.settings} title={words.settings} onClick={onTools}>
          <span><Icon path={Icons.progress} /></span>
        </button>
        {settings.showFooter && place && <button type="button" onClick={onProgress}><span>{text.percent(place.fraction)}</span></button>}
      </div>
    </>
  )
}

interface Tool { icon: keyof typeof Icons; label: string; pressed?: boolean; onClick: () => void }

/** The panel at the bottom. The page stays in sight above it, so that a change of style can be judged. A click on the page closes it. */
export function Tools({ panel, title, bookmarked, extra, more, onPanel, onLeave, onReturn, onBookmark, onClose, children }: {
  panel: Panel; title: string; bookmarked: boolean; extra: Tool[]; more: Tool[]; onPanel: (panel: Panel) => void; onLeave: () => void
  onReturn: (() => void) | null; onBookmark: (() => void) | null; onClose: () => void; children: ComponentChildren
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [open, setOpen] = useState(false)
  useLayoutEffect(() => {
    const shown = dialog.current!
    shown.showModal()
    return () => shown.close() // gives the focus back to where it was
  }, [])
  const button = ({ icon, label, pressed, onClick }: Tool) => (
    <button key={icon} type="button" class="tool" aria-label={label} title={label} aria-pressed={pressed} onClick={onClick}><Icon path={Icons[icon]} /></button>
  )
  const tab = (name: Panel): Tool => ({ icon: name, label: words[name], pressed: panel === name, onClick: () => {
    setOpen(false)
    onPanel(name)
  } })
  return (
    <dialog ref={dialog} class="framed tools" aria-label={words[panel]}
      onCancel={event => {
        event.preventDefault()
        if (open) setOpen(false)
        else onClose()
      }}
      onClick={event => { if (event.target === dialog.current) onClose() }}>
      <div class="sheet">
        <button type="button" class="handle" aria-label={words.close} title={words.close} onClick={onClose} />
        <div class="tools-title">
          {button({ icon: 'back', label: words.back, onClick: onLeave })}
          <h2>{title}</h2>
          {onReturn && button({ icon: 'undo', label: words.return, onClick: onReturn })}
          {onBookmark && button({ icon: 'bookmark', label: words.bookmark, pressed: bookmarked, onClick: onBookmark })}
        </div>
        <div class="tools-row">
          {(['contents', 'search', 'bookmarks', 'appearance'] as const).map(name => button(tab(name)))}
          {extra.map(button)}
          <button type="button" class={panel === 'notes' || panel === 'progress' ? 'tool chosen' : 'tool'} aria-label={words.more} title={words.more}
            aria-expanded={open} onClick={() => setOpen(!open)}><Icon path={Icons.more} /></button>
          {open && (
            <ul class="menu tools-more">
              {[tab('notes'), tab('progress'), ...more].map(({ icon, label, onClick }) => (
                <li key={icon}><button type="button" onClick={onClick}><Icon path={Icons[icon]} />{label}</button></li>
              ))}
            </ul>
          )}
        </div>
        <div class="tools-body" key={panel}>{children}</div>
      </div>
    </dialog>
  )
}

/** [picture] draws a page of a PDF, counted from 1. */
export function ProgressPanel({ place, onGo, onPage, picture }: {
  place: Place | null; onGo: (fraction: number) => void; onPage: () => void; picture: ((page: number) => Promise<string | null>) | null
}) {
  const [dragged, setDragged] = useState<number | null>(null)
  const fraction = dragged ?? place?.fraction ?? 0
  const page = place && dragged === null ? pageOf(place) : null
  // The engine counts a page as read once it is there: the last one is 100%.
  const near = picture && place?.totalPages ? Math.min(Math.max(Math.ceil(fraction * place.totalPages - 1e-3), 1), place.totalPages) : 0
  const [drawn, setDrawn] = useState<string | null>(null)
  useEffect(() => {
    if (!near) return
    let gone = false
    void picture!(near).then(address => { if (!gone) setDrawn(address) })
    return () => { gone = true }
  }, [near])
  return (
    <>
      {drawn && <img class="page-picture" src={drawn} alt={fill(words.pageOf, near, place!.totalPages!)} />}
      <h3>{text.percent(fraction)}</h3>
      {page && <p>{page}</p>}
      {page && <p class="hint">{fill(words.pagesLeft, Math.max(0, place!.totalPages! - place!.currentPage!))}</p>}
      <input type="range" min="0" max="1000" style={{ '--at': `${fraction * 100}%` }} aria-label={words.position} aria-valuetext={[page, text.percent(fraction)].filter(Boolean).join(' · ')}
        disabled={!place} value={Math.round(fraction * 1000)}
        onInput={event => setDragged(Number(event.currentTarget.value) / 1000)}
        onChange={event => {
          setDragged(null)
          onGo(Number(event.currentTarget.value) / 1000)
        }} />
      {page && <button type="button" class="quiet" onClick={onPage}>{words.goToPage}</button>}
    </>
  )
}

export function GoToPage({ pages, onGo, onClose }: { pages: number; onGo: (page: number) => void; onClose: () => void }) {
  function submit(event: TargetedSubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    onGo(Number(new FormData(event.currentTarget).get('page')))
  }
  return (
    <Sheet title={words.goToPage} onClose={onClose}>
      <form onSubmit={submit}>
        <div class="field">
          <label for="page-number">{words.pageNumber}</label>
          <input id="page-number" name="page" type="number" inputMode="numeric" min="1" max={pages} step="1" required autofocus aria-describedby="page-hint" />
          <p class="hint" id="page-hint">{fill(words.pageRange, pages)}</p>
        </div>
        <div class="actions"><button type="submit">{words.go}</button></div>
      </form>
    </Sheet>
  )
}

const RecapAfter = 12 * 3_600_000
const RecapShown = 10_000

/** For someone who comes back to a book after half a day or more. Goes away by itself. */
export function Recap({ readAt, chapter, notes, journal, due, onClose }: {
  readAt: number; chapter: string | null; notes: readonly Note[]; journal: string; due: number; onClose: () => void
}) {
  const [away] = useState(() => Date.now() - readAt)
  const [held, setHeld] = useState(false)
  const old = readAt > 0 && away >= RecapAfter
  useEffect(() => {
    if (!old) return onClose()
    if (held) return
    const timer = setTimeout(onClose, RecapShown)
    return () => clearTimeout(timer)
  }, [held])
  if (!old) return null
  const names = words.recap
  const hours = Math.floor(away / 3_600_000)
  const marked = notes.findLast(({ type, text, popular }) => type !== 'BOOKMARK' && text && !popular)?.text
  return (
    <div class="recap" role="status" onClick={onClose} onPointerEnter={() => setHeld(true)} onPointerLeave={() => setHeld(false)}>
      <b>{names.title}</b>
      <p class="hint">{hours >= 24 ? fill(names.days, Math.floor(hours / 24)) : fill(names.hours, hours)}</p>
      {chapter && <p>{fill(names.chapter, chapter)}</p>}
      {journal && <p class="short"><b>{names.journal}</b> {journal}</p>}
      {marked && <p class="short">{fill(names.highlight, marked)}</p>}
      {due > 0 && <p>{fill(names.due, due)} <a href="#/words">{names.review}</a></p>}
    </div>
  )
}

const Aligns = { LEFT: 'M4 6h16M4 10h10M4 14h16M4 18h10', CENTER: 'M4 6h16M7 10h10M4 14h16M7 18h10', RIGHT: 'M4 6h16M10 10h10M4 14h16M10 18h10', JUSTIFIED: 'M4 6h16M4 10h16M4 14h16M4 18h16' } as const
type Flags = { [K in keyof ReaderSettings]: ReaderSettings[K] extends boolean ? K : never }[keyof ReaderSettings]

/** [forBook]: whether this book has a style of its own. */
export function Style({ settings, fixed, forBook, changed, presets, change, onForBook }: {
  settings: ReaderSettings; fixed: boolean; forBook: boolean; changed: boolean; presets: Preset[]
  change: (changes: Partial<ReaderSettings> | null) => void; onForBook: (own: boolean) => void
}) {
  const names = text.appearance
  const range = (name: keyof typeof Ranges, shown: string, other?: keyof typeof Ranges) => (
    <div class="range">
      <label for={name}>{names[name]}</label><output for={name}>{shown}</output>
      <input id={name} type="range" {...Ranges[name]} value={settings[name]} style={{ '--at': `${(settings[name] - Ranges[name].min) / (Ranges[name].max - Ranges[name].min) * 100}%` }} aria-valuetext={shown} onInput={event => {
        const value = Number(event.currentTarget.value)
        change({ [name]: value, ...other && { [other]: value } })
      }} />
    </div>
  )
  const flip = (label: string, hint: string, checked: boolean, onChange: () => void) => (
    <label class="switch"><span>{label}{hint && <small>{hint}</small>}</span><input type="checkbox" role="switch" checked={checked} onChange={onChange} /></label>
  )
  const flag = (name: Flags, label: string, hint = '') => flip(label, hint, settings[name], () => change({ [name]: !settings[name] }))
  const choice = (label: string, chips: ComponentChildren) => <div role="group" aria-label={label}><p class="label">{label}</p><div class="tabs chips">{chips}</div></div>
  return (
    <div class="appearance">
      {!fixed && flip(names.forBook, '', forBook, () => onForBook(!forBook))}
      {!fixed && presets.length > 0 && choice(names.presets, presets.map(({ id, name, style }) => (
        <button key={id} type="button" class="quiet small" onClick={() => {
          const checked = readerSettings({}, style)
          change(Object.fromEntries(Object.keys(style).map(key => [key, checked[key as keyof ReaderSettings]])))
        }}>{name}</button>
      )))}
      {choice(names.theme, Object.entries(names.themes).map(([theme, name]) => (
        <button key={theme} type="button" class="quiet small" aria-pressed={settings.theme === theme} onClick={() => change({ theme: theme as ReaderSettings['theme'] })}>
          <i class="paper" style={theme === 'SYSTEM' ? undefined : { background: Themes[theme as keyof typeof Themes][0] }} />{name}
        </button>
      )))}
      {fixed ? (
        <>
          <div><p class="label">{names.pdf}</p><p class="hint">{names.pdfHint}</p></div>
          {flag('cropMargins', names.cropMargins, names.cropMarginsHint)}
          {flag('fitWidth', names.fitWidth, names.fitWidthHint)}
          {flag('bold', names.darken, names.darkenHint)}
          <div class="switch">
            <span>{names.rotation}<small>{fill(names.rotated, settings.rotation)}</small></span>
            <button type="button" class="quiet small" onClick={() => change({ rotation: (settings.rotation + 90) % 360 })}>{names.rotate}</button>
          </div>
        </>
      ) : (
        <>
          {choice(names.align, Object.entries(Aligns).map(([align, path]) => {
            const label = names.aligns[align as keyof typeof Aligns]
            const chosen = settings.align === align
            return (
              <button key={align} type="button" class="quiet small" aria-label={label} title={label} aria-pressed={chosen}
                // Once more, and the book decides again.
                onClick={() => change({ align: chosen ? 'BOOK' : align as ReaderSettings['align'] })}><Icon path={path} /></button>
            )
          }))}
          {range('fontSize', `${settings.fontSize}%`)}
          {flip(names.ownFonts, names.ownFontsHint, !settings.bookFonts, () => change({ bookFonts: !settings.bookFonts }))}
          {range('lineHeight', `${settings.lineHeight.toFixed(1)}x`)}
          {range('margin', `${settings.margin}%`)}
          {flip(names.linked, names.linkedHint, settings.linked, () => change({ linked: !settings.linked, ...!settings.linked && { bottom: settings.top } }))}
          {range('top', fill(names.pixels, settings.top), settings.linked ? 'bottom' : undefined)}
          {range('bottom', fill(names.pixels, settings.bottom), settings.linked ? 'top' : undefined)}
          {choice(names.font, Object.entries(names.fonts).map(([font, name]) => (
            <button key={font} type="button" class="quiet small" aria-pressed={settings.font === font} onClick={() => change({ font: font as ReaderSettings['font'] })}>{name}</button>
          )))}
          {flag('bold', names.bolder, names.bolderHint)}
          {choice(names.hyphens, Object.entries(names.hyphenation).map(([hyphens, name]) => (
            <button key={hyphens} type="button" class="quiet small" aria-pressed={settings.hyphens === hyphens} onClick={() => change({ hyphens: hyphens as ReaderSettings['hyphens'] })}>{name}</button>
          )))}
          {flag('bionic', names.bionic, names.bionicHint)}
          {flag('oneColumn', names.oneColumn)}
        </>
      )}
      {range('warm', settings.warm ? `${settings.warm}%` : names.hyphenation.OFF)}
      {flag('personalPace', names.personalPace, names.personalPaceHint)}
      {flag('showHeader', names.showHeader, names.showHeaderHint)}
      {flag('showFooter', names.showFooter, names.showFooterHint)}
      {flag('autoHide', names.autoHide, names.autoHideHint)}
      {'wakeLock' in navigator && flag('keepAwake', names.keepAwake, names.keepAwakeHint)}
      {flag('letterKeys', names.letterKeys, names.letterKeysHint)}
      {changed && <button type="button" class="quiet" onClick={() => change(null)}>{names.reset}</button>}
    </div>
  )
}
