/** The first page: today, the books being read, and what comes next. Laid out like the Desk of the Android app. */
import type { ComponentChildren } from 'preact'
import { useMemo, useRef, useState } from 'preact/hooks'
import { sends } from '../flags.ts'
import { canOpen, isOffline, matches, readNext, recentlyAdded, shownPercent, stampFor, type Book } from '../library/books.ts'
import { canStart, desk, deskFormat, DeskFormats, gridMinutes, inOrder, readingWeek, sessionsToday, type DeskDay, type DeskFormat } from '../library/desk.ts'
import { dueHighlights, reviewable, savedReviews } from '../library/highlights.ts'
import { dueCards } from '../library/words.ts'
import { text } from '../text.ts'
import { Chosen, planText } from './book.tsx'
import { BookList, Cover, FileState, NoBooks, useLibrary } from './books.tsx'
import { LogSession } from './log.tsx'
import { clock, Icon, Opener, Page, Progress, Search, Sheet, useMedia } from './parts.tsx'
import { bookLink, readLink } from './router.ts'
import { ManageQueue } from './queue.tsx'
import { RunningTimer } from './timer.tsx'

const words = text.desk
const ChartKey = 'vayana.chart'
const Charts = ['line', 'bars', 'heatmap'] as const
type Chart = typeof Charts[number]
/** How many books the list to choose from shows at most. */
const Choices = 30

const minutesOf = ({ seconds }: DeskDay) => Math.floor(seconds / 60)
const titleOf = (book: Book) => book.title || text.book.untitled

/** Short enough for the edge of the card. */
const hours = new Intl.NumberFormat([], { style: 'unit', unit: 'hour', unitDisplay: 'narrow' })

/** One set of numbers, three pictures of it. */
function Week({ days, goal }: { days: DeskDay[]; goal: number }) {
  const [chart, setChart] = useState(() => Charts.find(name => name === localStorage.getItem(ChartKey)) ?? 'line')
  const next: Chart = Charts[(Charts.indexOf(chart) + 1) % Charts.length]!
  const total = days.reduce((sum, { seconds }) => sum + seconds, 0)
  const average = Math.round(total / 7 / 60)
  const most = Math.max(...days.map(({ seconds }) => seconds), goal * 60, 60)
  // Room above the highest one for its number.
  const height = (seconds: number) => seconds / most * 87
  // The number of a low day goes under its point, out of the way of the line, unless that is too near the bottom.
  const under = (index: number) => {
    const { seconds } = days[index]!
    return chart === 'line' && height(seconds) > 14 && [days[index - 1], days[index + 1]].every(near => !near || near.seconds > seconds)
  }
  const grid = gridMinutes(most / 60)
  const nameOf = ({ date }: DeskDay, index: number) => index === 6 ? text.home.today : date.toLocaleDateString([], { weekday: 'short' })
  return (
    <div class="week">
      <div class="section-head">
        <h3>{words.week}</h3>
        <button type="button" class="quiet small" title={words.switchChart} onClick={() => {
          localStorage.setItem(ChartKey, next)
          setChart(next)
        }}><span class="unseen">{words.switchChart}: </span>{words.charts[chart]} <span aria-hidden="true">⇄</span></button>
      </div>
      <div class={`plot ${chart}`}>
        {chart !== 'heatmap' && grid.map(minutes =>
          <span key={minutes} class="grid-line" style={{ '--at': height(minutes * 60) / 100 }} aria-hidden="true"><span>{minutes && grid[1]! >= 60 ? hours.format(minutes / 60) : minutes}</span></span>)}
        {chart !== 'heatmap' && goal > 0 && <span class="goal-line" style={{ '--at': height(goal * 60) / 100 }} />}
        {chart !== 'heatmap' && total > 0 && <span class="average-line" style={{ '--at': height(total / 7) / 100 }} />}
        {chart === 'line' && (
          <svg viewBox="0 0 700 100" preserveAspectRatio="none" aria-hidden="true">
            <polyline points={days.map(({ seconds }, index) => `${index * 100 + 50},${100 - height(seconds)}`).join(' ')} />
          </svg>
        )}
        <ol>
          {days.map((day, index) => (
            <li key={day.date.getTime()}>
              <span class="unseen">{day.date.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })}: {text.duration(day.seconds)}</span>
              <span class="mark-space" aria-hidden="true">
                {chart === 'heatmap'
                  ? <span class={`dot level${day.seconds ? Math.min(Math.ceil(day.seconds / most * 4), 4) : 0}`}>{minutesOf(day)}</span>
                  : <>
                      <span class="point" style={chart === 'bars' ? { height: `${height(day.seconds)}%` } : { bottom: `${height(day.seconds)}%` }} />
                      <span class={under(index) ? 'value under-point' : 'value'} style={{ bottom: `${height(day.seconds)}%` }}>{minutesOf(day)}</span>
                    </>}
              </span>
              <span class="bar-name" aria-hidden="true">{nameOf(day, index)}</span>
            </li>
          ))}
        </ol>
      </div>
      <p class="hint guides">
        {total === 0 ? words.noReading : chart !== 'heatmap' && <span class="average">{words.average(average)}</span>}
        {chart !== 'heatmap' && goal > 0 && <span class="goal">{words.goal(goal)}</span>}
      </p>
    </div>
  )
}

