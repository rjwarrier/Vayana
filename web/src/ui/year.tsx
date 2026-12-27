/** The user's year at a glance, as the shareable review of Android. */
import { useMemo, useState } from 'preact/hooks'
import type { ComponentChildren } from 'preact'
import { yearReview } from '../library/statistics.ts'
import { text } from '../text.ts'
import { useLibrary } from './books.tsx'
import { Opener, Page, Problem, Status, useWork, weekday } from './parts.tsx'
import { bookLink } from './router.ts'
import { ShareCard } from './share.tsx'

const words = text.year

export function YearPage() {
  const { view } = useLibrary()
  const year = useMemo(() => yearReview(view, new Date()), [view])
  const [copied, setCopied] = useState(false)
  const { problem, run } = useWork()
  if (!year) return <Page title={words.title}><p>{words.none}</p></Page>
  const time = text.duration(year.seconds)
  const { topBook, topAuthor, longest } = year
  const facts = (title: string, all: [string, ComponentChildren][]) => (
    <section>
      <h2>{title}</h2>
      <dl class="panel">{all.map(([name, value]) => value && <><dt>{name}</dt><dd>{value}</dd></>)}</dl>
    </section>
  )
  return (
    <Page title={words.title}>
      <p class="total">{year.year}</p>
      {facts(words.overview, [
        [words.finished, year.finished.toLocaleString()], [words.time, time], [words.days, year.activeDays.toLocaleString()],
        [words.longest, longest && words.pages(longest.title || text.book.untitled, longest.pages)],
      ])}
      {year.seconds > 0 && facts(words.habits, [
        [words.streak, words.streakDays(year.streak)],
        [words.month, year.busiestMonth !== null && new Date(year.year, year.busiestMonth, 1).toLocaleDateString([], { month: 'long' })],
        [words.day, year.busiestDay !== null && weekday(year.busiestDay)],
        [words.kind, year.kind && words.kinds[year.kind]],
      ])}
      {(topBook || topAuthor) && (
        <div class="goals">
          {topBook && (
            <section class="panel">
              <h2>{words.topBook}</h2>
              <p><a href={bookLink(topBook.book.id)}>{topBook.book.title || text.book.untitled}</a></p>
              <p class="hint">{text.duration(topBook.seconds)}</p>
            </section>
          )}
          {topAuthor && (
            <section class="panel">
              <h2>{words.topAuthor}</h2>
              <p>{topAuthor.name}</p>
              <p class="hint">{text.statistics.yearBooks(topAuthor.books, 0)}</p>
            </section>
          )}
        </div>
      )}
      {facts(words.marks, [
        [words.highlights, year.highlights.toLocaleString()], [words.notes, year.notes.toLocaleString()], [words.words, year.words.toLocaleString()],
      ])}
      <div class="actions">
        <button type="button" class="quiet" onClick={() => void run(async () => {
          await navigator.clipboard.writeText(words.share(year.year, year.finished, time, words.streakDays(year.streak)))
          setCopied(true)
        })}>{words.copy}</button>
        <Opener label={text.share.shareImage} title={words.title}>{() => {
          const shared = words.share(year.year, year.finished, time, words.streakDays(year.streak))
          return <ShareCard card={{ passage: shared }} asText={shared} />
        }}</Opener>
      </div>
      <Status>{copied && words.copied}</Status>
      <Problem error={problem} />
    </Page>
  )
}
