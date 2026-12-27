/** Reading a book: the pages, and the bars and sheets around them. */
import type { TargetedSubmitEvent } from 'preact'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
import { sends } from '../flags.ts'
import { Colors, type Book, type Note, type NoteType } from '../library/books.ts'
import { languageOf, phraseIn, wordIn } from '../library/dictionary.ts'
import { BookFileError, bookFile } from '../library/files.ts'
import { joinable, makeNote, markPassage } from '../library/notes.ts'
import { recognizedText, type PageText } from '../library/recognized.ts'
import { actionOf, isLetterKey, type ReaderAction } from '../reader/actions.ts'
import { pickVoice, Rates, ReadAloud, voicesFor, type AloudProblem, type AloudState } from '../reader/aloud.ts'
import type { EngineAnnotation, ReaderEvents, TocEntry } from '../reader/engine.ts'
import { ReaderHost } from '../reader/host.ts'
import { pageColors, Ranges, readerSettings, type ReaderSettings } from '../reader/style.ts'
import type { Store } from '../store/db.ts'
import { ReadingTime } from '../reader/time.ts'
import type { Session } from '../sync/connection.ts'
import type { Change } from '../sync/draft.ts'
import type { Library } from '../sync/library.ts'
import { text } from '../text.ts'
import { useLibrary } from './books.tsx'
import { Lookup } from './lookup.tsx'
import { NoteEditor, NoteItem, NoteText } from './notebook.tsx'
import { clock, describe, NewTabLink, Select, Sheet as SheetView } from './parts.tsx'
import { leaveReader } from './router.ts'
import type { Sync } from './sync.ts'

const words = text.reader
const SettingsKey = 'vayana.reader'
const VoiceKey = 'vayana.voice'
const Tick = 15_000
/** A place and a session that end this close together come from the same device. */
const SameSitting = 10 * 60_000
const ResultsShown = 200
const Paints: Record<string, string> = { yellow: '#F6C453', green: '#7BAE7F', blue: '#5B8DEF', pink: '#D77FA1' }

const Moves: ReaderAction[] = ['left', 'right', 'next', 'previous', 'swiped']

type Place = ReaderEvents['relocate']
type Results = ReaderEvents['searchResults']['results']
type Passage = NonNullable<ReaderEvents['selection']>
type Sheet =
  | { kind: 'contents' | 'search' | 'notes' | 'appearance' }
  | { kind: 'note'; id: string }
  | { kind: 'newNote'; passage: Passage }
  | { kind: 'lookup'; word: string; sentence: string }
  | { kind: 'footnote'; text: string; href: string }
  | { kind: 'link'; href: string }
  | { kind: 'password'; incorrect: boolean }

function stored(key: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key)!)
    return typeof value === 'object' && value !== null ? value as Record<string, unknown> : {}
  } catch {
    return {}
  }
}

/** What Android draws on the page, as ReaderViewModel.toReaderAnnotation does it. */
const toMark = ({ id, type, color, locator, note, text: marked }: Note): EngineAnnotation => ({
  id,
  value: locator || `text:${id}`,
  type: type === 'UNDERLINE' ? 'underline' : 'highlight',
  // The engine reports a tap on these marks before one on others.
  editable: type === 'HIGHLIGHT',
  color: Paints[color.toLowerCase()] ?? '#6366F1',
  popular: color.toLowerCase() === 'popular',
  note: note || null,
  text: marked,
})

function useMedia(query: string): boolean {
  const [matches, setMatches] = useState(() => matchMedia(query).matches)
  useEffect(() => {
    const media = matchMedia(query)
    const changed = () => setMatches(media.matches)
    media.addEventListener('change', changed)
    return () => media.removeEventListener('change', changed)
  }, [query])
  return matches
}