function TodaySessions() {
  const { view } = useLibrary()
  const sessions = sessionsToday(view, new Date())
  return (
    <>
      <p class="hint">{words.sessionsHint}</p>
      {sessions.length === 0 ? <p>{words.noSessions}</p> : (
        <table>
          <thead><tr><th scope="col">{words.start}</th><th scope="col">{text.book.length}</th><th scope="col">{text.book.device}</th></tr></thead>
          <tbody>{sessions.map(({ id, bookId, startedAt, seconds, device }) => (
            <tr key={id}>
              <td>{clock(startedAt)}</td>
              <td>{text.duration(seconds)}</td>
              <td class="long">{device || text.book.unknownDevice}<span class="hint under">{view.byId.get(bookId)?.title}</span></td>
            </tr>
          ))}</tbody>
        </table>
      )}
    </>
  )
}

function Today() {
  const { view } = useLibrary()
  const { goalMinutes: goal, cards, notes } = view
  const days = useMemo(() => readingWeek(view, new Date()), [view])
  const minutes = minutesOf(days[6]!)
  const due = dueCards(cards, Date.now()).length
  const highlights = reviewable(notes).length > 0 && dueHighlights(notes, savedReviews(), Date.now()).length
  return (
    <section class="panel today">
      <h2>{text.home.today}</h2>
      <p class="total">{words.minutes(minutes)}</p>
      {goal > 0 && <><p class="hint">{minutes >= goal ? text.statistics.reached : words.goalProgress(minutes, goal)}</p><Progress wavy fraction={Math.min(minutes / goal, 1)} /></>}
      {view.desk.week && <Week days={days} goal={goal} />}
      <div class="actions">
        <a class="button quiet small" href="#/statistics">{text.statistics.title}</a>
        <Opener label={words.sessions} title={words.sessions}>{() => <TodaySessions />}</Opener>
      </div>
      {sends.has('word') && cards.length > 0 && <p><a href="#/words">{text.words.title}</a>{due > 0 && ` (${text.words.due(due)})`}</p>}
      {highlights !== false && <p><a href="#/highlights">{text.highlights.title}</a>{highlights > 0 && ` (${text.highlights.due(highlights)})`}</p>}
    </section>
  )
}

/** What the phone has in the menu of a card. */
function CardMenu({ book, onLog, onDone }: { book: Book; onLog: () => void; onDone: () => void }) {
  const { change } = useLibrary()
  const [finishing, setFinishing] = useState(false)
  const set = (status: keyof typeof Chosen) => {
    change([{ kind: 'status', at: stampFor(book), book: book.id, hash: book.fileHash, status: Chosen[status] }])
    onDone()
  }
  const action = (label: string, icon: string, onClick: () => void) =>
    <li><button type="button" onClick={onClick}><Icon path={icon} />{label}</button></li>
  if (finishing) return (
    <>
      <p>{words.finishConfirm}</p>
      <div class="actions">
        <button type="button" onClick={() => set('finished')}>{words.finish}</button>
        <button type="button" class="quiet" onClick={() => setFinishing(false)}>{text.add.cancel}</button>
      </div>
    </>
  )
  return (
    <ul class="menu">
      <li><a href={bookLink(book.id)}><Icon path={Icons.details} />{words.details}</a></li>
      {sends.has('log') && isOffline(book) && action(words.log, Icons.log, onLog)}
      {sends.has('status') && book.fileHash && (
        <>
          {action(text.status.notReading, Icons.notReading, () => set('notReading'))}
          {action(words.pause, Icons.pause, () => set('paused'))}
          {action(words.finish, Icons.finish, () => setFinishing(true))}
        </>
      )}
    </ul>
  )
}

