/** Read next: adding a book, with a warning when that breaks a series, and the order of the queue. */
import { useLayoutEffect, useRef, useState } from 'preact/hooks'
import { readNext, stampFor, type Book } from '../library/books.ts'
import { moveInQueue, pinInQueue, seriesBreak } from '../library/desk.ts'
import { text } from '../text.ts'
import { useLibrary } from './books.tsx'
import { Icon, Sheet } from './parts.tsx'
import { fill } from './reader-tools.tsx'

const titleOf = (book: Book) => book.title || text.book.untitled

export function QueueButton({ book, full }: { book: Book; full: boolean }) {
  const { view, change } = useLibrary()
  const words = text.book.seriesBreak
  const [warning, setWarning] = useState<ReturnType<typeof seriesBreak>>(null)
  const put = (one: Book, queued: boolean) => {
    // What the series goes on with may be waiting already.
    if (queued !== one.readNextAt > 0) change([{ kind: 'readNext', at: stampFor(one), book: one.id, queued }])
    setWarning(null)
  }
  return (
    <>
      <button type="button" class="quiet" disabled={full} onClick={() => {
        const found = book.readNextAt > 0 ? null : seriesBreak(view.books, book)
        if (found) setWarning(found)
        else put(book, !(book.readNextAt > 0))
      }}>{book.readNextAt > 0 ? text.book.removeNext : text.book.addNext}</button>
      {warning && (
        <Sheet title={words.title} onClose={() => setWarning(null)}>
          <p>{fill(words.body, titleOf(warning.current), warning.current.seriesNumber, warning.current.series, titleOf(warning.next), titleOf(book))}</p>
          <div class="actions">
            <button type="button" onClick={() => put(warning.next, true)}>{words.follow}</button>
            <button type="button" class="quiet" onClick={() => put(book, true)}>{words.confirm}</button>
            <button type="button" class="quiet" onClick={() => setWarning(null)}>{text.add.cancel}</button>
          </div>
        </Sheet>
      )}
    </>
  )
}

export function ManageQueue() {
  const { view, session, change } = useLibrary()
  const words = text.desk.queue
  const list = useRef<HTMLUListElement>(null)
  /** The button that was used. Its book moves on the page, which takes the focus away. */
  const used = useRef<{ id: string; action: string } | null>(null)
  const queue = readNext(view)
  const order = queue.map(({ id, readNextPinned }) => `${id} ${readNextPinned}`).join()
  useLayoutEffect(() => {
    if (!used.current) return
    const { id, action } = used.current
    used.current = null
    const buttons = [...list.current?.querySelectorAll<HTMLButtonElement>('li button') ?? []]
    const own = buttons.filter(button => button.closest('li')!.dataset.id === id)
    ;(own.find(button => button.dataset.action === action && !button.disabled) ?? own.find(button => !button.disabled) ?? buttons.find(button => !button.disabled))?.focus()
  }, [order])
  if (!queue.length) return <p>{words.empty}</p>
  return (
    <>
      <p class="hint">{session.local ? words.hintLocal : words.hint}</p>
      <ul class="dictionaries queue" ref={list}>
        {queue.map((book, index) => {
          const title = titleOf(book)
          const move = (action: 'up' | 'down', by: -1 | 1, icon: string) => (
            <button type="button" class="tool" data-action={action} aria-label={words[action](title)} title={words[action](title)}
              disabled={queue[index + by]?.readNextPinned !== book.readNextPinned} onClick={() => {
                used.current = { id: book.id, action }
                change(moveInQueue(queue, book, by))
              }}><Icon path={icon} /></button>
          )
          const pin = book.readNextPinned ? words.unpin : words.pin
          return (
            <li key={book.id} data-id={book.id}>
              <span class="words"><b>{title}</b>{book.author && <span class="hint">{book.author}</span>}</span>
              <span class="order">
                {move('up', -1, 'M6 15l6-6 6 6')}
                {move('down', 1, 'M6 9l6 6 6-6')}
                <button type="button" class="quiet small" data-action="pin" aria-label={words.of(pin, title)} onClick={() => {
                  used.current = { id: book.id, action: 'pin' }
                  change([pinInQueue(book, !book.readNextPinned)])
                }}>{pin}</button>
                <button type="button" class="tool" data-action="remove" aria-label={words.of(words.remove, title)} title={words.remove} onClick={() => {
                  used.current = { id: book.id, action: 'remove' }
                  change([{ kind: 'readNext', at: stampFor(book), book: book.id, queued: false }])
                }}><Icon path="M6 6l12 12M18 6L6 18" /></button>
              </span>
            </li>
          )
        })}
      </ul>
    </>
  )
}
