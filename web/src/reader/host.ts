import type { ReaderEventName, ReaderEvents, VayanaReader } from './engine.ts'

type Listener<K extends ReaderEventName> = (payload: ReaderEvents[K]) => void

/** One open book. The engine keeps its state in its window, so closing a book means dropping the whole frame. */
export class ReaderHost {
  readonly frame: HTMLIFrameElement
  readonly ready: Promise<void>
  private readonly events = new EventTarget()
  private bookUrl: string | null = null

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

  on<K extends ReaderEventName>(type: K, listener: Listener<K>): () => void {
    const handler = (event: Event) => listener((event as CustomEvent<ReaderEvents[K]>).detail)
    this.events.addEventListener(type, handler)
    return () => this.events.removeEventListener(type, handler)
  }

  once<K extends ReaderEventName>(type: K, listener: Listener<K>): void {
    const stop = this.on(type, payload => { stop(); listener(payload) })
  }

  /** Resolves when the first page can be used; a resume position only works here, not afterwards. */
  async open(book: Blob, cfi: string | null = null, pageCounts: unknown = null): Promise<ReaderEvents['opened']> {
    await this.ready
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