export function ReaderScreen({ book, store, session, library, sync }: {
  book: Book; store: Store; session: Session; library: Library; sync: Sync
}) {
  const { view, remove } = useLibrary()
  const root = useRef<HTMLDivElement>(null)
  const pages = useRef<HTMLDivElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const host = useRef<ReaderHost>(null)
  /** Opening a book, or turning the phone, is no reading: another device may have a newer place. */
  const moved = useRef(false)
  /** When the newest place was set that this reader knows of: its own, or one from elsewhere that was offered. */
  const knownAt = useRef(book.placeAt)
  const time = useRef<ReadingTime>(null)
  const [opened, setOpened] = useState<ReaderEvents['opened'] | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [place, setPlace] = useState<Place | null>(null)
  const [sheet, setSheet] = useState<Sheet | null>(null)
  const [bars, setBars] = useState(true)
  const [passage, setPassage] = useState<Passage | null>(null)
  const color = useRef<string>('yellow')
  const [lost, setLost] = useState<ReadonlySet<string>>(new Set())
  const [search, setSearch] = useState<{ query: string; busy: boolean; results: Results | null; failed?: boolean }>({ query: '', busy: false, results: null })
  const [own, setOwn] = useState(() => stored(SettingsKey))
  const [textFailed, setTextFailed] = useState(false)
  const aloud = useRef<ReadAloud>(null)
  const [speech, setSpeech] = useState<{ state: AloudState; problem: AloudProblem | null; asked: boolean }>({ state: 'off', problem: null, asked: false })
  const voices = useVoices()
  const [spoken, setSpoken] = useState(() => stored(VoiceKey))

  const settings = useMemo(() => readerSettings(library.settings, own), [library.settings, own])
  const colors = pageColors(settings.theme, useMedia('(prefers-color-scheme: dark)'))
  const slide = !useMedia('(prefers-reduced-motion: reduce)') && settings.slide
  const notes = useMemo(() => view.notes.filter(note => note.bookId === book.id && !(note.type === 'NOTE' && note.color === 'journal'))
    .sort((a, b) => a.createdAt - b.createdAt), [view, book.id])
  const marks = useMemo(() => notes.filter(note => note.type !== 'BOOKMARK').map(toMark), [notes])
  // For listeners that outlive the drawing they were made in.
  const latest = useRef({ settings, colors, slide, notes, marks, sheet, sync, session })
  latest.current = { settings, colors, slide, notes, marks, sheet, sync, session }
  const canMark = sends.has('annotation')
  const language = languageOf(opened?.language) ?? languageOf(navigator.language) ?? 'en'
  const voice = pickVoice(voices, language, spoken[language])
  const rate = Rates.find(one => one === spoken.rate) ?? 1

  /** From the selected words, or from the top of the page. Without a voice, the bar asks for one first. */
  function readAloud() {
    if (speech.state !== 'off') return aloud.current!.stop()
    if (!voice) return setSpeech({ state: 'off', problem: null, asked: true })
    const from = passage?.cfi ?? null
    host.current!.engine.clearSelection()
    setPassage(null)
    aloud.current!.use(voice, rate)
    moved.current = true
    void aloud.current!.start(from)
  }
  function speak(changes: Record<string, unknown>) {
    const next = { ...stored(VoiceKey), ...changes }
    localStorage.setItem(VoiceKey, JSON.stringify(next))
    setSpoken(next)
    const chosen = pickVoice(voices, language, next[language])
    if (chosen) aloud.current!.use(chosen, Rates.find(one => one === next.rate) ?? 1)
  }

  function change(changes: Partial<ReaderSettings> | null) {
    const next = changes ? { ...stored(SettingsKey), ...changes } : {}
    localStorage.setItem(SettingsKey, JSON.stringify(next))
    setOwn(next)
  }

  /** The time read so far, to be stored: with it closing the browser loses a few seconds at most. */
  function timeRead(): Change[] {
    const read = time.current?.session()
    return read ? [{ kind: 'session', at: read.endedAt as number, session: {
      ...read, bookSyncId: book.id, bookFileHash: book.fileHash, deviceName: latest.current.session.connection.deviceName,
    } }] : []
  }
  async function goToPlace({ locator, percent }: Book, isPdf: boolean) {
    const { engine } = host.current!
    if (!isPdf && locator.startsWith('epubcfi(')) await engine.goToSavedLocation(locator, percent, true)
    else engine.goToFraction(Math.min(percent, 0.999))
  }

  /** As createAnnotation of ReaderViewModel.kt does it. */
  async function mark(type: NoteType, colorKey: string, { cfi, selectedText, tocLabel }: Passage, note = '') {
    const near = joinable(notes, type, cfi)
    const union = near.length ? host.current!.merge(cfi, near.map(({ locator }) => locator)) : null
    await sync.change(markPassage(latest.current.notes, {
      bookId: book.id, type, color: colorKey, locator: cfi, text: selectedText, chapter: tocLabel ?? '', chapterHref: '', note, question: '',
    }, union))
    host.current?.engine.clearSelection()
    setPassage(null)
  }
  // ponytail: a bookmark counts as on this page only at the very same place. One made with another text size does not.
  const bookmark = place?.cfi ? notes.find(note => note.type === 'BOOKMARK' && note.locator === place.cfi) : undefined
  function toggleBookmark() {
    if (bookmark) return remove(bookmark)
    if (place?.cfi) void sync.change([makeNote({
      bookId: book.id, type: 'BOOKMARK', color: 'bookmark', locator: place.cfi, text: '', chapter: place.tocLabel ?? '',
      chapterHref: place.tocHref ?? '', note: '', question: '',
    })])
  }

  function act(action: ReaderAction) {
    const engine = opened && host.current?.engine
    if (action === 'close') {
      if (!passage) return leave()
      setPassage(null)
      return engine?.clearSelection()
    }
    if (!engine) return
    time.current?.active(Date.now())
    if (Moves.includes(action)) moved.current = true
    switch (action) {
      case 'left': return engine.goLeft()
      case 'right': return engine.goRight()
      case 'next': return engine.next()
      case 'previous': return engine.prev()
      case 'bars': return setBars(shown => !shown)
      case 'contents': return setSheet({ kind: 'contents' })
      case 'search': return setSheet({ kind: 'search' })
      case 'fullScreen': return void toggleFullScreen()
    }
    if (!canMark) return
    if (action === 'bookmark') return toggleBookmark()
    if (!passage) return
    if (action === 'note') return setSheet({ kind: 'newNote', passage })
    if (action !== 'highlight' && action !== 'swiped') color.current = action
    void mark('HIGHLIGHT', color.current, passage)
  }
  const actNow = useRef(act)
  actNow.current = act
  const leave = () => leaveReader(book.id)
  const toggleFullScreen = () =>
    (document.fullscreenElement ? document.exitFullscreen() : root.current!.requestFullscreen()).catch(() => undefined)

  useLayoutEffect(() => {
    document.title = `${book.title || text.book.untitled} · Vayana`
    heading.current!.focus({ preventScroll: true })
  }, [])

  useEffect(() => {
    const pressed = (event: KeyboardEvent) => {
      if (latest.current.sheet || event.defaultPrevented) return
      const target = event.target as HTMLElement
      const action = actionOf(event)
      if (!action || (event.key === ' ' && target.closest('button'))) return
      // The slider needs its own keys.
      if (target.closest('input') && Moves.includes(action)) return
      if (isLetterKey(event) && !latest.current.settings.letterKeys) return
      event.preventDefault()
      actNow.current(action)
    }
    addEventListener('keydown', pressed)
    return () => removeEventListener('keydown', pressed)
  }, [])

  useEffect(() => {
    let gone = false
    moved.current = false
    const reader = host.current = new ReaderHost(pages.current!)
    aloud.current = new ReadAloud(reader.spoken, (state, problem) => {
      setSpeech({ state, problem, asked: false })
      time.current?.listen(Date.now(), state === 'playing')
    }, () => time.current?.active(Date.now()))
    reader.frame.title = words.pages
    reader.on('relocate', next => {
      setPlace(next)
      if (!moved.current || next.restored || !next.cfi) return
      time.current?.active(Date.now())
      const at = knownAt.current = Math.max(Date.now(), knownAt.current + 1)
      void latest.current.sync.change([
        { kind: 'position', at, book: book.id, hash: book.fileHash, locator: next.cfi, fraction: Math.min(Math.max(next.fraction, 0), 1) },
        ...timeRead(),
      ], 'later')
    })
    reader.on('action', action => {
      if (typeof action === 'string') actNow.current(action)
      else if (latest.current.settings.letterKeys) actNow.current(action.letter)
    })
    reader.on('annotationTapped', ({ annotationId }) => {
      const note = latest.current.notes.find(({ id }) => id === annotationId)
      if (note) setSheet({ kind: 'note', id: note.id })
    })
    reader.on('selection', selected => setPassage(selected?.cfi ? selected : null))
    reader.on('footnote', footnote => setSheet({ kind: 'footnote', ...footnote }))
    reader.on('externalLink', ({ href }) => setSheet({ kind: 'link', href }))
    reader.on('searchResults', ({ query, results }) => setSearch({ query, busy: false, results }))
    reader.on('error', ({ message }) => {
      if (message.startsWith('Search')) setSearch(({ query }) => ({ query, busy: false, results: null, failed: true }))
    })
    reader.on('fontSizeStep', ({ direction }) => change({ fontSize: latest.current.settings.fontSize + Ranges.fontSize.step * direction }))
    reader.on('pdfPasswordRequired', ({ incorrect }) => setSheet({ kind: 'password', incorrect }))

    /** A scanned page can be read before its words are here. They are laid over it as soon as they are. */
    let recognized: PageText | null = null
    async function addText() {
      recognized = await recognizedText(store, session, book.fileHash, library.commit)
      if (gone || !recognized) return
      await reader.engine.refreshRecognizedText()
      reader.mark(latest.current.marks)
    }
    async function open() {
      const file = await bookFile(store, session, book, library.commit)
      if (gone) return
      const isPdf = file.type === 'application/pdf'
      const result = await reader.open(file, null, null, isPdf ? { key: book.fileHash, page: async index => await recognized?.(index) ?? null } : undefined).catch(() => { throw new Error(words.broken) })
      if (gone) return
      const { settings, colors, slide, marks } = latest.current
      // Double clicks zoom a PDF page. In other books they select a word, which the browser does by itself.
      reader.engine.setReaderControlsGesture(3, false, !result.fixedLayout)
      reader.style(settings, colors, slide)
      if (book.locator && book.percent > 0.001) await goToPlace(book, isPdf)
      if (gone) return
      reader.mark(marks)
      setSheet(null)
      setOpened(result)
      time.current = new ReadingTime(Date.now())
      if (isPdf) void addText().catch(() => { if (!gone) setTextFailed(true) })
    }
    open().catch(error => {
      if (gone) return
      setSheet(null)
      setProblem(error instanceof BookFileError ? words.notABook : (error as Error).message === words.broken ? words.broken : describe(error))
    })
    return () => {
      gone = true
      aloud.current?.stop()
      host.current = null
      reader.close()
    }
  }, [attempt, book.file!.id])

  useEffect(() => {
    // Someone who listens need not look.
    const look = (present: boolean) => time.current?.update(Date.now(), present || aloud.current?.state === 'playing')
    const tick = () => {
      look(document.visibilityState === 'visible' && document.hasFocus())
      void latest.current.sync.change(timeRead(), 'later')
    }
    // The last moment that is sure to come: a closed tab does not say goodbye.
    const stop = () => {
      look(false)
      void latest.current.sync.change(timeRead(), 'soon')
    }
    const hidden = () => document.visibilityState === 'hidden' ? stop() : tick()
    const timer = setInterval(tick, Tick)
    document.addEventListener('visibilitychange', hidden)
    addEventListener('pagehide', stop)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', hidden)
      removeEventListener('pagehide', stop)
      stop()
    }
  }, [])

  useEffect(() => {
    if (opened) host.current?.style(settings, colors, slide)
  }, [opened, settings, colors.background, slide])
  useEffect(() => {
    if (opened) host.current?.mark(marks)
  }, [opened, marks])

  useEffect(() => {
    if (sheet?.kind !== 'notes' || opened!.fixedLayout) return
    void host.current!.lost(notes.filter(({ popular }) => !popular)).then(setLost)
  }, [sheet?.kind])

  /** Closes the sheet and turns to [href], a chapter or a CFI. */
  function go(href: string) {
    setSheet(null)
    aloud.current!.stop() // it would turn back to where it was
    moved.current = true
    host.current!.engine.goToHref(href)
  }
  function find(query: string) {
    const { engine } = host.current!
    if (query) engine.search(query)
    else engine.clearSearch()
    setSearch({ query, busy: Boolean(query), results: null })
  }

  const [, redraw] = useState(0)
  const elsewhere = opened && place && book.placeAt > knownAt.current && book.locator && Math.abs(book.percent - place.fraction) > 0.001
  function answer(follow: boolean) {
    knownAt.current = book.placeAt
    if (follow) {
      aloud.current!.stop()
      void goToPlace(book, book.format === 'PDF')
    }
    redraw(count => count + 1)
  }
  const device = elsewhere ? view.sessions.find(({ bookId, endedAt, device }) =>
    bookId === book.id && device && Math.abs(endedAt - book.placeAt) < SameSitting)?.device ?? '' : ''

  const close = () => setSheet(null)
  const selectedWord = passage && (wordIn(passage.selectedText) ?? phraseIn(passage.selectedText))
  const shownNote = sheet?.kind === 'note' && notes.find(({ id }) => id === sheet.id)
  const style = { '--page': colors.background, '--ink': colors.ink, colorScheme: colors.dark ? 'dark' : 'light' }
  const tool = (icon: keyof typeof Icons, label: string, onClick: () => void) => (
    <button type="button" class="tool" aria-label={label} title={label} disabled={!opened} onClick={onClick}><Icon name={icon} /></button>
  )
  return (
    <div class={bars ? 'reader' : 'reader bare'} ref={root} style={style}>
      <div class="bar" role="toolbar" aria-label={text.nav.label}>
        <button type="button" class="tool" aria-label={words.back} title={words.back} onClick={leave}><Icon name="back" /></button>
        <h1 ref={heading} tabIndex={-1}>{book.title || text.book.untitled}</h1>
        {tool('contents', words.contents, () => setSheet({ kind: 'contents' }))}
        {tool('search', words.search, () => setSheet({ kind: 'search' }))}
        {tool('notes', words.notes, () => setSheet({ kind: 'notes' }))}
        {canMark && <button type="button" class="tool" aria-label={words.bookmark} title={words.bookmark} aria-pressed={Boolean(bookmark)}
          disabled={!opened} onClick={toggleBookmark}><Icon name="bookmark" /></button>}
        {'speechSynthesis' in window && <button type="button" class="tool" aria-label={text.aloud.title} title={text.aloud.title}
          aria-pressed={speech.state !== 'off'} disabled={!opened} onClick={readAloud}><Icon name="aloud" /></button>}
        {tool('appearance', words.appearance, () => setSheet({ kind: 'appearance' }))}
        {document.fullscreenEnabled && tool('fullScreen', words.fullScreen, () => void toggleFullScreen())}
      </div>
      <main class={opened ? 'pages' : 'pages closed'} ref={pages} />
      {!opened && (
        <div class="opening">
          {problem ? (
            <div role="alert">
              <p>{problem}</p>
              <button type="button" onClick={() => {
                setProblem(null)
                setAttempt(attempt + 1)
              }}>{text.tryAgain}</button>
            </div>
          ) : <p role="status">{words.opening}</p>}
        </div>
      )}
      {(canMark || selectedWord) && passage && !sheet && (
        // Without taking the focus: some browsers would drop the selection, and with it these buttons.
        <div class="marks" role="toolbar" aria-label={words.selected} onMouseDown={event => event.preventDefault()}
          style={(passage.bottom ?? 1) < 0.6 ? { top: `calc(3.5rem + ${passage.bottom! * 85}%)` } : { bottom: `calc(4.5rem + ${(1 - (passage.top ?? 0)) * 85}%)` }}>
          {canMark && Colors.map(name => (
            <button key={name} type="button" class={`swatch paint-${name}`} aria-label={words.highlight(text.notebook.colors[name]!)}
              title={words.highlight(text.notebook.colors[name]!)} onClick={() => act(name)} />
          ))}
          {canMark && <button type="button" class="quiet" onClick={() => void mark('UNDERLINE', 'yellow', passage)}>{words.underline}</button>}
          {canMark && <button type="button" class="quiet" onClick={() => act('note')}>{words.addNote}</button>}
          {selectedWord && <button type="button" class="quiet"
            onClick={() => setSheet({ kind: 'lookup', word: selectedWord, sentence: passage.selectedText })}>{text.dictionary.action}</button>}
        </div>
      )}
      {elsewhere && (
        <div class="offer" role="status">
          <p>{words.elsewhere(
            place.totalPages ? words.onPage(Math.max(1, Math.round(book.percent * place.totalPages))) : text.percent(book.percent), device, clock(book.placeAt))}</p>
          <button type="button" onClick={() => answer(true)}>{words.follow}</button>
          <button type="button" class="quiet" onClick={() => answer(false)}>{words.stay}</button>
        </div>
      )}
      {(speech.state !== 'off' || speech.asked || speech.problem) && (
        <AloudBar speech={speech} voices={voicesFor(voices, language)} voice={voice} rate={rate}
          onPlay={() => speech.state === 'paused' ? aloud.current!.resume() : readAloud()} onPause={() => aloud.current!.pause()}
          onStop={() => {
            aloud.current!.stop()
            setSpeech({ state: 'off', problem: null, asked: false })
          }} onVoice={voiceURI => speak({ [language]: voiceURI })} onRate={value => speak({ rate: value })} />
      )}
      <Footer place={opened && place} state={sync.problem ? text.state.failed : sync.waiting ? text.state.waiting : ''} onGo={fraction => {
        moved.current = true
        aloud.current!.stop()
        host.current!.engine.goToFraction(fraction)
      }} act={act} />
      {sheet && (
        <SheetView key={sheet.kind} title={sheetTitle(sheet)} side={['contents', 'search', 'notes', 'appearance'].includes(sheet.kind)} onClose={() => sheet.kind === 'password' ? leave() : close()}>
          {sheet.kind === 'contents' && (opened?.toc.length
            ? <Contents entries={opened.toc} here={place?.tocHref ?? null} go={go} /> : <p>{words.noContents}</p>)}
          {sheet.kind === 'search' && textFailed && <p class="hint">{words.recognizedFailed}</p>}
          {sheet.kind === 'lookup' && <Lookup word={sheet.word} sentence={sheet.sentence} language={languageOf(opened?.language)} book={book} />}
          {sheet.kind === 'search' && <SearchSheet search={search} find={find} go={go} />}
          {sheet.kind === 'notes' && (notes.some(note => !note.popular) ? (
            <ul class="notes">
              {notes.filter(note => !note.popular).map(note => (
                <NoteItem key={note.id} note={note}>
                  {lost.has(note.id) && <p><strong>{words.lost}</strong></p>}
                  <p class="actions">
                    {note.locator && !lost.has(note.id) && <button type="button" class="quiet" onClick={() => go(note.locator)}>{words.goTo}</button>}
                    {canMark && <button type="button" class="quiet" onClick={() => setSheet({ kind: 'note', id: note.id })}>{text.notebook.edit}</button>}
                  </p>
                </NoteItem>
              ))}
            </ul>
          ) : <p>{words.noNotes}</p>)}
          {sheet.kind === 'appearance' &&
            <Appearance settings={settings} fixed={opened!.fixedLayout} change={change} changed={Object.keys(own).length > 0} />}
          {sheet.kind === 'note' && shownNote && (canMark && !shownNote.popular
            ? <NoteEditor note={shownNote} onDone={close} /> : <ul class="notes"><NoteItem note={shownNote} /></ul>)}
          {sheet.kind === 'newNote' && <NewNote passage={sheet.passage} onSave={note => {
            close()
            void mark('NOTE', 'yellow', sheet.passage, note)
          }} />}
          {sheet.kind === 'footnote' && (
            <>
              <p class="prose">{sheet.text}</p>
              <button type="button" class="quiet" onClick={() => go(sheet.href)}>{words.goToFootnote}</button>
            </>
          )}
          {sheet.kind === 'link' && <><p>{sheet.href}</p><NewTabLink href={sheet.href}>{words.openLink}</NewTabLink></>}
          {sheet.kind === 'password' && <Password incorrect={sheet.incorrect} onOpen={password => {
            setSheet(null)
            host.current!.engine.providePdfPassword(password)
          }} />}
        </SheetView>
      )}
    </div>
  )
}

