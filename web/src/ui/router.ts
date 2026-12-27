import { useLayoutEffect, useState } from 'preact/hooks'
import { arrive, leaving, type Before } from './motion.ts'

function current(): string {
  try {
    return decodeURIComponent(location.hash.slice(1).split('?')[0]!) || '/'
  } catch {
    return '/' // an address somebody typed
  }
}
export const readLink = (id: string) => `#/read/${encodeURIComponent(id)}`
/** Opens the book at a passage. [locator]: of a note, or one that the engine finds by its words. */
export const passageLink = (id: string, locator: string) => `${readLink(id)}?at=${encodeURIComponent(locator)}`
export const passageInAddress = () => new URLSearchParams(location.hash.split('?')[1]).get('at')
export const bookLink = (id: string) => `#/book/${encodeURIComponent(id)}`
export const notesLink = (id: string) => `#/notebook/${encodeURIComponent(id)}`

let moves = 0
/** Back when there is a page to go back to, so that Back does not then return here. Otherwise to [parent]. */
export function goBack(parent: string): void {
  if (moves) history.back()
  else location.replace(parent)
}

/**
 * The page in the address, such as "/books". Going back from a book returns to that book in the list and puts the focus
 * on it. Every other page starts at the top.
 */
export function useRoute(): string {
  const [route, setRoute] = useState<{ path: string; from: string; back: boolean; before: Before | null }>({ path: current(), from: '', back: false, before: null })
  // Before the page is drawn, or a link followed at once would be missed.
  useLayoutEffect(() => {
    // A page the user goes back to is one that was marked when it was first opened.
    const mark = () => history.replaceState({ seen: true }, '')
    const moved = () => {
      moves++
      const returning = history.state?.seen === true
      mark()
      setRoute(last => ({
        path: current(), from: returning ? /^\/book\/(.+)/.exec(last.path)?.[1] ?? '' : '', back: returning, before: leaving(last.path, current()),
      }))
    }
    history.scrollRestoration = 'manual'
    mark()
    addEventListener('hashchange', moved)
    return () => removeEventListener('hashchange', moved)
  }, [])
  useLayoutEffect(() => {
    scrollTo(0, 0)
    if (route.from) {
      // The title of the page has just taken the focus: effects of inner components run first.
      const link = document.querySelector<HTMLElement>(`main a[href="${CSS.escape(bookLink(route.from))}"]`)
      link?.scrollIntoView({ block: 'center' })
      link?.focus({ preventScroll: true })
    }
    if (route.before) arrive(route.before, route.path, route.back)
  }, [route])
  return route.path
}
