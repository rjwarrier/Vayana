/** Timing reading in a printed book, and how fast it goes. */
import { useEffect, useState } from 'preact/hooks'
import { stampFor, type Book } from '../library/books.ts'
import { logChange, movesBook, type Log } from '../library/log.ts'
import { elapsed, pauseTimer, printedPace, resumeTimer, savedTimer, saveTimer, startTimer, stopTimer, type Timer } from '../library/timer.ts'
import { text } from '../text.ts'
import { useLibrary } from './books.tsx'
import { Field } from './parts.tsx'
import { fill } from './reader-tools.tsx'
import { bookLink } from './router.ts'

const words = text.timer
const MostPages = 100_000

/** Kept in the browser, so that it is still there after closing the page, and the same in every tab. */
function useTimer(): [Timer | null, (timer: Timer | null) => void, number] {
  const [timer, setTimer] = useState(savedTimer)
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const changed = () => setTimer(savedTimer())
    addEventListener('storage', changed)
    return () => removeEventListener('storage', changed)
  }, [])
  const running = Boolean(timer?.since)
  useEffect(() => {
    if (!running) return
    const tick = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(tick)
  }, [running])
  return [timer, next => {
    saveTimer(next)
    setTimer(next)
    setNow(Date.now())
  }, now]
}

function shownTime(milliseconds: number): string {
  const seconds = Math.floor(milliseconds / 1000)
  const two = (value: number) => String(value).padStart(2, '0')
  return `${Math.floor(seconds / 3600)}:${two(Math.floor(seconds / 60) % 60)}:${two(seconds % 60)}`
}

export function BookTimer({ book }: { book: Book }) {
  const { view, session, change } = useLibrary()
  const [timer, setTimer, now] = useTimer()
  const [invalid, setInvalid] = useState(false)
  const pace = printedPace(view.sessions, book)
  const page = Math.round(book.percent * book.pages)
  const other = timer && timer.book !== book.id && view.byId.get(timer.book)
  // One for a book that has since been deleted is in nobody's way.
  const own = timer?.book === book.id ? timer : null
  const number = (data: FormData, name: string) => /^\d{1,6}$/.test(String(data.get(name))) ? Number(data.get(name)) : null

  function inside() {
    if (other) return <p>{fill(words.other, other.title || text.book.untitled)} <a href={bookLink(other.id)}>{text.desk.details}</a></p>
    if (!own) return (
      <form onSubmit={event => {
        event.preventDefault()
        setTimer(startTimer(book.id, number(new FormData(event.currentTarget), 'start-page') ?? page, Date.now()))
      }}>
        <p class="hint">{words.ready}</p>
        <Field name="start-page" type="number" required min={0} max={book.pages || MostPages} label={text.book.logFields.startPage} defaultValue={String(page)} />
        <div class="actions"><button type="submit">{words.start}</button></div>
      </form>
    )
    if (own.stoppedAt) return (
      <form onSubmit={event => {
        event.preventDefault()
        const data = new FormData(event.currentTarget)
        const [endPage, pages] = [number(data, 'end-page'), number(data, 'all-pages') || null]
        if (endPage === null || (pages && (endPage > pages || own.startPage > pages))) return setInvalid(true)
        const log: Log = {
          startedAt: own.startedAt, endedAt: own.stoppedAt!, seconds: Math.max(Math.round(own.before / 1000), 1), startPage: own.startPage, endPage, pages, percent: null,
        }
        change([logChange(book, log, movesBook(log, book.lastReadAt, page), session.connection.deviceName, stampFor(book))])
        setTimer(null)
        setInvalid(false)
      }}>
        <p>{fill(words.total, shownTime(own.before))}</p>
        <p class="hint">{words.logHint}</p>
        <Field name="end-page" type="number" required min={0} max={MostPages} label={text.book.logFields.endPage} />
        <Field name="all-pages" type="number" min={1} max={MostPages} label={text.add.pages} defaultValue={book.pages ? String(book.pages) : ''} />
        <div role="alert">{invalid && <p class="alert">{text.book.logInvalid}</p>}</div>
        <div class="actions">
          <button type="submit">{words.log}</button>
          <button type="button" class="quiet" onClick={() => setTimer(null)}>{words.discard}</button>
        </div>
      </form>
    )
    return (
      <>
        <p class="total" role="timer">{shownTime(elapsed(own, now))}</p>
        <p class="hint" role="status">{own.since ? words.running : words.paused}</p>
        <div class="actions">
          {own.since ? <button type="button" onClick={() => setTimer(pauseTimer(own, Date.now()))}>{words.pause}</button>
            : <button type="button" onClick={() => setTimer(resumeTimer(own, Date.now()))}>{words.resume}</button>}
          <button type="button" class="quiet" onClick={() => setTimer(stopTimer(own, Date.now()))}>{words.stop}</button>
        </div>
      </>
    )
  }
  return (
    <section class="panel timer">
      <h2>{words.title}</h2>
      {inside()}
      {pace && (
        <div class="hint">
          <p>{fill(words.speed, pace.perHour.toLocaleString([], { maximumFractionDigits: 1 }))}</p>
          {pace.left !== null && pace.left > 0 && <p>{fill(words.left, text.duration(pace.left))}</p>}
          <p>{fill(words.basis, pace.pages, pace.sessions)}</p>
        </div>
      )}
    </section>
  )
}

/** On the Desk, so that nobody forgets a timer that runs. */
export function RunningTimer() {
  const { view } = useLibrary()
  const [timer, , now] = useTimer()
  const book = timer && view.byId.get(timer.book)
  if (!book) return null
  return <p class="note"><a href={bookLink(book.id)}>{words.title}: {book.title || text.book.untitled}</a> · {shownTime(elapsed(timer, now))}</p>
}
