/** Entering reading time by hand for a book that is read outside the app, and deleting it again. */
import { useState } from 'preact/hooks'
import { stampFor, type Book, type ReadingSession } from '../library/books.ts'
import { logChange, movesBook, readLog, unlogChange, type TypedLog } from '../library/log.ts'
import { toDay } from '../library/offline.ts'
import { text } from '../text.ts'
import { useLibrary } from './books.tsx'
import { day, Field, Opener } from './parts.tsx'

const words = text.book
const HalfHour = 30 * 60_000

function typed(form: HTMLFormElement): TypedLog {
  const data = new FormData(form)
  const get = (name: string) => String(data.get(name) ?? '')
  return {
    date: get('date'), time: get('time'), hours: get('hours'), minutes: get('minutes'), startPage: get('startPage'), endPage: get('endPage'),
    pages: get('pages'), percent: get('percent'),
  }
}

export function LogSession({ book, onDone }: { book: Book; onDone: () => void }) {
  const { session, change } = useLibrary()
  const printed = book.format === 'PHYSICAL'
  const page = Math.round(book.percent * book.pages)
  const [start] = useState(() => new Date(Date.now() - HalfHour))
  const [invalid, setInvalid] = useState(false)
  // As Android would decide, until the user does.
  const [chosen, setChosen] = useState<boolean | null>(null)
  const [suggested, setSuggested] = useState(true)
  const { logFields } = words
  const number = (name: keyof typeof logFields, most: number, value = '') =>
    <Field name={name} type="number" min={0} max={most} label={logFields[name]} defaultValue={value} />
  return (
    <form onInput={event => {
      setInvalid(false)
      const log = readLog(typed(event.currentTarget), book.format, Date.now())
      if (log) setSuggested(movesBook(log, book.lastReadAt, page))
    }} onSubmit={event => {
      event.preventDefault()
      const log = readLog(typed(event.currentTarget), book.format, Date.now())
      if (!log) return setInvalid(true)
      change([logChange(book, log, chosen ?? movesBook(log, book.lastReadAt, page), session.connection.deviceName, stampFor(book))])
      onDone()
    }}>
      <p class="hint">{words.logHint}</p>
      <Field name="date" type="date" required max={toDay(Date.now())} label={logFields.date} defaultValue={toDay(start.getTime())} />
      <Field name="time" type="time" required label={logFields.time} defaultValue={start.toTimeString().slice(0, 5)} />
      {number('hours', 23, '0')}
      {number('minutes', 59, '30')}
      {printed ? (
        <>
          {number('startPage', 100_000, book.pages ? String(page) : '')}
          {number('endPage', 100_000)}
          <Field name="pages" type="number" min={1} max={100_000} label={text.add.pages} defaultValue={book.pages ? String(book.pages) : ''} />
          <div class="field check">
            <label for="moves">{words.logMoves}</label>
            <input id="moves" type="checkbox" checked={chosen ?? suggested} onChange={event => setChosen(event.currentTarget.checked)} />
          </div>
        </>
      ) : number('percent', 100)}
      <div role="alert">{invalid && <p class="alert">{words.logInvalid}</p>}</div>
      <div class="actions"><button type="submit">{text.add.save}</button></div>
    </form>
  )
}

export function DeleteSession({ book, session }: { book: Book; session: ReadingSession }) {
  const { change } = useLibrary()
  const when = day(session.startedAt)
  return (
    <Opener label={words.unlog} name={words.unlogNamed(when)} title={words.unlogTitle}>
      {close => (
        <>
          <p>{words.unlogBody(when, text.duration(session.seconds))}</p>
          <div class="actions">
            <button type="button" class="quiet" autofocus onClick={close}>{text.disconnect.cancel}</button>
            <button type="button" class="danger" onClick={() => {
              change([unlogChange(book, session.id, stampFor(book))])
              close()
            }}>{words.unlog}</button>
          </div>
        </>
      )}
    </Opener>
  )
}
