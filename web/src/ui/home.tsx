import { continueReading, minutesToday, readNext, recentlyAdded, type Book } from '../library/books.ts'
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
  return (
    <Page title={text.nav.home}>
      {view.books.length === 0 && <p>{words.empty}</p>}
      <section class="panel today">
        <h2>{words.today}</h2>
        <p>{words.minutes(minutes, view.goalMinutes)}</p>
        <Progress fraction={Math.min(minutes / view.goalMinutes, 1)} />
      </section>
      <Row title={words.continue} books={continueReading(view)} />
      <Row title={words.next} books={readNext(view)} />
      <Row title={words.added} books={recentlyAdded(view, 12)} />
    </Page>
  )
}