const Icons = {
  back: 'M19 12H5M11 6l-6 6 6 6',
  contents: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
  search: 'M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM15.5 15.5 20 20',
  notes: 'M5 4h14v11l-5 5H5zM14 20v-5h5M8 8h8M8 12h5',
  appearance: 'M3 18 8 6l5 12M5 14h6M14 18l3.5-8 3.5 8M15.2 15.5h4.6',
  bookmark: 'M7 4h10v16l-5-4-5 4z',
  fullScreen: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
  aloud: 'M4 10v4h4l5 4V6L8 10zM16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11',
  previous: 'M15 5l-7 7 7 7',
  next: 'M9 5l7 7-7 7',
}
const Icon = ({ name }: { name: keyof typeof Icons }) => <svg viewBox="0 0 24 24" aria-hidden="true"><path d={Icons[name]} /></svg>

function Footer({ place, state, onGo, act }: { place: Place | null; state: string; onGo: (fraction: number) => void; act: (action: ReaderAction) => void }) {
  const [dragged, setDragged] = useState<number | null>(null)
  const fraction = dragged ?? place?.fraction ?? 0
  const page = place?.currentPage && place.totalPages && dragged === null
    ? words.page(place.currentPage, place.totalPages, place.totalPagesEstimated) : null
  const where = [page, text.percent(fraction), place?.tocLabel].filter(Boolean).join(' · ')
  return (
    <div class="bar foot">
      <button type="button" class="tool" aria-label={words.previous} title={words.previous} disabled={!place} onClick={() => act('previous')}>
        <Icon name="previous" />
      </button>
      <div>
        <input type="range" min="0" max="1000" aria-label={words.position} aria-valuetext={where} disabled={!place}
          value={Math.round(fraction * 1000)}
          onInput={event => setDragged(Number(event.currentTarget.value) / 1000)}
          onChange={event => {
            setDragged(null)
            onGo(Number(event.currentTarget.value) / 1000)
          }} />
        <p>{place && [where, state].filter(Boolean).join(' · ')}</p>
      </div>
      <button type="button" class="tool" aria-label={words.next} title={words.next} disabled={!place} onClick={() => act('next')}>
        <Icon name="next" />
      </button>
    </div>
  )
}

