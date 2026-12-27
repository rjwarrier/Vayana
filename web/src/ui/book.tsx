import type { ComponentChildren } from 'preact'
import { useMemo } from 'preact/hooks'
import { sends } from '../flags.ts'
import { allNotes, canOpen, isOffline, selectNotes, stampFor, statusOf, type Book, type Selection } from '../library/books.ts'
import { text } from '../text.ts'
import { Cover, StatusLine, useLibrary } from './books.tsx'
import { BookTools, ChooseRating } from './manage.tsx'
import { Notes } from './notebook.tsx'
import { DeleteSession } from './log.tsx'
import { day, Page, Problem, Select, Status, useWork } from './parts.tsx'
import { readLink } from './router.ts'

const words = text.book
const SessionsShown = 10

/** A description as plain text. Some come with HTML in them; parsing it like this neither runs nor loads anything. */
function plain(description: string): string {
  if (!/[<&]/.test(description)) return description
  const spaced = description.replace(/<(br|\/p|\/div|\/li)\b[^>]*>/gi, '\n')
  return (new DOMParser().parseFromString(spaced, 'text/html').body.textContent ?? '').replace(/\n{3,}/g, '\n\n').trim()
}

export const Chosen = { reading: 'READING', paused: 'PAUSED', dnf: 'DNF', notReading: 'NOT_READING', finished: 'FINISHED' } as const

function ChooseStatus({ book }: { book: Book }) {
  const { view, change } = useLibrary()
  const status = statusOf(book, view.finishedFrom)
  const names: Record<string, string> = { ...text.status, reading: book.percent >= 1 && status !== 'reading' ? words.again : text.status.reading }
  return (
    <Select id="status" label={text.bookList.status} value={status}
      options={[...status === 'notStarted' ? [status] : [], ...Object.keys(Chosen)].map((value): [string, string] => [value, names[value]!])}
      onChange={value => change([{
        kind: 'status', at: stampFor(book), book: book.id, hash: book.fileHash, status: Chosen[value as keyof typeof Chosen],
      }])} />
  )
}

function OpenBook({ book }: { book: Book }) {
  const { kept, keep, unkeep } = useLibrary()
  const { busy, problem, run } = useWork()
  const here = kept.has(book.file!.id)
  return (
    <>
      <div class="actions">
        <a class="button" href={readLink(book.id)}>{words.read}</a>
        <button type="button" class="quiet" disabled={busy}
          onClick={() => void run(() => here ? unkeep([book.file!.id]) : keep(book))}>{here ? words.unkeep : words.keep}</button>
      </div>
      <Status>{busy ? words.keeping : here && words.kept}</Status>
      <Problem error={problem} />
    </>
  )
}

export function BookPage({ book, only }: { book: Book | undefined; only: (changes: Partial<Selection>) => void }) {
  const { view } = useLibrary()
  const own = useMemo(() => book ? {
    sessions: view.sessions.filter(session => session.bookId === book.id).sort((a, b) => b.startedAt - a.startedAt),
    shelves: view.shelves.filter(shelf => shelf.books.includes(book)),
    description: plain(book.description),
    notes: [false, true].map(popular => selectNotes(
      { ...view, notes: view.notes.filter(note => note.bookId === book.id) }, { ...allNotes, popular })[0]?.notes ?? []),
  } : null, [view, book])
  if (!book || !own) return <Page title={text.bookList.title}><p>{words.missing}</p></Page>

  const links = (items: { name: string; to: Partial<Selection> }[]) => items.map(({ name, to }) =>
    <a key={name} class="chip" href="#/books" onClick={() => only(to)}>{name}</a>)
  const facts: [string, ComponentChildren][] = [
    [words.rating, !sends.has('rating') && book.rating > 0 && words.stars(book.rating)],
    [words.shelves, own.shelves.length > 0 && links(own.shelves.map(({ id, name }) => ({ name, to: { shelf: id } })))],
    [words.tags, book.tags.length > 0 && links(book.tags.map(tag => ({ name: tag, to: { tag } })))],
    [words.format, text.formats[book.format] ?? book.format],
    [words.loan, book.borrowed && (book.returnAt > 0 ? words.dueBack(day(book.returnAt)) : words.borrowed)],
    [words.pages, book.pages > 0 && book.pages.toLocaleString()],
    [words.time, book.readSeconds > 0 && text.duration(book.readSeconds)],
    [words.added, book.createdAt > 0 && day(book.createdAt)],
    [words.started, book.startedAt > 0 && day(book.startedAt)],
    [words.lastRead, book.lastReadAt > 0 && day(book.lastReadAt)],
    [words.finished, book.finishedAt > 0 && day(book.finishedAt)],
    [words.reason, book.dispositionReason],
  ]
  const [notes, popular] = own.notes
  const editable = sends.has('log') && isOffline(book)
  return (
    <Page title={book.title || words.untitled} class="book" apart>
      <Cover book={book} />
      <div class="about">
        {book.author && <p class="author">{book.author}</p>}
        {book.series && <p class="hint">{words.series(book.series, book.seriesNumber)}</p>}
        <p><StatusLine book={book} /></p>
        {sends.has('status') && book.fileHash && <ChooseStatus book={book} />}
        {sends.has('rating') && <ChooseRating book={book} />}
        {canOpen(book)
          ? <><OpenBook book={book} />{!sends.has('position') && <p class="hint">{words.onlyHere}</p>}</>
          : !isOffline(book) && <p class="hint">{book.file ? words.otherFormat : words.noFile}</p>}
      </div>
      <BookTools book={book} />
      <div class="cards">
        <dl class="panel">{facts.map(([name, value]) => value && <><dt>{name}</dt><dd>{value}</dd></>)}</dl>
        {own.description && <section class="panel"><h2>{words.description}</h2><p class="prose">{own.description}</p></section>}
        {own.sessions.length > 0 && (
          <section class="panel">
            <h2>{words.sessions}</h2>
            {own.sessions.length > SessionsShown && <p class="hint">{words.lastSessions(SessionsShown, own.sessions.length)}</p>}
            <table>
              <thead><tr><th scope="col">{words.when}</th><th scope="col">{words.length}</th><th scope="col">{words.device}</th>{editable && <th scope="col"><span class="unseen">{words.unlog}</span></th>}</tr></thead>
              <tbody>
                {own.sessions.slice(0, SessionsShown).map(session => (
                  <tr key={session.id}>
                    <td>{day(session.startedAt)}</td>
                    <td>{text.duration(session.seconds)}</td>
                    <td>{session.device || words.unknownDevice}</td>
                    {editable && <td><DeleteSession book={book} session={session} /></td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}
      </div>
      {notes!.length > 0 && <section><h2>{text.notebook.title}</h2><Notes notes={notes!} /></section>}
      {popular!.length > 0 && <section><h2>{text.notebook.popularTitle}</h2><Notes notes={popular!} /></section>}
    </Page>
  )
}
