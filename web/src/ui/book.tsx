import type { ComponentChildren } from 'preact'
import { useMemo } from 'preact/hooks'
import { canOpen, isOffline, selectNotes, type Book, type Selection } from '../library/books.ts'
import { text } from '../text.ts'
import { Cover, StatusLine, useLibrary } from './books.tsx'
import { Notes } from './notebook.tsx'
import { day, Page } from './parts.tsx'
import { readLink } from './router.ts'

const words = text.book
const SessionsShown = 10

/** A description as plain text. Some come with HTML in them; parsing it like this neither runs nor loads anything. */
function plain(description: string): string {
  if (!/[<&]/.test(description)) return description
  const spaced = description.replace(/<(br|\/p|\/div|\/li)\b[^>]*>/gi, '\n')
  return (new DOMParser().parseFromString(spaced, 'text/html').body.textContent ?? '').replace(/\n{3,}/g, '\n\n').trim()
}

export function BookPage({ book, only }: { book: Book | undefined; only: (changes: Partial<Selection>) => void }) {
  const { view } = useLibrary()
  const own = useMemo(() => book ? {
    sessions: view.sessions.filter(session => session.bookId === book.id).sort((a, b) => b.startedAt - a.startedAt),
    shelves: view.shelves.filter(shelf => shelf.books.includes(book)),
    description: plain(book.description),
    notes: [false, true].map(popular => selectNotes(
      { ...view, notes: view.notes.filter(note => note.bookId === book.id) }, { query: '', type: '', popular })[0]?.notes ?? []),
  } : null, [view, book])
  if (!book || !own) return <Page title={text.bookList.title}><p>{words.missing}</p></Page>

  const links = (items: { name: string; to: Partial<Selection> }[]) => items.map(({ name, to }) =>
    <a key={name} class="chip" href="#/books" onClick={() => only(to)}>{name}</a>)
  const facts: [string, ComponentChildren][] = [
    [words.rating, book.rating > 0 && words.stars(book.rating)],
    [words.shelves, own.shelves.length > 0 && links(own.shelves.map(({ id, name }) => ({ name, to: { shelf: id } })))],
    [words.tags, book.tags.length > 0 && links(book.tags.map(tag => ({ name: tag, to: { tag } })))],
    [words.format, text.formats[book.format] ?? book.format],
    [words.pages, book.pages > 0 && book.pages.toLocaleString()],
    [words.time, book.readSeconds > 0 && text.duration(book.readSeconds)],
    [words.added, book.createdAt > 0 && day(book.createdAt)],
    [words.started, book.startedAt > 0 && day(book.startedAt)],
    [words.lastRead, book.lastReadAt > 0 && day(book.lastReadAt)],
    [words.finished, book.finishedAt > 0 && day(book.finishedAt)],
    [words.reason, book.dispositionReason],
  ]
  const [notes, popular] = own.notes
  return (
    <Page title={book.title || words.untitled} class="book">
      <Cover book={book} />
      <div class="about">
        {book.author && <p class="author">{book.author}</p>}
        {book.series && <p class="hint">{words.series(book.series, book.seriesNumber)}</p>}
        <p><StatusLine book={book} /></p>
        {canOpen(book)
          ? <><a class="button" href={readLink(book.id)}>{words.read}</a><p class="hint">{words.onlyHere}</p></>
          : !isOffline(book) && <p class="hint">{book.file ? words.otherFormat : words.noFile}</p>}
      </div>
      <dl class="panel">{facts.map(([name, value]) => value && <><dt>{name}</dt><dd>{value}</dd></>)}</dl>
      {own.description && <section><h2>{words.description}</h2><p class="prose">{own.description}</p></section>}
      {notes!.length > 0 && <section><h2>{text.notebook.title}</h2><Notes notes={notes!} /></section>}
      {popular!.length > 0 && <section><h2>{text.notebook.popularTitle}</h2><Notes notes={popular!} /></section>}
      {own.sessions.length > 0 && (
        <section>
          <h2>{words.sessions}</h2>
          {own.sessions.length > SessionsShown && <p class="hint">{words.lastSessions(SessionsShown, own.sessions.length)}</p>}
          <table>
            <thead><tr><th scope="col">{words.when}</th><th scope="col">{words.length}</th><th scope="col">{words.device}</th></tr></thead>
            <tbody>
              {own.sessions.slice(0, SessionsShown).map(session => (
                <tr key={session.id}>
                  <td>{day(session.startedAt)}</td>
                  <td>{text.duration(session.seconds)}</td>
                  <td>{session.device || words.unknownDevice}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </Page>
  )
}