const sheetTitle = (sheet: Sheet): string => sheet.kind === 'lookup' ? text.dictionary.title(sheet.word) : ({
  contents: words.contents, search: words.search, notes: words.notes, appearance: words.appearance,
  note: words.note, newNote: words.addNote, footnote: words.footnote, link: words.link, password: words.password,
})[sheet.kind]

/** Some browsers only list their voices a while after they were first asked. */
function useVoices(): SpeechSynthesisVoice[] {
  const list = () => window.speechSynthesis?.getVoices() ?? []
  const [voices, setVoices] = useState(list)
  useEffect(() => {
    if (!window.speechSynthesis) return
    const changed = () => setVoices(list())
    changed()
    speechSynthesis.addEventListener?.('voiceschanged', changed)
    return () => speechSynthesis.removeEventListener?.('voiceschanged', changed)
  }, [])
  return voices
}

function AloudBar({ speech, voices, voice, rate, onPlay, onPause, onStop, onVoice, onRate }: {
  speech: { state: AloudState; problem: AloudProblem | null }; voices: SpeechSynthesisVoice[]; voice: SpeechSynthesisVoice | null; rate: number
  onPlay: () => void; onPause: () => void; onStop: () => void; onVoice: (voiceURI: string) => void; onRate: (rate: number) => void
}) {
  const names = text.aloud
  const playing = speech.state === 'playing'
  const options = voices.map(({ voiceURI, name, localService }): [string, string] => [voiceURI, localService ? name : names.online(name)])
  return (
    <div class="offer aloud" role="group" aria-label={names.title}>
      <div role="status">
        {speech.problem ? <p>{names.problems[speech.problem]}</p>
          : voices.length === 0 ? <p><b>{names.noVoice}.</b> {names.noVoiceBody}</p> : !voice && <p>{names.onlyOnline}</p>}
      </div>
      <button type="button" disabled={!voice} onClick={playing ? onPause : onPlay}>{playing ? names.pause : names.play}</button>
      <button type="button" class="quiet" onClick={onStop}>{speech.state === 'off' ? words.close : names.stop}</button>
      {voices.length > 0 && <Select id="voice" label={names.voice} value={voice?.voiceURI ?? ''}
        options={voice ? options : [['', names.choose], ...options]} onChange={onVoice} />}
      <Select id="speed" label={names.speed} value={String(rate)} options={Rates.map(one => [String(one), `${one}×`])} onChange={value => onRate(Number(value))} />
    </div>
  )
}

