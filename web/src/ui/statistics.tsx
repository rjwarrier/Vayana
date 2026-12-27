import { useMemo, useState } from 'preact/hooks'
import { topLookups } from '../library/lookups.ts'
import { breakdown, DayParts, Periods, periodStats, summarize, yearInBooks, yearReview, type Breakdown, type Period } from '../library/statistics.ts'
import { text } from '../text.ts'
import { BookList, useLibrary } from './books.tsx'
import { Page, Progress, Select, weekday } from './parts.tsx'
import { bookLink } from './router.ts'

const words = text.statistics

const dayAndMonth = (date: Date) => date.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })
const monthAndYear = (date: Date) => date.toLocaleDateString([], { month: 'short', year: 'numeric' })
interface Bar { name: string; short: string; value: number; future?: boolean }

/** The bars are a picture of the table under them, which holds every number. */
function Chart({ title, column, unit, bars, show }: { title: string; column: string; unit: string; bars: Bar[]; show: (value: number) => string }) {
  const most = Math.max(...bars.map(({ value }) => value))
  // With many bars only some have room for a name.
  const every = Math.ceil(bars.length / 7)
  return (
    <figure class="chart">
      <figcaption>{title}{most > 0 && <span class="hint"> {words.most(show(most))}</span>}</figcaption>
      <div class="bars" aria-hidden="true">
        {bars.map(({ name, short, value, future }, index) => (
          <div key={name} title={future ? name : `${name}: ${show(value)}`}>
            <span class="bar-space"><span style={{ height: `${most ? value / most * 100 : 0}%` }} /></span>
            <span class="bar-name">{index % every === 0 ? short : ''}</span>
          </div>
        ))}
      </div>
      <details>
        <summary>{words.table}</summary>
        <table>
          <caption class="unseen">{title}</caption>
          <thead><tr><th scope="col">{column}</th><th scope="col">{unit}</th></tr></thead>
          <tbody>{bars.filter(({ future }) => !future).map(({ name, value }) => <tr key={name}><td>{name}</td><td>{show(value)}</td></tr>)}</tbody>
        </table>
      </details>
    </figure>
  )
}

/** One square a day, a column a week. The darker, the longer. */
function Days({ days, goal }: { days: { date: Date; minutes: number }[]; goal: number }) {
  const past = days.filter(({ minutes }) => minutes >= 0)
  const read = past.filter(({ minutes }) => minutes > 0).length
  const level = (minutes: number) => minutes <= 0 ? 0 : Math.min(Math.ceil(minutes / (goal || 20) * 2), 4)
  return (
    <section>
      <h2>{words.days}</h2>
      <p>{words.daysRead(read, past.length)}</p>
      <div class="days" aria-hidden="true">
        {days.map(({ date, minutes }) => minutes < 0 ? <span key={date.getTime()} class="to-come" />
          : <span key={date.getTime()} class={`level${level(minutes)}`} title={`${dayAndMonth(date)}: ${text.duration(minutes * 60)}`} />)}
      </div>
      <p class="hint key" aria-hidden="true">{words.less} {[0, 1, 2, 3, 4].map(value => <span key={value} class={`level${value}`} />)} {words.more}</p>
    </section>
  )
}

