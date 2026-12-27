/** What bridge.js (reader/engine-web) offers and reports. Only what the web app uses is described. */
import type { ReaderAction } from './actions.ts'

export interface TocEntry { label: string; href: string; children: TocEntry[] }

export interface ReaderEvents {
  ready: Record<string, never>
  opened: { title: string; toc: TocEntry[]; fixedLayout: boolean; pageLabels?: string[]; language?: string | null }
  relocate: {
    cfi: string | null; fraction: number; tocLabel: string | null; tocHref: string | null
    currentPage: number | null; totalPages: number | null; totalPagesEstimated: boolean
    chapterMinutesLeft: number | null; bookMinutesLeft: number | null; restored: boolean
  }
  /** Null once nothing is selected. [top] and [bottom] are the edges of the end of it, as fractions of the height. */
  selection: { cfi: string; selectedText: string; tocLabel: string | null; top: number | null; bottom: number | null } | null
  annotationTapped: { annotationId: string | null; top?: number; bottom?: number }
  searchResults: { query: string; results: { cfi: string; excerpt: string; tocLabel: string | null }[] }
  footnote: { text: string; href: string }
  pageCounts: { book: string; layout: string; counts: unknown[] }
  pdfPasswordRequired: { incorrect: boolean }
  storyEnd: unknown
  fontSizeStep: { direction: number }
  /** From frame.ts, not from the engine. */
  action: ReaderAction | { letter: ReaderAction }
  externalLink: { href: string }
  /** Answers a call that was made with a [requestId]. */
  reply: { requestId: number } & Record<string, unknown>
  error: { message: string }
  log: Record<string, unknown>
}
export type ReaderEventName = keyof ReaderEvents

export interface EngineAnnotation {
  id: string; value: string; type: 'highlight' | 'underline'; editable: boolean
  color: string; popular: boolean; note: string | null; text: string
}

export interface VayanaReader {
  open(url: string, cfi: string | null, pageCounts: unknown): Promise<void>
  next(): void
  prev(): void
  goLeft(): void
  goRight(): void
  goToFraction(fraction: number): void
  goToSavedLocation(cfi: string, fraction: number, restore: boolean): Promise<void>
  goToHref(href: string): void
  applyStyle(css: string, sideMarginPercent: number, topMargin: number, bottomMargin: number): void
  setPageTurnAnimation(enabled: boolean): void
  setBionicReading(enabled: boolean): void
  setPdfLayout(options: { cropMargins: boolean; fitWidth: boolean; darken: boolean; rotationDegrees: number }): void
  setReaderControlsGesture(tapCount: number, controlsVisible: boolean, blocked: boolean): void
  setPageColors(background: string, text: string): void
  renderAnnotations(annotations: EngineAnnotation[]): void
  clearSelection(): void
  search(query: string): void
  clearSearch(): void
  providePdfPassword(password: string | null): void
  startSpeech(requestId: number, fromCfi: string | null): Promise<void>
  nextSpeechChunk(requestId: number): Promise<void>
  markSpeech(id: string, start: number, end: number): Promise<void>
  stopSpeech(): void
  refreshRecognizedText(): Promise<void>
}

export interface AndroidBridge {
  onEvent(type: string, json: string): void
  bookInfo(): string
  registerResource(type: string, base64: string): string
  unregisterResource(id: string): void
}

/** The words Android recognised on the pages of a scanned PDF, for the engine to ask for. */
export interface RecognizedPages {
  /** The SHA-256 of the book file. */
  key: string
  /** The JSON of a page, counted from 0. Null when there is none, or not yet. */
  page(index: number): Promise<string | null>
}

declare global {
  interface Window { VayanaReader: VayanaReader; AndroidBridge: AndroidBridge; recognized?: RecognizedPages }
}