function NewNote({ passage, onSave }: { passage: Passage; onSave: (note: string) => void }) {
  function submit(event: TargetedSubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    onSave(String(new FormData(event.currentTarget).get('note')))
  }
  return (
    <form onSubmit={submit}>
      <blockquote class="passage">{passage.selectedText}</blockquote>
      <NoteText required />
      <div class="actions"><button type="submit">{text.notebook.save}</button></div>
    </form>
  )
}

function Contents({ entries, here, go }: { entries: TocEntry[]; here: string | null; go: (href: string) => void }) {
  const list = useRef<HTMLUListElement>(null)
  useLayoutEffect(() => list.current!.querySelector<HTMLElement>('[aria-current]')?.focus(), [])
  return (
    <ul class="toc" ref={list}>
      {entries.map((entry, index) => (
        <li key={index}>
          <button type="button" aria-current={entry.href === here ? 'true' : undefined} disabled={!entry.href}
            onClick={() => go(entry.href)}>{entry.label}</button>
          {entry.children.length > 0 && <Contents entries={entry.children} here={here} go={go} />}
        </li>
      ))}
    </ul>
  )
}

function SearchSheet({ search, find, go }: {
  search: { query: string; busy: boolean; results: Results | null; failed?: boolean }; find: (query: string) => void; go: (href: string) => void
}) {
  const { query, busy, results, failed } = search
  function submit(event: TargetedSubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    find(String(new FormData(event.currentTarget).get('query')).trim())
  }
  return (
    <>
      <form onSubmit={submit}>
        <input class="search" type="search" name="query" aria-label={words.searchLabel} placeholder={words.searchLabel} defaultValue={query} autofocus />
      </form>
      <p class="hint" role="status">
        {busy ? words.searching : failed ? words.searchFailed : results && words.found(results.length)}
        {results && results.length > ResultsShown && ` ${words.firstResults(ResultsShown)}`}
      </p>
      {query && <button type="button" class="quiet" onClick={() => find('')}>{words.clearSearch}</button>}
      <ul class="toc">
        {results?.slice(0, ResultsShown).map(({ cfi, excerpt, tocLabel }, index) => (
          <li key={index}><button type="button" onClick={() => go(cfi)}>{excerpt}<span class="hint">{tocLabel}</span></button></li>
        ))}
      </ul>
    </>
  )
}