function Time({ period }: { period: Period }) {
  const { view } = useLibrary()
  const stats = useMemo(() => periodStats(view, period, new Date()), [view, period])
  if (!stats.sessions && !stats.finished) return <p>{words.nothing[period]}</p>
  const monthly = period === 'year' || period === 'all'
  const facts: [string, string | false][] = [
    [words.listened, stats.listened >= 60 && text.duration(stats.listened)],
    [words.activeDays, stats.activeDays.toLocaleString()],
    [words.sessions, stats.sessions.toLocaleString()],
    [words.average, stats.sessions > 0 && text.duration(stats.average)],
    [words.longest, stats.sessions > 0 && text.duration(stats.longest)],
    [words.finished, stats.finished.toLocaleString()],
  ]
  return (
    <>
      <p class="total">{text.duration(stats.seconds)}</p>
      {stats.before !== null && <p class="hint">{words.before[period as 'week'](text.duration(stats.before))}</p>}
      <dl class="panel">{facts.map(([name, value]) => value && <><dt>{name}</dt><dd>{value}</dd></>)}</dl>
      {stats.sessions > 0 && (
        <div class="charts">
          <Chart title={monthly ? words.byMonth : words.byDay} column={monthly ? words.month : words.day} unit={words.time} show={text.duration}
            bars={stats.buckets.map(({ start, seconds, future }) => ({
              name: monthly ? monthAndYear(start) : dayAndMonth(start), value: seconds, future,
              short: start.toLocaleDateString([], monthly ? { month: 'short' } : period === 'week' ? { weekday: 'short' } : { day: 'numeric' }),
            }))} />
          <Chart title={words.byWeekday} column={words.day} unit={words.time} show={text.duration}
            bars={stats.weekdays.map(({ day, seconds }) => ({ name: weekday(day), short: weekday(day).slice(0, 3), value: seconds }))} />
          <Chart title={words.byDayPart} column={words.dayPart} unit={words.time} show={text.duration}
            bars={DayParts.map((part, index) => ({ name: words.dayParts[part], short: words.dayParts[part], value: stats.dayParts[index]! }))} />
        </div>
      )}
      {stats.books.length > 0 && (
        <>
          <h3>{words.topBooks}</h3>
          <table>
            <thead><tr><th scope="col">{words.book}</th><th scope="col">{words.time}</th></tr></thead>
            <tbody>{stats.books.map(({ book, seconds }) => (
              <tr key={book.id}><td class="long"><a href={bookLink(book.id)}>{book.title || text.book.untitled}</a></td><td>{text.duration(seconds)}</td></tr>
            ))}</tbody>
          </table>
        </>
      )}
      {stats.devices.length > 0 && (
        <>
          <h3>{words.devices}</h3>
          <table>
            <thead><tr><th scope="col">{text.book.device}</th><th scope="col">{words.time}</th></tr></thead>
            <tbody>
              {stats.devices.map(({ name, seconds }) => <tr key={name}><td class="long">{name}</td><td>{text.duration(seconds)}</td></tr>)}
              {stats.unnamed > 0 && <tr><td>{text.book.unknownDevice}</td><td>{text.duration(stats.unnamed)}</td></tr>}
            </tbody>
          </table>
        </>
      )}
    </>
  )
}

/** Tags, authors and words. */
function Parts({ parts: { tags, authors, topAuthor, series, words: saved } }: { parts: Breakdown }) {
  const { view } = useLibrary()
  const looked = topLookups(view.lookups)
  return (
    <>
      {tags.length > 0 && (
        <section>
          <h2>{words.tags}</h2>
          <p class="hint">{words.tagsHint}</p>
          <table>
            <thead><tr><th scope="col">{words.tag}</th><th scope="col">{words.books}</th><th scope="col">{words.time}</th></tr></thead>
            <tbody>{tags.map(({ name, books, seconds }) => (
              <tr key={name}><td class="long">{name}</td><td>{books.toLocaleString()}</td><td>{text.duration(seconds)}</td></tr>
            ))}</tbody>
          </table>
        </section>
      )}
      {authors > 0 && (
        <section>
          <h2>{words.authors}</h2>
          <p>{words.authorCount(authors)}</p>
          {topAuthor && <p>{words.topAuthor(topAuthor.name, text.duration(topAuthor.seconds))}</p>}
          {series && <p>{words.series(series.name, series.finished, series.books)}</p>}
        </section>
      )}
      {saved && (
        <section>
          <h2>{words.growth}</h2>
          <p>{words.known(saved.known, view.cards.length)}</p>
          <div class="charts">
            <Chart title={words.newWords} column={words.week} unit={words.words} show={value => value.toLocaleString()}
              bars={saved.weeks.map(({ start, count }) => ({ name: dayAndMonth(start), short: start.toLocaleDateString([], { day: 'numeric', month: 'numeric' }), value: count }))} />
          </div>
        </section>
      )}
      {looked.length > 0 && (
        <section>
          <h2>{text.lookups.title}</h2>
          <p>{looked.map(({ word, count }) => `${word} (${count.toLocaleString()})`).join(', ')}</p>
          <p><a href="#/lookups">{text.lookups.seeAll}</a></p>
        </section>
      )}
    </>
  )
}