const Icons = {
  details: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 11v5M12 8v.01',
  log: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3.5 2',
  notReading: 'M7 4h10v16l-5-4-5 4zM10 8l4 4M14 8l-4 4',
  pause: 'M9 5v14M15 5v14',
  finish: 'M5 12.5l4.5 4.5L19 7.5',
}

type Open = (book: Book, sheet: 'menu' | 'log') => void

/** The whole card does the one thing that is likely wanted. The rest is in its menu. */
function DeskCard({ book, onOpen }: { book: Book; onOpen: Open }) {
  const { view } = useLibrary()
  const finishBy = view.finishBy.get(book.id)
  const percent = shownPercent(book)
  const title = titleOf(book)
  const main = (label: string, href?: string) => {
    const name = `${label}: ${title}`
    return href ? <a class="button small main" href={href} aria-label={name}>{label}</a>
      : <button type="button" class="small main" aria-label={name} onClick={() => onOpen(book, 'log')}>{label}</button>
  }
  return (
    <li class={`panel desk-card ${deskFormat(book)}`}>
      <Cover book={book} />
      <div class="desk-words">
        <h3>{title}</h3>
        {book.author && <p class="hint">{book.author}</p>}
        <p class="facts">
          <span class="badge">{text.formats[book.format] ?? book.format}</span>
          <b>{book.format === 'PHYSICAL' && book.pages > 0 ? words.pages(Math.floor(book.pages * percent), book.pages) : words.read(text.percent(percent))}</b>
          <FileState book={book} small />
        </p>
        <Progress wavy fraction={percent} />
        {finishBy && <p class="hint">{planText(book, finishBy, view.finishedFrom)}</p>}
        {canOpen(book) ? main(words.continue, readLink(book.id))
          : sends.has('log') && isOffline(book) ? main(book.format === 'AUDIOBOOK' ? words.logListening : words.log)
            : main(words.details, bookLink(book.id))}
      </div>
      <button type="button" class="tool more" aria-label={words.more(title)} title={words.more(title)} onClick={() => onOpen(book, 'menu')}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v.01M12 12v.01M12 19v.01" /></svg>
      </button>
    </li>
  )
}

function ChooseBook({ books, onDone }: { books: Book[]; onDone: () => void }) {
  const { change } = useLibrary()
  const [query, setQuery] = useState('')
  const found = books.filter(book => matches(query, book.title, book.author))
  return (
    <>
      <Search label={text.bookList.search} value={query} onChange={setQuery} />
      <p class="hint" role="status">{found.length === 0 ? text.bookList.none : found.length > Choices ? words.firstOf(Choices, found.length) : text.books(found.length)}</p>
      <ul class="menu">
        {found.slice(0, Choices).map(book => (
          <li key={book.id}>
            <button type="button" onClick={() => {
              change([{ kind: 'status', at: stampFor(book), book: book.id, hash: book.fileHash, status: Chosen.reading }])
              onDone()
            }}><Cover book={book} /><span>{titleOf(book)}{book.author && <span class="hint under">{book.author}</span>}</span></button>
          </li>
        ))}
      </ul>
    </>
  )
}

