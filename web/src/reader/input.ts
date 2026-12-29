/**
 * Keys, taps, the wheel and swipes on the pages of a book. Each page is a document of its own, so nothing that happens
 * in it reaches the app. The engine turns pages by itself only when an EPUB is swiped.
 */
import { actionOf, isLetterKey, type ReaderAction } from './actions.ts'

interface FoliateView extends HTMLElement {
  isFixedLayout?: boolean
  renderer?: HTMLElement & { getContents(): { doc?: Document }[] }
}

const TapMillis = 500
const TapPixels = 12
/** So long a tap in the middle waits, as it may be the first half of a double click that selects a word. */
const DoubleMillis = 300
const SwipePixels = 50
/** So far a pencil moves before it draws. */
const PencilPixels = 4
/** Wheel events closer together than this are one movement: a trackpad sends dozens for each. */
const WheelPauseMillis = 150

interface Caret { node: Node; offset: number }
/** The place between two letters that is nearest, if there is text. */
function caretAt(doc: Document, x: number, y: number): Caret | null {
  const position = doc.caretPositionFromPoint?.(x, y)
  const range = position ? null : doc.caretRangeFromPoint?.(x, y)
  const [node, offset] = position ? [position.offsetNode, position.offset] : [range?.startContainer, range?.startOffset ?? 0]
  return node?.nodeType === Node.TEXT_NODE ? { node, offset } : null
}