export function StatisticsPage({ period, setPeriod }: { period: Period; setPeriod: (period: Period) => void }) {
  const { view } = useLibrary()
  const [all, setAll] = useState(false)
  const summary = useMemo(() => summarize(view, new Date()), [view])
  const year = useMemo(() => yearInBooks(view, new Date()), [view])
  const parts = useMemo(() => breakdown(view, new Date()), [view])
  const hasYear = useMemo(() => yearReview(view, new Date()) !== null, [view])
  const { goalMinutes, yearGoal } = view
  const facts: [string, string | false][] = [
    [words.reading, summary.reading.toLocaleString()],
    [words.averagePercent, summary.reading > 0 && `${summary.averagePercent}%`],
    [words.read, summary.finished.toLocaleString()],
    [words.daysToFinish, summary.daysToFinish !== null && words.count(summary.daysToFinish)],
    [words.busiestDay, parts.busiestDay !== null && weekday(parts.busiestDay)],
    [words.finishedLastYear, parts.finishedLastYear > 0 && text.books(parts.finishedLastYear)],
  ]
  return (
    <Page title={words.title}>
      <div class="goals">
        <section class="panel">
          <h2>{text.home.today}</h2>
          <p>{text.home.minutes(summary.todayMinutes, goalMinutes)}</p>
          {goalMinutes > 0 && <Progress wavy fraction={Math.min(summary.todayMinutes / goalMinutes, 1)} />}
          {summary.todayListened > 0 && <p class="hint">{words.ofWhichListened(summary.todayListened)}</p>}
          <p class="hint">{words.lastWeek(text.duration(summary.weekMinutes * 60))}</p>
        </section>
        <section class="panel">
          <h2>{words.streak}</h2>
          <p>{words.streakDays(summary.streak)}</p>
          {summary.pace && <p class="hint">{words.pace(summary.pace.book.title || text.book.untitled, summary.pace.days)}</p>}
        </section>
        <section class="panel">
          <h2>{words.year(year.year)}</h2>
          <p>{words.yearBooks(year.books.length, yearGoal)}</p>
          {yearGoal > 0 && <Progress wavy fraction={Math.min(year.books.length / yearGoal, 1)} />}
          {year.goal && <p class="hint">{year.goal.left === 0 ? words.reached : words.goalLeft(year.goal.left, year.goal.daysEach)}</p>}
          {hasYear && <p><a href="#/year">{text.year.open}</a></p>}
        </section>
      </div>
      <section>
        <h2>{words.readingTime}</h2>
        <div class="period">
          <Select id="period" label={words.period} value={period} onChange={value => setPeriod(value as Period)}
            options={Periods.map(value => [value, words.periods[value]])} />
        </div>
        <Time period={period} />
      </section>
      <Days days={summary.days} goal={goalMinutes} />
      <section>
        <h2>{words.library}</h2>
        <dl class="panel">{facts.map(([name, value]) => value && <><dt>{name}</dt><dd>{value}</dd></>)}</dl>
      </section>
      <Parts parts={parts} />
      {year.books.length > 0 && (
        <section>
          <h2>{words.finishedIn(year.year)}</h2>
          <div class="charts">
            <Chart title={words.booksByMonth} column={words.month} unit={text.nav.books} show={value => value.toLocaleString()}
              bars={year.months.map((value, month) => {
                const start = new Date(year.year, month, 1)
                return { name: monthAndYear(start), short: start.toLocaleDateString([], { month: 'short' }), value, future: start > new Date() }
              })} />
          </div>
          <BookList books={all ? year.books : year.books.slice(0, 12)} />
          {!all && year.books.length > 12 && (
            <div class="actions"><button type="button" class="quiet" onClick={() => setAll(true)}>{words.showAll(year.books.length)}</button></div>
          )}
        </section>
      )}
    </Page>
  )
}
