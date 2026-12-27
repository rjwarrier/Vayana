/**
 * How screens and dialogs come and go, after Material 3 and Android's MotionExtensions.kt. What styles can do alone is in
 * motion.css. Nothing waits for a new screen to have arrived: it can be used at once.
 */
import { appMotion } from '../theme.ts'

/** In the order of the menu. */
const Tabs = ['/', '/books', '/notebook', '/statistics', '/shelves', '/deleted', '/settings']
const Spatial = 'cubic-bezier(.27, 1.06, .18, 1)'
const Effects = 'cubic-bezier(.34, .8, .34, 1)'
/** No screen travels further than this, however wide it is. */
const Furthest = 64
/** As long as the leaving takes in motion.css. */
const Leaving = 150

const slides = new WeakMap<Element, Animation>()

/** What was there before: taken while the last screen is still drawn. */
export interface Before { path: string; panes: Element | null; cover: DOMRect | null }

const bookOf = (path: string) => /^\/book\/(.+)/.exec(path)?.[1]
/** The cover of a book, on its own page or in a list. */
function coverOf(id: string, own: boolean): Element | null {
  if (own) return document.querySelector('main > .book > .cover')
  const link = document.querySelector(`main a[href="${CSS.escape(`#/book/${encodeURIComponent(id)}`)}"]`)
  return link && (link.querySelector('.cover') ?? link.closest('.desk-card')?.querySelector('.cover') ?? null)
}
const inSight = ({ width, top, bottom }: DOMRect) => width > 0 && bottom > 0 && top < innerHeight

export function leaving(path: string, next: string): Before {
  const from = bookOf(path)
  const id = from ?? bookOf(next)
  const rect = id && appMotion() === 'full' ? coverOf(id, Boolean(from))?.getBoundingClientRect() : undefined
  return { path, panes: document.querySelector('.panes'), cover: rect && inSight(rect) ? rect : null }
}

/** Moves the new screen in: to the side of its tab, deeper into the app, or [back] out of it. The cover of a book goes along. */
export function arrive({ path: last, panes, cover }: Before, path: string, back: boolean): void {
  const motion = appMotion()
  if (motion === 'off' || last === path) return
  // Beside a list that stays, only the other page is new.
  const pages = [...document.querySelectorAll<HTMLElement>(panes?.isConnected ? '.pane:last-child > .page' : 'main > .page, .pane > .page')]
  const target = cover && !document.querySelector('.panes') ? coverOf(bookOf(last) ?? bookOf(path)!, Boolean(bookOf(path))) : null
  const place = target?.getBoundingClientRect()
  const shared = place && inSight(place)
  if (shared) {
    const item = target!.closest('li')
    item?.classList.add('arriving')
    const flight = target!.animate({
      transformOrigin: ['0 0', '0 0'], zIndex: [1, 1],
      transform: [`translate(${cover!.x - place.x}px, ${cover!.y - place.y}px) scale(${cover!.width / place.width}, ${cover!.height / place.height})`, 'none'],
    }, { duration: 400, easing: Spatial })
    flight.onfinish = flight.oncancel = () => item?.classList.remove('arriving')
  }
  const tab = Tabs.indexOf(path)
  const between = tab >= 0 && Tabs.includes(last)
  const direction = between ? Math.sign(tab - Tabs.indexOf(last)) : back ? -1 : 1
  for (const page of pages) {
    // The cover is there all the time, so what fades in is what stands around it.
    const parts = shared && page.contains(target) ? target!.parentElement === page ? [...page.children].filter(part => part !== target) : [page] : [page]
    for (const part of parts) part.animate({ opacity: [0, 1] }, { duration: 250, easing: Effects })
    if (shared || motion === 'reduced') continue
    const way = direction * Math.min(page.clientWidth / (between ? 14 : 8), Furthest)
    // Or there would be a scroll bar for a moment.
    const around = page.parentElement!
    around.classList.add('moving')
    const slide = page.animate({ transform: [`translateX(${way}px)`, 'none'] }, { duration: 400, easing: Spatial })
    slides.set(around, slide)
    // Not when the next screen is already on its way in.
    slide.onfinish = slide.oncancel = () => { if (slides.get(around) === slide) around.classList.remove('moving') }
  }
}

/**
 * Shows [dialog] leaving, just before it is closed. What is seen is only a picture of it: the dialog itself is gone at
 * once, so that no key or tap is lost to it.
 */
export function farewell(dialog: HTMLDialogElement): void {
  if (appMotion() === 'off' || !dialog.open) return
  const { x, y, width, height } = dialog.getBoundingClientRect()
  const picture = dialog.cloneNode(true) as HTMLDialogElement
  for (const named of [picture, ...picture.querySelectorAll('[id], [for], [name], [role], [aria-live]')]) {
    for (const name of ['id', 'for', 'name', 'role', 'aria-live', 'aria-labelledby', 'autofocus']) named.removeAttribute(name)
  }
  picture.classList.add('leaving')
  picture.style.cssText = `left: ${x}px; top: ${y}px; width: ${width}px; height: ${height}px`
  const ground = document.createElement('div')
  ground.className = 'farewell'
  ground.inert = true
  ground.ariaHidden = 'true'
  ground.popover = 'manual'
  ground.append(picture)
  // Beside it, where the same styles count.
  dialog.after(ground)
  ground.showPopover()
  for (const [index, part] of [...dialog.querySelectorAll('*')].entries()) {
    if (part.scrollTop) picture.querySelectorAll('*')[index]!.scrollTop = part.scrollTop
  }
  picture.scrollTop = dialog.scrollTop
  setTimeout(() => ground.remove(), Leaving)
}
