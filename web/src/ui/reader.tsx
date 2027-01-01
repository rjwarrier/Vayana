/** Reading a book: the pages, and the bars and sheets around them. */
import type { TargetedSubmitEvent } from 'preact'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
import { sends } from '../flags.ts'
import { Colors, statusOf, type Book, type Note, type NoteType } from '../library/books.ts'
import { languageOf, phraseIn, wordIn } from '../library/dictionary.ts'
import { BookFileError, bookFile } from '../library/files.ts'
import { dueCards } from '../library/words.ts'
import { joinable, makeNote, markPassage } from '../library/notes.ts'
import { recognizedText, type PageText } from '../library/recognized.ts'
import { actionOf, isLetterKey, type ReaderAction } from '../reader/actions.ts'
import { Pitches, pickVoice, Rates, ReadAloud, voicesFor, type AloudProblem, type AloudState } from '../reader/aloud.ts'
import type { EngineAnnotation, ReaderEvents, TocEntry } from '../reader/engine.ts'
import { ReaderHost } from '../reader/host.ts'
import { addPace, paceFactor, PaceTracker, savedPace, savePace } from '../reader/pace.ts'
import { isFrench, pronouncer, savedCorrections } from '../reader/pronounce.ts'
import { pageColors, Ranges, readerSettings, type ReaderSettings } from '../reader/style.ts'
import type { Store } from '../store/db.ts'
import { ReadingTime } from '../reader/time.ts'
import type { Session } from '../sync/connection.ts'
import type { Change } from '../sync/draft.ts'
import { originOf, type Library } from '../sync/library.ts'
import { readingPresets } from '../library/plans.ts'
import { colorBars, useDark, useTheme } from '../theme.ts'
import { text } from '../text.ts'
import { useLibrary } from './books.tsx'
import { Lookup } from './lookup.tsx'
import { NoteEditor, NoteItem, NoteText } from './notebook.tsx'
import { describe, Icon, moment, NewTabLink, Sheet as SheetView, useMedia } from './parts.tsx'
import { ownFonts, useOwnFonts } from './fonts.ts'
import { AloudBar, ChapterWords, Finished, Journal, Pronunciations, Translate } from './reader-extras.tsx'
import { SettingsKey, stored } from './reader-store.ts'
import { GoToPage, Icons, Panels, ProgressPanel, Recap, Signs, Style, Tools, type Panel, type Place } from './reader-tools.tsx'
import { bookLink, goBack, passageInAddress } from './router.ts'
import { quoteCard, ShareCard } from './share.tsx'
import type { Sync } from './sync.ts'

declare const __VERSION__: string
declare const __COMMIT__: string

const words = text.reader
/** The builds of the app and the browser: another one can lay a book out differently. */
const CountStamp = `${__VERSION__} ${__COMMIT__} ${navigator.userAgent}`
/** What was chosen for single books, by their id. */
const BooksKey = 'vayana.reader.books'
/** What a book can have of its own on Android. */
/** A book whose own style is from before margins in pixels has its percentage, not the pixels of the other books. */
const OldSides = { left: null, right: null }
const OfBook = ['fontSize', 'lineHeight', 'font', 'margin', 'left', 'right', 'rotation']
/** How long the signs stay after a tap. */
const SignsShown = 7_000
const VoiceKey = 'vayana.voice'
/** Which list is beside the book. */
const SideKey = 'vayana.reader.side'
/** How long the engine may take to say what a pencil went over. */
const PencilWait = 1_500
const Tick = 5_000
/** A place and a session that end this close together come from the same device. */
const SameSitting = 10 * 60_000
const ResultsShown = 200
/** A longer passage is on one page only, and that is the one it was chosen on. */
const MaxSearched = 120
const Paints: Record<string, string> = { yellow: '#F6C453', green: '#7BAE7F', blue: '#5B8DEF', pink: '#D77FA1' }

const Moves: ReaderAction[] = ['left', 'right', 'next', 'previous', 'swiped']

type Results = ReaderEvents['searchResults']['results']
type Passage = NonNullable<ReaderEvents['selection']>
type Popup =
  | { kind: 'note'; id: string }
  | { kind: 'newNote'; passage: Passage }
  | { kind: 'lookup'; word: string; sentence: string }
  | { kind: 'footnote'; text: string; href: string }
  | { kind: 'link'; href: string }
  | { kind: 'password'; incorrect: boolean }
  | { kind: 'share' | 'translate'; passage: string }
  | { kind: 'words' | 'journal' | 'finished' | 'pronounce' }