function Current({ books, onOpen }: { books: Book[]; onOpen: Open }) {
  const { view } = useLibrary()
  // A card stays where it is while this page is open, also when another device reads on.
  const order = useRef<string[]>([])
  const cards = inOrder(books, order.current)
  order.current = cards.map(({ id }) => id)
  const [chosen, setChosen] = useState<DeskFormat | null>(null)
  const counts = DeskFormats.map(format => [format, cards.filter(book => deskFormat(book) === format).length] as const).filter(([, count]) => count > 0)
  const filter = counts.length > 1 && counts.some(([format]) => format === chosen) ? chosen : null
  const tab = (format: DeskFormat | null, name: string, count: number): ComponentChildren =>
    <button key={name} type="button" class="quiet small" aria-pressed={filter === format} onClick={() => setChosen(format)}>{name} {count}</button>
  return (
    <section class="current">
      <div class="section-head">
        <h2>{words.current}{cards.length > 0 && counts.length < 2 && ` · ${cards.length}`}</h2>
        {sends.has('status') && <Opener label={words.add} title={words.choose}>{close => <ChooseBook books={canStart(view, books)} onDone={close} />}</Opener>}
      </div>
      {counts.length > 1 && (
        <div class="tabs" role="group" aria-label={text.bookList.format}>
          {tab(null, words.all, cards.length)}
          {counts.map(([format, count]) => tab(format, words.formats[format], count))}
        </div>
      )}
      {cards.length === 0 ? <div class="panel"><h3>{words.empty}</h3><p>{words.emptyHint}</p><p><a href="#/books">{words.openLibrary}</a></p></div>
        : <ul class="desk-cards">{cards.filter(book => !filter || deskFormat(book) === filter).map(book => <DeskCard key={book.id} book={book} onOpen={onOpen} />)}</ul>}
    </section>
  )
}

function Next({ next, suggestions, onManage }: { next: Book[]; suggestions: Book[]; onManage: () => void }) {
  const { view } = useLibrary()
  const [all, setAll] = useState(false)
  const count = view.desk.nextCount
  return (
    <section class="next">
      <div class="section-head">
        <h2>{text.home.next}</h2>
        {sends.has('readNext') && readNext(view).length > 0 && <button type="button" class="quiet small" onClick={onManage}>{words.queue.manage}</button>}
        {next.length > count && <button type="button" class="quiet small" aria-expanded={all} onClick={() => setAll(!all)}>{all ? words.showLess : words.viewAll(next.length)}</button>}
      </div>
      {suggestions.length > 0 && <p class="hint">{words.suggestions}</p>}
      {next.length + suggestions.length > 0 ? <BookList asList books={next.length ? next.slice(0, all ? undefined : count) : suggestions} />
        : <p><a href="#/books">{words.findNext}</a></p>}
    </section>
  )
}

export function DeskPage() {
  const { view } = useLibrary()
  // Each column is as long as what is in it: one book being read leaves no hole beside a long day.
  const wide = useMedia('(min-width: 58.5rem) and (orientation: landscape)')
  // Kept here, not in its card: turning a tablet moves the cards, and what was typed must outlive that.
  const [open, setOpen] = useState<{ book: Book; sheet: 'menu' | 'log' } | null>(null)
  const [managing, setManaging] = useState(false)
  const close = () => setOpen(null)
  const { current, next, suggestions } = useMemo(() => desk(view), [view])
  const added = useMemo(() => recentlyAdded(view, 12), [view])
  if (view.books.length === 0) return <Page title={text.nav.desk}><p><NoBooks /></p></Page>
  const today = view.desk.today && <Today />
  const books = <Current books={current} onOpen={(book, sheet) => setOpen({ book, sheet })} />
  const reading = view.desk.next && <Next next={next} suggestions={suggestions} onManage={() => setManaging(true)} />
  const news = (
    <section class="added">
      <h2>{text.home.added}</h2>
      <BookList books={added} />
    </section>
  )
  return (
    <Page title={text.nav.desk} class="desk" tools={(
      <a class="tool" href="#/search" aria-label={text.bookList.search} title={text.bookList.search}><Icon path="M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM15.5 15.5 20 20" /></a>
    )}>
      <RunningTimer />
      {wide ? (
        <div class={today || reading ? 'columns' : undefined}>
          <div>{books}{news}</div>
          {(today || reading) && <div>{today}{reading}</div>}
        </div>
      ) : <>{today}{books}{reading}{news}</>}
      {managing && <Sheet title={words.queue.manage} onClose={() => setManaging(false)}><ManageQueue /></Sheet>}
      {open?.sheet === 'menu' && (
        <Sheet key="menu" title={titleOf(open.book)} lead={<Cover book={open.book} />} hint={open.book.author} onClose={close}>
          <CardMenu book={open.book} onLog={() => setOpen({ ...open, sheet: 'log' })} onDone={close} />
        </Sheet>
      )}
      {open?.sheet === 'log' && <Sheet key="log" title={text.book.log} onClose={close}><LogSession book={open.book} onDone={close} /></Sheet>}
    </Page>
  )
}
