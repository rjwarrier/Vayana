/** What bridge.js (reader/engine-web) offers and reports. Only what the web app uses is described. */
export interface TocEntry { label: string; href: string; children: TocEntry[] }

export interface ReaderEvents {
  ready: Record<string, never>
  opened: { title: string; toc: TocEntry[]; fixedLayout: boolean; pageLabels?: string[]; language?: string | null }
  relocate: {
    cfi: string | null; fraction: number; tocLabel: string | null; tocHref: string | null
    currentPage: number | null; totalPages: number | null; totalPagesEstimated: boolean
    chapterMinutesLeft: number | null; bookMinutesLeft: number | null; restored: boolean
  }
  selection: { cfi: string; selectedText: string; tocLabel: string | null; top: number; bottom: number } | Record<string, never>
  annotationTapped: { annotationId: string | null; top?: number; bottom?: number }
  searchResults: { query: string; results: { cfi: string; excerpt?: unknown; label?: string }[] }
  footnote: { text: string; href: string }
  pageCounts: { book: string; layout: string; counts: unknown[] }
  pdfPasswordRequired: { incorrect: boolean }
  storyEnd: unknown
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
  goToSavedLocation(cfi: string): void
  goToHref(href: string): void
  applyStyle(css: string, sideMarginPercent: number, topMargin: number, bottomMargin: number): void
  setPageColors(background: string, text: string): void
  renderAnnotations(annotations: EngineAnnotation[]): void
  clearSelection(): void
  search(query: string): void
  clearSearch(): void
  providePdfPassword(password: string | null): void
}

export interface AndroidBridge {
  onEvent(type: string, json: string): void
  bookInfo(): string
  registerResource(type: string, base64: string): string
  unregisterResource(id: string): void
}

declare global {
  interface Window { VayanaReader: VayanaReader; AndroidBridge: AndroidBridge }
}