type Sheet = { kind: Panel | 'page' } | Popup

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
  const timeStored = useRef('')
  const turnedTo = useRef<string | null>(null)
  const [opened, setOpened] = useState<ReaderEvents['opened'] | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [place, setPlace] = useState<Place | null>(null)
  const [sheet, setSheet] = useState<Sheet | null>(null)
  /** The signs over the page, after a tap. [held]: something is at them. */
  const [signs, setSigns] = useState(true)
  const [held, setHeld] = useState(false)
  const lastPanel = useRef<Panel>('appearance')
  const [recap, setRecap] = useState(true)
  const [readBefore] = useState(book.lastReadAt)
  /** Where the user was before a jump. */
  const [origin, setOrigin] = useState<string | null>(null)
  const tocPages = useRef<Record<string, number>>({})
  const [passage, setPassage] = useState<Passage | null>(null)
  const color = useRef<string>('yellow')
  /** The place that selecting has highlighted, as it is told of more than once. */
  const autoMarked = useRef<string | null>(null)
  const fonts = useOwnFonts(store)
  const [lost, setLost] = useState<ReadonlySet<string>>(new Set())
  const [search, setSearch] = useState<{ query: string; busy: boolean; results: Results | null; failed?: boolean }>({ query: '', busy: false, results: null })
  const [own, setOwn] = useState(() => stored(SettingsKey))
  const [ofBook, setOfBook] = useState(() => (stored(BooksKey)[book.id] ?? {}) as Record<string, unknown>)
  const [textFailed, setTextFailed] = useState(false)
  const aloud = useRef<ReadAloud>(null)
  const [speech, setSpeech] = useState<{ state: AloudState; problem: AloudProblem | null; asked: boolean }>({ state: 'off', problem: null, asked: false })
  const voices = useVoices()
  const [spoken, setSpoken] = useState(() => stored(VoiceKey))
  const [sleep, setSleep] = useState(0)
  const [corrections, setCorrections] = useState(() => savedCorrections(book.id))
  const pace = useRef(savedPace())
  const tracker = useRef(new PaceTracker())
  /** While a pencil draws, and until the words under it are known. */
  const pencil = useRef<'off' | 'draws' | 'lifted'>('off')
  const drawnOver = useRef<Passage | null>(null)
  const [side, setSide] = useState(() => localStorage.getItem(SideKey) === 'contents' ? 'contents' : 'notes')
  /** Said once by the engine, and asked once nothing else is open. */
  const [ended, setEnded] = useState(false)
  const [wasFinished] = useState(() => statusOf(book, view.finishedFrom) === 'finished')

  const settings = useMemo(() => readerSettings(library.settings, { ...own, ...ofBook.own ? OldSides : {}, ...ofBook }), [library.settings, own, ofBook])
  const colors = pageColors(settings.theme, useDark())
  const wide = useMedia('(min-width: 60rem) and (orientation: landscape)') && settings.notesBeside
  const slide = useTheme()[3] === 'full' && settings.slide
  const notes = useMemo(() => view.notes.filter(note => note.bookId === book.id && !(note.type === 'NOTE' && note.color === 'journal'))
    .sort((a, b) => a.createdAt - b.createdAt), [view, book.id])
  const marks = useMemo(() => notes.filter(note => note.type !== 'BOOKMARK').map(toMark), [notes])
  // For listeners that outlive the drawing they were made in.
  const latest = useRef({ settings, colors, slide, fonts, notes, marks, sheet, sync, session })
  latest.current = { settings, colors, slide, fonts, notes, marks, sheet, sync, session }
  const canMark = sends.has('annotation')
  const canSpeak = 'speechSynthesis' in window
  const language = languageOf(opened?.language) ?? languageOf(navigator.language) ?? 'en'
  const voice = pickVoice(voices, language, spoken[language])
  // Android's, until another is chosen here.
  const rateOf = (chosen: Record<string, unknown>) => Rates.find(one => one === Number(chosen.rate ?? library.settings['reader.read_aloud_rate'])) ?? 1
  const pitchOf = (chosen: Record<string, unknown>) => {
    const wanted = Number(chosen.pitch ?? library.settings['reader.read_aloud_pitch'])
    return Pitches.find(one => Math.abs(one - wanted) < 0.01) ?? 1
  }
  const [rate, pitch] = [rateOf(spoken), pitchOf(spoken)]

  /** From the selected words, or from the top of the page. Without a voice, the bar asks for one first. */
  function readAloud() {
    if (speech.state !== 'off') return aloud.current!.stop()
    if (!voice) return setSpeech({ state: 'off', problem: null, asked: true })
    const from = passage?.cfi ?? null
    host.current!.engine.clearSelection()
    setPassage(null)
    aloud.current!.use(voice, rate, pitch)
    moved.current = true
    void aloud.current!.start(from)
  }
  function speak(changes: Record<string, unknown>) {
    const next = { ...stored(VoiceKey), ...changes }
    localStorage.setItem(VoiceKey, JSON.stringify(next))
    setSpoken(next)
    const chosen = pickVoice(voices, language, next[language])
    if (chosen) aloud.current!.use(chosen, rateOf(next), pitchOf(next))
  }

  const forBook = Boolean(ofBook.own)
  function keepOfBook(next: Record<string, unknown>) {
    const { [book.id]: _, ...others } = stored(BooksKey)
    localStorage.setItem(BooksKey, JSON.stringify(Object.keys(next).length ? { ...others, [book.id]: next } : others))
    setOfBook(next)
  }
  function change(changes: Partial<ReaderSettings> | null) {
    const mine = (stored(BooksKey)[book.id] ?? {}) as Record<string, unknown>
    const here = ([name]: [string, unknown]) => name === 'rotation' || (Boolean(mine.own) && OfBook.includes(name))
    const all = Object.entries(changes ?? {})
    const next = changes ? { ...stored(SettingsKey), ...Object.fromEntries(all.filter(one => !here(one))) } : {}
    localStorage.setItem(SettingsKey, JSON.stringify(next))
    setOwn(next)
    if (!changes) keepOfBook({})
    else if (all.some(here)) keepOfBook({ ...mine, ...Object.fromEntries(all.filter(here)) })
  }
  /** A style of its own starts as the book looks now. */
  function styleBook(start: boolean) {
    const { fontSize, lineHeight, font, margin, left, right, rotation } = settings
    keepOfBook({ ...rotation && { rotation }, ...start && { own: true, fontSize, lineHeight, font, margin, left, right } })
  }

  /** The time read so far, to be stored: with it closing the browser loses a few seconds at most. */
  function timeRead(): Change[] {
    const read = time.current?.session()
    // Nothing new to store: the Kindle counts only at a turn or a pause.
    if (!read || read.syncId + String(read.endedAt) === timeStored.current) return []
    timeStored.current = read.syncId + String(read.endedAt)
    return [{ kind: 'session', at: read.endedAt as number, session: {
      ...read, bookSyncId: book.id, bookFileHash: book.fileHash, deviceName: latest.current.session.connection.deviceName,
    } }]
  }
  /** Starts or stops the time, by whether the book is in front. */
  function look() {
    const { sync } = latest.current
    if (aloud.current?.state === 'playing' || (document.visibilityState === 'visible' && document.hasFocus() && !sync.shown)) {
      return time.current?.resume(Date.now())
    }
    time.current?.pause(Date.now())
    tracker.current.reset()
    void sync.change(timeRead(), 'later')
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
  const markNow = useRef(mark)
  markNow.current = mark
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
    if (Moves.includes(action)) moved.current = true
    switch (action) {
      case 'left': return engine.goLeft()
      case 'right': return engine.goRight()
      case 'next': return engine.next()
      case 'previous': return engine.prev()
      case 'bars':
        if (speech.state === 'playing') aloud.current!.pause()
        // A second tap while they are there opens the tools: as on Android, that makes a double tap.
        else if (signs || !settings.autoHide) openTools()
        setSigns(true)
        return
      case 'contents': return openTools('contents')
      case 'search': return openTools('search')
      case 'style': return openTools('appearance')
      case 'fullScreen': return void toggleFullScreen()
    }
    if (!canMark) return
    if (action === 'bookmark') return toggleBookmark()
    if (!passage) return
    if (action === 'note') return setSheet({ kind: 'newNote', passage })
    if (action !== 'highlight' && action !== 'swiped') color.current = action
    void mark('HIGHLIGHT', color.current, passage)
  }
  function openTools(panel = lastPanel.current) {
    lastPanel.current = panel
    setRecap(false)
    setSheet({ kind: panel })
  }
  const actNow = useRef(act)
  actNow.current = act
  const leave = () => goBack(bookLink(book.id))
  const toggleFullScreen = () =>
    (document.fullscreenElement ? document.exitFullscreen() : root.current!.requestFullscreen()).catch(() => undefined)

  useLayoutEffect(() => {
    document.title = `${book.title || text.book.untitled} · Vayana`
    heading.current!.focus({ preventScroll: true })
    // Allowed only right after a click, such as the one that opened the book. Leaving the page ends it.
    if (settings.fullScreen && !document.fullscreenElement) void root.current!.requestFullscreen?.().catch(() => undefined)
  }, [])

  useEffect(() => {
    const pressed = (event: KeyboardEvent) => {
      if (latest.current.sheet || latest.current.sync.shown || event.defaultPrevented) return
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
    }, () => time.current?.spoken(Date.now()))
    reader.frame.title = words.pages
    reader.on('relocate', next => {
      if (next.tocPages) tocPages.current = next.tocPages
      // A voice has its own pace.
      const sample = moved.current && !next.restored && aloud.current?.state === 'off' ? tracker.current.turned(next.bookMinutesLeft, Date.now()) : null
      if (sample) savePace(pace.current = addPace(pace.current, sample))
      const factor = latest.current.settings.personalPace ? paceFactor(pace.current) : 1
      const left = (minutes: number | null) => minutes && Math.max(Math.ceil(minutes * factor), 1)
      setPlace({ ...next, chapterMinutesLeft: left(next.chapterMinutesLeft), bookMinutesLeft: left(next.bookMinutesLeft) })
      const same = next.cfi === turnedTo.current
      turnedTo.current = next.cfi
      if (!moved.current || next.restored || !next.cfi) return
      if (!same) time.current?.turn(Date.now())
      const at = knownAt.current = Math.max(Date.now(), knownAt.current + 1)
      void latest.current.sync.change([
        { kind: 'position', at, book: book.id, hash: book.fileHash, locator: next.cfi, fraction: Math.min(Math.max(next.fraction, 0), 1) },
        ...timeRead(),
      ], 'later')
    })
    reader.on('action', action => {
      if (typeof action === 'string') actNow.current(action)
      else if ('pencil' in action) {
        pencil.current = action.pencil
        if (action.pencil === 'draws') drawnOver.current = null
        else if (drawnOver.current) markDrawn(drawnOver.current)
        else setTimeout(() => { if (pencil.current === 'lifted') pencil.current = 'off' }, PencilWait)
      } else if ('edge' in action) {
        if (latest.current.settings.taps === 'THREE_ZONE') actNow.current(action.edge)
      } else if (latest.current.settings.letterKeys) actNow.current(action.letter)
    })
    function markDrawn(passage: Passage) {
      pencil.current = 'off'
      drawnOver.current = null
      if (canMark) void markNow.current('HIGHLIGHT', color.current, passage)
      else setPassage(passage)
    }
    reader.on('annotationTapped', ({ annotationId }) => {
      const note = latest.current.notes.find(({ id }) => id === annotationId)
      if (note) setSheet({ kind: 'note', id: note.id })
    })
    reader.on('selection', selected => {
      const passage = selected?.cfi ? selected : null
      if (pencil.current === 'draws') return void (drawnOver.current = passage)
      if (pencil.current === 'lifted' && passage) return markDrawn(passage)
      setPassage(passage)
      if (!passage) autoMarked.current = null
      // A single word is there to be looked up, as on Android.
      if (!passage || !canMark || !latest.current.settings.autoMark || passage.cfi === autoMarked.current || wordIn(passage.selectedText)) return
      autoMarked.current = passage.cfi
      void markNow.current('HIGHLIGHT', color.current, passage)
    })
    reader.on('storyEnd', () => {
      if (moved.current && !wasFinished && sends.has('status') && book.fileHash) setEnded(true)
    })
    reader.on('footnote', footnote => setSheet({ kind: 'footnote', ...footnote }))
    reader.on('externalLink', ({ href }) => setSheet({ kind: 'link', href }))
    reader.on('searchResults', ({ query, results }) => setSearch({ query, busy: false, results }))
    reader.on('error', ({ message }) => {
      if (message.startsWith('Search')) setSearch(({ query }) => ({ query, busy: false, results: null, failed: true }))
    })
    reader.on('fontSizeStep', ({ direction }) => change({ fontSize: latest.current.settings.fontSize + Ranges.fontSize.step * direction }))
    reader.on('pageCounts', ({ book: counted, layout, counts }) => {
      // The address of a font of the user's own is new each time, so such a layout would never be found again.
      if (!layout.includes('blob:')) void store.putPageCounts(session.github.id, counted, CountStamp, { layout, counts }).catch(() => undefined)
    })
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
      const [file, fonts, layouts] = await Promise.all([
        bookFile(store, session, book, library.commit), ownFonts(store), store.pageCounts(book.fileHash, CountStamp).catch(() => []),
      ])
      if (gone) return
      const isPdf = file.type === 'application/pdf'
      const result = await reader.open(file, null, book.fileHash ? { book: book.fileHash, layouts } : null, isPdf ? { key: book.fileHash, page: async index => await recognized?.(index) ?? null } : undefined).catch(() => { throw new Error(words.broken) })
      if (gone) return
      const { settings, colors, slide, marks } = latest.current
      // Double clicks zoom a PDF page. In other books they select a word, which the browser does by itself.
      reader.engine.setReaderControlsGesture(3, false, !result.fixedLayout)
      reader.style(settings, colors, slide, fonts)
      if (book.locator && book.percent > 0.001) await goToPlace(book, isPdf)
      if (gone) return
      reader.mark(marks)
      const passage = passageInAddress()
      if (passage) {
        if (book.locator.startsWith('epubcfi(')) setOrigin(book.locator)
        reader.engine.goToHref(passage)
      }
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
    // Not the id of the file: that is a new one once a book from this browser is uploaded, and the book must stay open.
  }, [attempt, book.fileHash])

  useEffect(() => {
    latest.current.sync.reading(true)
    const stop = () => {
      // Someone who listens need not look.
      if (document.visibilityState === 'visible' || aloud.current?.state !== 'playing') time.current?.pause(Date.now())
      void latest.current.sync.change(timeRead(), 'left')
    }
    // The last moment that is sure to come: a closed tab does not say goodbye.
    const hidden = () => document.visibilityState === 'hidden' ? stop() : look()
    // The focus is nowhere for a moment while it moves into the page.
    const later = () => void setTimeout(look)
    const timer = setInterval(look, Tick)
    document.addEventListener('visibilitychange', hidden)
    addEventListener('pagehide', stop)
    addEventListener('blur', later)
    addEventListener('focus', later)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', hidden)
      removeEventListener('pagehide', stop)
      removeEventListener('blur', later)
      removeEventListener('focus', later)
      latest.current.sync.reading(false)
      stop()
    }
  }, [])
  // As on the Kindle, a sync in front of the page is no reading.
  useEffect(look, [sync.shown])

  useEffect(() => {
    aloud.current!.pronounce = pronouncer(corrections, language === 'en', isFrench(book.tags))
  }, [attempt, corrections, language])
  const silent = speech.state === 'off'
  useEffect(() => {
    if (silent) return setSleep(0)
    if (!sleep) return
    const timer = setTimeout(() => aloud.current!.stop(), sleep * 60_000)
    return () => clearTimeout(timer)
  }, [silent, sleep])

  useEffect(() => {
    if (opened) host.current?.style(settings, colors, slide, fonts)
  }, [opened, settings, colors.background, slide, fonts])
  useEffect(() => {
    if (opened) host.current?.mark(marks)
  }, [opened, marks])

  useEffect(() => {
    colorBars(colors.background)
    return () => colorBars(null)
  }, [colors.background])

  const beside = Boolean(opened) && wide && settings.notesOpen
  const listed = beside && side === 'notes' || sheet?.kind === 'notes' || sheet?.kind === 'bookmarks'
  useEffect(() => {
    if (!listed || opened!.fixedLayout) return
    void host.current?.lost(notes.filter(({ popular }) => !popular)).then(setLost)
  }, [listed, notes])

  const free = !sheet && !passage
  useEffect(() => {
    if (!ended || !free || sync.shown) return
    setEnded(false)
    setSheet({ kind: 'finished' })
  }, [ended, free, sync.shown])
  useEffect(() => {
    if (!opened || !signs || held || !free || !settings.autoHide) return
    const timer = setTimeout(() => setSigns(false), SignsShown)
    return () => clearTimeout(timer)
  }, [Boolean(opened), signs, held, free, settings.autoHide])

  useEffect(() => {
    if (!settings.keepAwake || !navigator.wakeLock) return
    let lock: WakeLockSentinel | null = null
    let gone = false
    // The browser lets go of it whenever the tab is hidden, and may refuse it on a low battery.
    const ask = async () => {
      if (document.visibilityState !== 'visible') return
      const got = await navigator.wakeLock.request('screen').catch(() => null)
      if (gone) void got?.release()
      else lock = got
    }
    void ask()
    document.addEventListener('visibilitychange', ask)
    return () => {
      gone = true
      document.removeEventListener('visibilitychange', ask)
      void lock?.release()
    }
  }, [settings.keepAwake])

  /** Leaves the page for another place in the book. */
  function jump(turn: (engine: ReaderHost['engine']) => void) {
    aloud.current!.stop() // it would turn back to where it was
    moved.current = true
    if (place?.cfi) setOrigin(place.cfi)
    turn(host.current!.engine)
  }
  /** Closes the sheet and turns to [href], a chapter or a CFI. */
  function go(href: string) {
    setSheet(null)
    jump(engine => engine.goToHref(href))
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
  const source = elsewhere ? originOf(library, book.placeAt, view.sessions.find(({ bookId, endedAt, device }) =>
    bookId === book.id && device && Math.abs(endedAt - book.placeAt) < SameSitting)?.device ?? '', session.connection.deviceName) : null
  const spot = (fraction: number, page: number | null | undefined) => page ? words.onPage(text.percent(fraction), page) : text.percent(fraction)

  const close = () => setSheet(null)
  const selectedWord = passage && (wordIn(passage.selectedText) ?? phraseIn(passage.selectedText))
  const shownNote = sheet?.kind === 'note' && notes.find(({ id }) => id === sheet.id)
  const style = { '--page': colors.background, '--ink': colors.ink, colorScheme: colors.dark ? 'dark' : 'light' }
  const showNotes = (bookmarks: boolean) => (
    <NotesList notes={notes.filter(note => !note.popular && (!bookmarks || note.type === 'BOOKMARK'))} lost={lost} newest={bookmarks}
      none={bookmarks ? words.noBookmarks : words.noNotes} onGo={go} onEdit={canMark ? id => setSheet({ kind: 'note', id }) : null} />
  )
  const panel = sheet && Panels.find(name => name === sheet.kind)
  const shown = signs || !settings.autoHide
  const state = sync.local ? text.local.only : sync.busy ? text.sync.busy : sync.problem ? text.state.failed : sync.waiting ? text.state.waiting : text.sync.now
  return (
    <div class={[beside ? 'reader beside' : 'reader', !(shown && free) && 'bare'].filter(Boolean).join(' ')} ref={root}
      style={{ ...style, '--top': `${settings.top}px`, '--bottom': `${settings.bottom}px` }}>
      <h1 ref={heading} class="unseen" tabIndex={-1}>{book.title || text.book.untitled}</h1>
      <div class="stage">
      <main class={opened ? 'pages' : 'pages closed'} ref={pages} />
      {!opened && <button type="button" class="tool leave" aria-label={words.back} title={words.back} onClick={leave}><Icon path={Icons.back} /></button>}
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
      {passage && !sheet && (
        // Without taking the focus: some browsers would drop the selection, and with it these buttons.
        <div class="marks" role="toolbar" aria-label={words.selected} onMouseDown={event => event.preventDefault()}
          style={(passage.bottom ?? 1) < 0.6 ? { top: `calc(${passage.bottom! * 100}% + .75rem)` } : { bottom: `calc(${(1 - (passage.top ?? 0)) * 100}% + .75rem)` }}>
          {canMark && (
            <div>
              {Colors.map(name => (
                <button key={name} type="button" class={`swatch paint-${name}`} aria-label={words.highlight(text.notebook.colors[name]!)}
                  title={words.highlight(text.notebook.colors[name]!)} onClick={() => act(name)} />
              ))}
              <button type="button" class="tool" aria-label={words.underline} title={words.underline} onClick={() => void mark('UNDERLINE', 'yellow', passage)}>
                <Icon path={Icons.underline} />
              </button>
            </div>
          )}
          <div class="marks-actions">
            <MarkAction icon="copy" label={words.copy} onClick={() => {
              void navigator.clipboard.writeText(passage.selectedText).catch(() => undefined)
              act('close')
            }} />
            {canMark && <MarkAction icon="notes" label={words.writeNote} onClick={() => act('note')} />}
            <MarkAction icon="share" label={words.share} onClick={() => setSheet({ kind: 'share', passage: passage.selectedText })} />
            {canSpeak && <MarkAction icon="aloud" label={text.aloud.title} onClick={readAloud} />}
            {selectedWord && <MarkAction icon="define" label={text.dictionary.action}
              onClick={() => setSheet({ kind: 'lookup', word: selectedWord, sentence: passage.selectedText })} />}
            {passage.selectedText.length <= MaxSearched && <MarkAction icon="search" label={words.search} onClick={() => {
              openTools('search')
              find(passage.selectedText.trim())
            }} />}
            <MarkAction icon="translate" label={words.translate.action} onClick={() => setSheet({ kind: 'translate', passage: passage.selectedText })} />
          </div>
        </div>
      )}
      {opened && recap && <Recap readAt={readBefore} chapter={place?.tocLabel ?? null} notes={notes}
        journal={view.notes.findLast(note => note.bookId === book.id && note.type === 'NOTE' && note.color === 'journal')?.note ?? ''}
        due={sends.has('word') ? dueCards(view.cards, Date.now()).length : 0} onClose={() => setRecap(false)} />}
      {bookmark && <span class="ribbon" role="img" aria-label={words.bookmark}><Icon path={Icons.bookmark} /></span>}
      {source && place && (
        <div class="offer" role="status">
          <div>
            <p>{words.elsewhere(
              spot(book.percent, place.totalPages && Math.max(1, Math.round(book.percent * place.totalPages))), spot(place.fraction, place.currentPage))}</p>
            <p class="hint">{source.syncedAt === null ? words.readOn(source.device, moment(book.placeAt)) : words.syncedFrom(source.device, moment(source.syncedAt))}</p>
          </div>
          <button type="button" onClick={() => answer(true)}>{words.follow}</button>
          <button type="button" class="quiet" onClick={() => answer(false)}>{words.stay}</button>
        </div>
      )}
      {(speech.state !== 'off' || speech.asked || speech.problem) && (
        <AloudBar speech={speech} voices={voicesFor(voices, language)} voice={voice} rate={rate} pitch={pitch} sleep={sleep}
          onPlay={() => speech.state === 'paused' ? aloud.current!.resume() : readAloud()} onPause={() => aloud.current!.pause()}
          onStop={() => {
            aloud.current!.stop()
            setSpeech({ state: 'off', problem: null, asked: false })
          }} onVoice={voiceURI => speak({ [language]: voiceURI })} onRate={value => speak({ rate: value })}
          onPitch={value => speak({ pitch: value })} onSleep={setSleep} onPronounce={() => setSheet({ kind: 'pronounce' })} />
      )}
      {settings.warm > 0 && <div class="warm" style={{ opacity: settings.warm / 100 }} />}
      {settings.brightness < 100 && <div class="warm dim" style={{ opacity: 1 - settings.brightness / 100 }} />}
      {opened && (
        <>
          <Signs place={place} settings={settings} shown={shown && free} minutes={Math.floor(Number(time.current?.session()?.durationSeconds ?? 0) / 60)}
            sync={sync.local ? null : sync.busy ? 'busy' : sync.problem ? 'failed' : sync.waiting ? 'waiting' : 'done'} state={state} onSync={sync.show} onHold={setHeld}
            onPage={() => setSheet({ kind: 'page' })} onTools={() => openTools()} onProgress={() => openTools('progress')} onLeave={leave} />
          <button type="button" class="tool turn" onClick={() => act('previous')} aria-label={words.previous}><Icon path={Icons.previous} /></button>
          <button type="button" class="tool turn" onClick={() => act('next')} aria-label={words.next}><Icon path={Icons.next} /></button>
          {wide && (
            <button type="button" class="edge" aria-label={beside ? words.hideNotes : words.showNotes} title={beside ? words.hideNotes : words.showNotes}
              aria-expanded={beside} onClick={() => change({ notesOpen: !settings.notesOpen })}><Icon path={beside ? Icons.next : Icons.previous} /></button>
          )}
        </>
      )}
      </div>
      {beside && (
        <aside aria-label={side === 'notes' ? words.notes : words.contents}>
          <div class="tabs chips" role="group" aria-label={words.besideBook}>
            {(['notes', 'contents'] as const).map(name => (
              <button key={name} type="button" class="quiet small" aria-pressed={side === name} onClick={() => {
                localStorage.setItem(SideKey, name)
                setSide(name)
              }}>{words[name]}</button>
            ))}
          </div>
          {side === 'notes' ? showNotes(false) : opened!.toc.length
            ? <Contents entries={opened!.toc} here={place?.tocHref ?? null} pages={tocPages.current} go={go} beside /> : <p>{words.noContents}</p>}
        </aside>
      )}
      {panel && (
        <Tools panel={panel} title={book.title || text.book.untitled} bookmarked={Boolean(bookmark)} onPanel={openTools} onLeave={leave} onClose={close}
          onBookmark={canMark ? toggleBookmark : null} onReturn={origin ? () => {
            go(origin)
            setOrigin(null)
          } : null}
          extra={canSpeak ? [{ icon: 'aloud', label: text.aloud.title, pressed: speech.state !== 'off', onClick: () => {
            close()
            readAloud()
          } }] : []}
          more={[
            { icon: 'words', label: words.chapterWords.title, onClick: () => setSheet({ kind: 'words' }) },
            ...canMark && place?.cfi ? [{ icon: 'journal' as const, label: words.recap.journal, onClick: () => setSheet({ kind: 'journal' }) }] : [],
            ...sync.local ? [] : [{ icon: 'sync' as const, label: state, onClick: () => {
              close()
              sync.show()
            } }],
            ...document.fullscreenEnabled ? [{ icon: 'fullScreen' as const, label: words.fullScreen, onClick: () => {
              close()
              void toggleFullScreen()
            } }] : [],
          ]}>
          {panel === 'contents' && (opened?.toc.length
            ? <Contents entries={opened.toc} here={place?.tocHref ?? null} pages={tocPages.current} go={go} /> : <p>{words.noContents}</p>)}
          {panel === 'search' && textFailed && <p class="hint">{words.recognizedFailed}</p>}
          {panel === 'search' && <SearchSheet search={search} find={find} go={go} />}
          {panel === 'bookmarks' && canMark && !bookmark && <button type="button" class="quiet" onClick={toggleBookmark}>{words.addBookmark}</button>}
          {(panel === 'notes' || panel === 'bookmarks') && showNotes(panel === 'bookmarks')}
          {panel === 'progress' && <ProgressPanel place={place} onGo={fraction => jump(engine => engine.goToFraction(fraction))} onPage={() => setSheet({ kind: 'page' })}
            picture={opened!.fixedLayout ? page => host.current!.thumbnail(page - 1, 240) : null} />}
          {panel === 'appearance' && <Style settings={settings} fixed={opened!.fixedLayout} forBook={forBook} change={change} onForBook={styleBook} page={pages.current!}
            presets={readingPresets(library.settings)}
            changed={Object.keys(own).length > 0 || Object.keys(ofBook).length > 0} />}
        </Tools>
      )}
      {sheet?.kind === 'page' && place?.totalPages && <GoToPage pages={place.totalPages} onClose={close} onGo={page => {
        close()
        jump(engine => void engine.goToPage(page - 1))
      }} />}
      {sheet && !panel && sheet.kind !== 'page' && (
        <SheetView key={sheet.kind} title={sheetTitle(sheet as Popup)} onClose={() => sheet.kind === 'password' ? leave() : close()}>
          {sheet.kind === 'lookup' && <Lookup word={sheet.word} sentence={sheet.sentence} language={languageOf(opened?.language)} book={book} />}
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
          {sheet.kind === 'share' && <ShareCard {...quoteCard(book, sheet.passage)} />}
          {sheet.kind === 'translate' && <Translate passage={sheet.passage} />}
          {sheet.kind === 'words' && <ChapterWords host={host.current!} onWord={word => setSheet({ kind: 'lookup', word, sentence: '' })} />}
          {sheet.kind === 'journal' && place && <Journal book={book} place={place} onDone={close} />}
          {sheet.kind === 'finished' && <Finished book={book} place={place} onDone={close} />}
          {sheet.kind === 'pronounce' && <Pronunciations book={book} rules={corrections} onChange={setCorrections} />}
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

const MarkAction = ({ icon, label, onClick }: { icon: keyof typeof Icons; label: string; onClick: () => void }) =>
  <button type="button" onClick={onClick}><Icon path={Icons[icon]} />{label}</button>

function NotesList({ notes, lost, newest, none, onGo, onEdit }: {
  notes: Note[]; lost: ReadonlySet<string>; newest: boolean; none: string; onGo: (locator: string) => void; onEdit: ((id: string) => void) | null
}) {
  if (!notes.length) return <p>{none}</p>
  return (
    <ul class="notes">
      {(newest ? notes.toReversed() : notes).map(note => (
        <NoteItem key={note.id} note={note}>
          {lost.has(note.id) && <p><strong>{words.lost}</strong></p>}
          <p class="actions">
            {note.locator && !lost.has(note.id) && <button type="button" class="quiet small" onClick={() => onGo(note.locator)}>{words.goTo}</button>}
            {onEdit && <button type="button" class="quiet small" onClick={() => onEdit(note.id)}>{text.notebook.edit}</button>}
          </p>
        </NoteItem>
      ))}
    </ul>
  )
}

const sheetTitle = (sheet: Popup): string => sheet.kind === 'lookup' ? text.dictionary.title(sheet.word) : ({
  note: words.note, newNote: words.addNote, footnote: words.footnote, link: words.link, password: words.password, share: text.share.title, translate: words.translate.action,
  words: words.chapterWords.title, journal: words.recap.journal, finished: words.finished.title, pronounce: text.aloud.pronounce.title,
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

function Contents({ entries, here, pages, go, beside = false }: {
  entries: TocEntry[]; here: string | null; pages: Record<string, number>; go: (href: string) => void; /** It then follows the reading, and leaves the keys to the book. */ beside?: boolean
}) {
  const list = useRef<HTMLUListElement>(null)
  useLayoutEffect(() => {
    const current = list.current!.querySelector<HTMLElement>('[aria-current]')
    if (beside) current?.scrollIntoView({ block: 'nearest' })
    else current?.focus()
  }, [beside && here])
  return (
    <ul class="toc" ref={list}>
      {entries.map((entry, index) => (
        <li key={index}>
          <button type="button" aria-current={entry.href === here ? 'true' : undefined} disabled={!entry.href}
            onClick={() => go(entry.href)}><span>{entry.label}</span>{pages[entry.href] && <span class="hint">{pages[entry.href]}</span>}</button>
          {entry.children.length > 0 && <Contents entries={entry.children} here={here} pages={pages} go={go} beside={beside} />}
        </li>
      ))}
    </ul>
  )
}

function SearchSheet({ search, find, go }: {
  search: { query: string; busy: boolean; results: Results | null; failed?: boolean }; find: (query: string) => void; go: (href: string) => void
}) {
  const { query, busy, results, failed } = search
  const field = useRef<HTMLInputElement>(null)
  useEffect(() => field.current!.focus(), [])
  function submit(event: TargetedSubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    find(String(new FormData(event.currentTarget).get('query')).trim())
  }
  return (
    <>
      <form onSubmit={submit}>
        <input class="search" type="search" name="query" aria-label={words.searchLabel} placeholder={words.searchLabel} defaultValue={query} ref={field} />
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