function Appearance({ settings, fixed, change, changed }: {
  settings: ReaderSettings; fixed: boolean; changed: boolean; change: (changes: Partial<ReaderSettings> | null) => void
}) {
  const names = text.appearance
  const range = (name: keyof typeof Ranges, shown: string) => (
    <span class="select">
      <label for={name}>{names[name]}: {shown}</label>
      <input id={name} type="range" {...Ranges[name]} value={settings[name]} aria-valuetext={shown}
        onInput={event => change({ [name]: Number(event.currentTarget.value) })} />
    </span>
  )
  const check = (name: 'bookFonts' | 'oneColumn' | 'fitWidth' | 'cropMargins' | 'letterKeys') =>
    <label class="tick"><input type="checkbox" checked={settings[name]} onChange={() => change({ [name]: !settings[name] })} /> {names[name]}</label>
  return (
    <div class="appearance">
      <Select id="theme" label={names.theme} value={settings.theme} options={Object.entries(names.themes)}
        onChange={theme => change({ theme: theme as ReaderSettings['theme'] })} />
      {fixed ? <>{check('fitWidth')}{check('cropMargins')}</> : (
        <>
          <Select id="font" label={names.font} value={settings.font} options={Object.entries(names.fonts)}
            onChange={font => change({ font: font as ReaderSettings['font'] })} />
          {range('fontSize', `${settings.fontSize}%`)}
          {range('lineHeight', settings.lineHeight.toFixed(1))}
          {range('margin', `${settings.margin}%`)}
          {check('bookFonts')}
          {check('oneColumn')}
        </>
      )}
      {check('letterKeys')}
      {changed && <button type="button" class="quiet" onClick={() => change(null)}>{names.reset}</button>}
    </div>
  )
}

function Password({ incorrect, onOpen }: { incorrect: boolean; onOpen: (password: string) => void }) {
  function submit(event: TargetedSubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    onOpen(String(new FormData(event.currentTarget).get('password')))
  }
  return (
    <form onSubmit={submit}>
      <div role="alert">{incorrect && <p class="alert">{words.wrongPassword}</p>}</div>
      <div class="field">
        <label for="pdf-password">{words.passwordLabel}</label>
        <input id="pdf-password" name="password" type="password" autocomplete="off" required autofocus />
      </div>
      <div class="actions"><button type="submit">{words.open}</button></div>
    </form>
  )
}