export function createInput(emit: (type: 'action' | 'externalLink', payload: unknown) => void) {
  const known = new WeakSet<object>()
  let view: FoliateView | null = null
  let markTapped = false
  let lastWheel = 0
  const act = (action: ReaderAction) => emit('action', action)

  /** A zoomed PDF page scrolls first, and turns once its edge is reached. */
  function canScroll(axis: 'x' | 'y', direction: number): boolean {
    const pane = view?.isFixedLayout && view.renderer
    if (!pane) return false
    const [at, size, whole] = axis === 'x'
      ? [pane.scrollLeft, pane.clientWidth, pane.scrollWidth] : [pane.scrollTop, pane.clientHeight, pane.scrollHeight]
    return direction > 0 ? at + size < whole - 4 : at > 4
  }

  /**
   * A pencil selects from where it is put down, at once. To the engine it would be a finger, which turns the page, so
   * nothing else hears of these touches. Those of a finger are left alone.
   */
  function listenToPencil(doc: Document) {
    let pencil = false
    let from: { id: number; x: number; y: number; caret: Caret | null } | null = null
    let drawing = false
    doc.addEventListener('pointerdown', event => { if (!from) pencil = event.pointerType === 'pen' && window.pencil === true }, true)
    doc.addEventListener('touchstart', event => {
      if (!pencil) return
      event.stopImmediatePropagation()
      // The hand may rest on the screen too.
      const touch = [...event.changedTouches].find(touch => (touch as { touchType?: string }).touchType !== 'direct')
      if (!touch || drawing) return
      const { identifier: id, clientX: x, clientY: y } = touch
      from = { id, x, y, caret: caretAt(doc, x, y) }
    }, { capture: true, passive: true })
    doc.addEventListener('touchmove', event => {
      if (!pencil || !from) return
      event.stopImmediatePropagation()
      event.preventDefault() // or the page would be dragged along
      const touch = [...event.changedTouches].find(({ identifier }) => identifier === from!.id)
      if (!touch) return
      const { clientX: x, clientY: y } = touch
      if (!drawing && Math.hypot(x - from.x, y - from.y) < PencilPixels) return
      const to = caretAt(doc, x, y)
      from.caret ??= to
      if (!from.caret || !to) return
      if (!drawing) emit('action', { pencil: 'draws' })
      drawing = true
      doc.getSelection()?.setBaseAndExtent(from.caret.node, from.caret.offset, to.node, to.offset)
    }, { capture: true, passive: false })
    const lifted = (event: TouchEvent) => {
      if (!pencil) return
      event.stopImmediatePropagation()
      if (from && ![...event.changedTouches].some(({ identifier }) => identifier === from!.id)) return
      if (drawing) emit('action', { pencil: 'lifted' })
      drawing = false
      from = null
    }
    doc.addEventListener('touchend', lifted, { capture: true, passive: true })
    doc.addEventListener('touchcancel', lifted, { capture: true, passive: true })
  }

  function listen(doc: Document) {
    if (known.has(doc)) return
    known.add(doc)
    const selected = () => doc.getSelection()?.isCollapsed === false
    doc.addEventListener('keydown', event => {
      const action = actionOf(event)
      if (!action) return
      event.preventDefault()
      emit('action', isLetterKey(event) ? { letter: action } : action)
    })

    let press = { x: 0, y: 0, at: 0, selected: false }
    doc.addEventListener('pointerdown', event => {
      press = { x: event.clientX, y: event.clientY, at: event.timeStamp, selected: selected() }
      markTapped = false
    })
    doc.addEventListener('click', event => {
      const moved = Math.hypot(event.clientX - press.x, event.clientY - press.y) > TapPixels
      if (event.button || moved || event.timeStamp - press.at > TapMillis || press.selected || selected()) return
      if ((event.target as Element | null)?.closest?.('a[href]')) return
      const frameLeft = doc.defaultView?.frameElement?.getBoundingClientRect().left ?? 0
      const across = (event.clientX + (doc === document ? 0 : frameLeft)) / innerWidth
      // The engine reports a tap on a highlight from its own click listener, which may run after this one.
      const middle = across >= 1 / 3 && across <= 2 / 3
      setTimeout(() => {
        if (markTapped || (middle && selected())) return
        // The user may not want the sides to turn the page.
        emit('action', middle ? 'bars' : { edge: across < 1 / 3 ? 'left' : 'right' })
      }, middle ? DoubleMillis : 0)
    })

    doc.addEventListener('wheel', event => {
      if (event.ctrlKey) return
      const delta = Math.abs(event.deltaY) > Math.abs(event.deltaX) ? event.deltaY : event.deltaX
      if (!delta) return
      // Every document has a clock of its own, and WebKit reports a wheel event to the reader window as well.
      const now = (event.view?.performance.timeOrigin ?? 0) + event.timeStamp
      const sameMovement = now - lastWheel < WheelPauseMillis
      lastWheel = now
      if (canScroll(delta === event.deltaY ? 'y' : 'x', delta)) return
      event.preventDefault()
      if (!sameMovement) act(delta > 0 ? 'next' : 'previous')
    }, { passive: false })

    listenToPencil(doc)
    let touch: Touch | null = null
    doc.addEventListener('touchstart', event => {
      touch = event.touches.length === 1 && !selected() ? event.touches[0]! : null
    }, { passive: true })
    doc.addEventListener('touchend', event => {
      const end = event.changedTouches[0]
      if (!touch || !end || selected()) return
      const [x, y] = [touch.screenX - end.screenX, touch.screenY - end.screenY]
      touch = null
      if (!view?.isFixedLayout) {
        if (Math.hypot(x, y) > TapPixels) act('swiped')
      } else if (Math.abs(x) > SwipePixels && Math.abs(x) > 2 * Math.abs(y) && !canScroll('x', x)) act(x > 0 ? 'right' : 'left')
    })
  }

  return {
    /** The engine drew a page, or moved to another one. */
    pagesChanged() {
      const shown = document.querySelector<FoliateView>('foliate-view')
      if (!shown) return
      if (shown !== view) {
        view = shown
        listen(document)
        // The engine would open the address at once, in a window that could reach back into this one.
        view.addEventListener('external-link', event => {
          event.preventDefault()
          const href = (event as CustomEvent<{ href_?: string }>).detail.href_ ?? ''
          if (/^(https?|mailto):/i.test(href)) emit('externalLink', { href })
        })
      }
      for (const { doc } of view.renderer?.getContents() ?? []) if (doc) listen(doc)
    },
    markTapped() { markTapped = true },
  }
}
