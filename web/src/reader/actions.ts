/** What a key does while reading. Used by the app window and, inside the reader frame, by every page of the book. */
export type ReaderAction =
  | 'left' | 'right' | 'next' | 'previous' | 'bars' | 'contents' | 'search' | 'style' | 'fullScreen' | 'close'
  | 'bookmark' | 'highlight' | 'yellow' | 'green' | 'blue' | 'pink' | 'note'
  /** The engine turned the page itself. */
  | 'swiped'

const Keys: Record<string, ReaderAction> = {
  ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'previous', ArrowDown: 'next', PageUp: 'previous', PageDown: 'next',
  Escape: 'close', t: 'contents', '/': 'search', s: 'style', f: 'fullScreen',
  b: 'bookmark', h: 'highlight', 1: 'yellow', 2: 'green', 3: 'blue', 4: 'pink', n: 'note',
}
/** Actions on a single character, which speech input can press by accident. The user can turn them off. */
export const isLetterKey = (event: KeyboardEvent) => /^[tsf/bhn1-4]$/i.test(event.key) && !event.ctrlKey && !event.metaKey

export function actionOf(event: KeyboardEvent): ReaderAction | null {
  if (event.altKey || event.isComposing) return null
  // The keyboards of an iPad have no Escape.
  if (event.metaKey && event.key === '.') return 'close'
  if (event.ctrlKey || event.metaKey) return event.key.toLowerCase() === 'f' && !event.shiftKey ? 'search' : null
  if (event.key === ' ') return event.shiftKey ? 'previous' : 'next'
  // Shift with an arrow key selects text.
  if (event.shiftKey && event.key.startsWith('Arrow')) return null
  return Keys[event.key.length === 1 ? event.key.toLowerCase() : event.key] ?? null
}
