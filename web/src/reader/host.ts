import { isAppleTouch } from '../device.ts'
import type { Chunk, SpokenBook } from './aloud.ts'
import type { OwnFamily } from '../fonts.ts'
import type { EngineAnnotation, ReaderEventName, ReaderEvents, RecognizedPages, VayanaReader } from './engine.ts'
import { bookCss, type PageColors, type ReaderSettings } from './style.ts'

interface FoliateView extends HTMLElement {
  isFixedLayout: boolean
  book: { sections: { createDocument(): Promise<Document> }[] }
  renderer: HTMLElement & { getContents(): { index: number; doc?: Document }[] }
  /** Null, or throws, when there is no such place. */
  resolveCFI(cfi: string): { index: number; anchor(page: Document): Range | null }
  getCFI(index: number, range: Range): string
}

type Listener<K extends ReaderEventName> = (payload: ReaderEvents[K]) => void

/** One open book. The engine keeps its state in its window, so closing a book means dropping the whole frame. */
export class ReaderHost {
  readonly frame: HTMLIFrameElement
  readonly ready: Promise<void>
  private readonly events = new EventTarget()
  private bookUrl: string | null = null
  private requests = 0

  constructor(container: HTMLElement) {
    this.frame = document.createElement('iframe')
    this.frame.title = 'Book'
    this.frame.src = `${import.meta.env.BASE_URL}reader.html`
    this.ready = new Promise(resolve => this.once('ready', () => resolve()))
    window.addEventListener('message', this.receive)
    container.append(this.frame)
  }

  get engine(): VayanaReader {
    return this.frame.contentWindow!.VayanaReader
  }

  /** The part of the engine that shows the book. Only there once one is open. */
  private get view(): FoliateView {
    return this.frame.contentDocument!.querySelector<FoliateView>('foliate-view')!
  }

  on<K extends ReaderEventName>(type: K, listener: Listener<K>): () => void {
    const handler = (event: Event) => listener((event as CustomEvent<ReaderEvents[K]>).detail)
    this.events.addEventListener(type, handler)
    return () => this.events.removeEventListener(type, handler)
  }

  once<K extends ReaderEventName>(type: K, listener: Listener<K>): void {
    const stop = this.on(type, payload => { stop(); listener(payload) })
  }

  /** Resolves when the first page can be used; a resume position only works here, not afterwards. */
  async open(book: Blob, cfi: string | null = null, pageCounts: unknown = null, recognized?: RecognizedPages): Promise<ReaderEvents['opened']> {
    await this.ready
    this.frame.contentWindow!.recognized = recognized
    this.bookUrl = URL.createObjectURL(book)
    const { promise, resolve, reject } = Promise.withResolvers<ReaderEvents['opened']>()
    const stops = [
      this.on('opened', resolve),
      this.on('error', error => reject(new Error(error.message))),
    ]
    try {
      void this.engine.open(this.bookUrl, cfi, pageCounts)
      return await promise
    } finally {
      stops.forEach(stop => stop())
    }
  }

  /** Only works once a book is open. */
  style(settings: ReaderSettings, colors: PageColors, slide: boolean, own: readonly OwnFamily[]): void {
    const { engine } = this
    const document = this.frame.contentDocument!
    // Around a PDF page, and wherever a page does not reach. recolor.ts reads both.
    document.documentElement.style.backgroundColor = colors.background
    document.documentElement.style.color = colors.ink
    this.view.renderer.setAttribute('max-column-count', settings.oneColumn ? '1' : '2')
    engine.applyStyle(bookCss(settings, colors, own), settings.margin, settings.top, settings.bottom,
      settings.left === null || settings.right === null ? undefined : [settings.left, settings.right])
    engine.setBionicReading(settings.bionic)
    this.frame.contentWindow!.pencil = isAppleTouch && settings.pencil
    engine.setPageTurnAnimation(slide)
    engine.setPageColors(colors.background, colors.ink)
    engine.setPdfLayout({ cropMargins: settings.cropMargins, fitWidth: settings.fitWidth, darken: settings.bold, rotationDegrees: settings.rotation })
  }

  /** Where [cfi] is, with its words when that part of the book is on the screen. Null when this copy has no such place. */
  private find(cfi: string): { index: number; range: Range | null } | null {
    const { view } = this
    try {
      const { index, anchor } = view.resolveCFI(cfi)
      const page = view.renderer.getContents().find(content => content.index === index)?.doc
      return view.book.sections[index] ? { index, range: page ? anchor(page) : null } : null
    } catch {
      return null // made in another version of the file, or not a CFI at all
    }
  }

