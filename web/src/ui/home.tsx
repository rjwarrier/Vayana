import { continueReading, minutesToday, readNext, recentlyAdded, type Book } from '../library/books.ts'
import { sends } from '../flags.ts'
import { dueHighlights, reviewable, savedReviews } from '../library/highlights.ts'
import { dueCards } from '../library/words.ts'
import { text } from '../text.ts'
import { BookList, useLibrary } from './books.tsx'
import { Page, Progress } from './parts.tsx'

const words = text.home

const Row = ({ title, books }: { title: string; books: Book[] }) => books.length === 0 ? null : (
  <section>
    <h2>{title}</h2>
    <BookList books={books} />
  </section>
)

export function HomePage() {
  const { view } = useLibrary()
  const minutes = minutesToday(view, new Date())
  const due = dueCards(view.cards, Date.now()).length
  const highlights = reviewable(view.notes).length > 0 && dueHighlights(view.notes, savedReviews(), Date.now()).length
  return (
    <Page title={text.nav.home}>
      {view.books.length === 0 && <p>{words.empty}</p>}
      <section class="panel today">
        <h2>{words.today}</h2>
        <p>{words.minutes(minutes, view.goalMinutes)}</p>
        {view.goalMinutes > 0 && <Progress fraction={Math.min(minutes / view.goalMinutes, 1)} />}
        <p><a href="#/statistics">{text.statistics.title}</a></p>
        {sends.has('word') && view.cards.length > 0 && <p><a href="#/words">{text.words.title}</a>{due > 0 && ` (${text.words.due(due)})`}</p>}
        {highlights !== false && <p><a href="#/highlights">{text.highlights.title}</a>{highlights > 0 && ` (${text.highlights.due(highlights)})`}</p>}
      </section>
      <Row title={words.continue} books={continueReading(view)} />
      <Row title={words.next} books={readNext(view)} />
      <Row title={words.added} books={recentlyAdded(view, 12)} />
    </Page>
  )
}