  /**
   * Draws [marks]. In an EPUB, the engine would stop at one that this copy has no place for, and leave out all that
   * follow. In a PDF it skips such marks itself, and only it knows when the words of a page are there to be found. A mark
   * without a place, from a Kindle, it finds by its words.
   */
  mark(marks: readonly EngineAnnotation[]): void {
    this.engine.renderAnnotations(this.view.isFixedLayout ? [...marks] : marks.filter(({ value, popular }) => popular || value.startsWith('text:') || this.find(value)))
  }

  /**
   * What [cfi] becomes together with those of [others] that it overlaps or touches, or null when there are none. The
   * engine has mergeRanges for this, but that compares the ends of the ranges the wrong way round and finds nothing.
   */
  merge(cfi: string, others: readonly string[]): { cfi: string; text: string; merged: string[] } | null {
    const own = this.find(cfi)
    if (!own?.range) return null
    const union = own.range.cloneRange()
    const merged: string[] = []
    let left = others.map(value => ({ value, range: this.find(value)?.range }))
    for (;;) {
      // START_TO_END compares the end of the union with the start of the other one.
      const next = left.find(({ range }) => range && union.compareBoundaryPoints(Range.START_TO_END, range) >= 0 &&
        union.compareBoundaryPoints(Range.END_TO_START, range) <= 0)
      if (!next) break
      const range = next.range!
      if (union.compareBoundaryPoints(Range.START_TO_START, range) > 0) union.setStart(range.startContainer, range.startOffset)
      if (union.compareBoundaryPoints(Range.END_TO_END, range) < 0) union.setEnd(range.endContainer, range.endOffset)
      merged.push(next.value)
      left = left.filter(one => one !== next) // it may now reach one that the passage itself did not
    }
    return merged.length ? { cfi: this.view.getCFI(own.index, union), text: String(union).trim(), merged } : null
  }

  /**
   * The ids of [marks] whose place does not hold their words: they were made in another version of the file. Only for
   * books made of text. A place that has some of the words counts as found.
   */
  async lost(marks: readonly { id: string; locator: string; text: string }[]): Promise<Set<string>> {
    const { view } = this
    const letters = (value: string) => value.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
    const pages = new Map<number, Promise<Document>>()
    const found = await Promise.all(marks.map(async ({ locator, text }) => {
      if (!text || locator.startsWith('text:')) return true
      try {
        const { index, anchor } = view.resolveCFI(locator)
        if (!pages.has(index)) pages.set(index, view.book.sections[index]!.createDocument())
        const there = letters(String(anchor(await pages.get(index)!)))
        const wanted = letters(text)
        return there !== '' && (there.includes(wanted.slice(0, 12)) || wanted.includes(there.slice(0, 12)))
      } catch {
        return false
      }
    }))
    return new Set(marks.filter((_, index) => !found[index]).map(({ id }) => id))
  }

  private request(ask: (id: number) => unknown): Promise<Record<string, unknown>> {
    const id = ++this.requests
    return new Promise(resolve => {
      const stop = this.on('reply', reply => {
        if (reply.requestId !== id) return
        stop()
        resolve(reply)
      })
      void ask(id)
    })
  }
  async wordCounts(minLetters: number): Promise<Record<string, number>> {
    return (await this.request(id => this.engine.chapterWordCounts(id, minLetters))).counts as Record<string, number>
  }
  /** Null when there is none. */
  async thumbnail(page: number, width: number): Promise<string | null> {
    return (await this.request(id => this.engine.pageThumbnail(id, page, width))).dataUrl as string | null
  }
  readonly spoken: SpokenBook = {
    start: cfi => this.request(id => this.engine.startSpeech(id, cfi)) as unknown as Promise<Chunk>,
    next: () => this.request(id => this.engine.nextSpeechChunk(id)) as unknown as Promise<Chunk>,
    mark: (id, start, end) => void this.engine.markSpeech(id, start, end),
    // Leaving the book takes its frame off the page before anything here is told.
    stop: () => this.frame.contentWindow?.VayanaReader.stopSpeech(),
  }

  close(): void {
    window.removeEventListener('message', this.receive)
    this.frame.remove()
    if (this.bookUrl) URL.revokeObjectURL(this.bookUrl)
  }

  private readonly receive = (event: MessageEvent) => {
    // A book section is same-origin, so the sender has to be the reader window itself.
    if (event.source !== this.frame.contentWindow || event.origin !== window.location.origin) return
    if (event.data?.source !== 'vayana-reader') return
    this.events.dispatchEvent(new CustomEvent(event.data.type, { detail: event.data.payload }))
  }
}
