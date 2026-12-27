/** Changing the library: ratings, Read next, shelves, details, deleting and restoring, for one book or several. */
import type { ComponentChildren, TargetedSubmitEvent } from 'preact'
import { useEffect, useState } from 'preact/hooks'
import { sends } from '../flags.ts'
import { detailOf, Details, isOffline, normalTags, stampFor, type Book, type DetailField, type Shelf } from '../library/books.ts'
import type { Edit, Store } from '../store/db.ts'
import type { Change } from '../sync/draft.ts'
import { text } from '../text.ts'
import { ChangeCover, EditOffline } from './add.tsx'
import { Chosen } from './book.tsx'
import { Cover, useLibrary } from './books.tsx'
import { day, Field, Page, Select, Sheet, Status } from './parts.tsx'

const words = text.book
const Day = 24 * 60 * 60 * 1000

export function ChooseRating({ book }: { book: Book }) {
  const { change } = useLibrary()
  // Quarter stars from elsewhere are shown as they are, but not offered.
  const steps = [...new Set([...Array.from({ length: 11 }, (_, index) => index / 2), book.rating])].sort((a, b) => a - b)
  return (
    <Select id="rating" label={words.rating} value={String(book.rating)}
      options={steps.map((step): [string, string] => [String(step), step ? words.stars(step) : words.noRating])}
      onChange={value => change([{ kind: 'rating', at: stampFor(book), book: book.id, rating: Number(value) }])} />
  )
}

/** A button that opens a dialog. The dialog gets a way to close itself. */
export function Opener({ label, name, title, danger, children }: {
  label: string; name?: string; title: string; danger?: boolean; children: (close: () => void) => ComponentChildren
}) {
  const [open, setOpen] = useState(false)
  const close = () => setOpen(false)
  return (
    <>
      <button type="button" class={danger ? 'danger' : 'quiet'} aria-label={name} onClick={() => setOpen(true)}>{label}</button>
      {open && <Sheet title={title} onClose={close}>{children(close)}</Sheet>}
    </>
  )
}

function DeleteBooks({ books, onDone }: { books: Book[]; onDone: () => void }) {
  const { change } = useLibrary()
  return (
    <Opener label={text.deleted.action} title={text.deleted.confirm(books.length)}>
      {close => (
        <>
          {books.length === 1 && <p><strong>{books[0]!.title || words.untitled}</strong></p>}
          <p>{books.length === 1 ? text.deleted.body : text.deleted.bodyMany}</p>
          <div class="actions">
            <button type="button" class="quiet" autofocus onClick={close}>{text.disconnect.cancel}</button>
            <button type="button" class="danger" onClick={() => {
              change(books.map(book => ({ kind: 'deletion', at: stampFor(book), book: book.id, deleted: true })))
              close()
              onDone()
            }}>{text.deleted.action}</button>
          </div>
        </>
      )}
    </Opener>
  )
}

export function BookTools({ book }: { book: Book }) {
  const { view, change } = useLibrary()
  const queued = book.readNextAt > 0
  const full = !queued && view.books.filter(({ readNextAt }) => readNextAt > 0).length >= view.readNextLimit
  const tools = [
    sends.has('readNext') && book.fileHash && (
      <button type="button" class="quiet" disabled={full}
        onClick={() => change([{ kind: 'readNext', at: stampFor(book), book: book.id, queued: !queued }])}>
        {queued ? words.removeNext : words.addNext}
      </button>
    ),
    sends.has('shelfBook') && <Opener label={words.chooseShelves} title={words.chooseShelves}>{() => <ChooseShelves book={book} />}</Opener>,
    sends.has('detail') && !book.mirrored && <Opener label={words.edit} title={words.edit}>{close => <EditDetails book={book} onDone={close} />}</Opener>,
    sends.has('offline') && isOffline(book) && <Opener label={words.progress} title={words.progress}>{close => <EditOffline book={book} onDone={close} />}</Opener>,
    sends.has('cover') && !book.mirrored && <Opener label={words.changeCover} title={words.changeCover}>{close => <ChangeCover book={book} onDone={close} />}</Opener>,
    sends.has('deletion') && <DeleteBooks books={[book]} onDone={() => { location.hash = '#/books' }} />,
  ].filter(Boolean)
  return tools.length === 0 ? null : (
    <div class="tools">
      <div class="actions">{tools}</div>
      {full && sends.has('readNext') && <p class="hint">{words.nextFull(view.readNextLimit)}</p>}
      {book.mirrored && sends.has('detail') && <p class="hint">{words.mirrored}</p>}
    </div>
  )
}

function ChooseShelves({ book }: { book: Book }) {
  const { view, change } = useLibrary()
  if (!view.shelves.length) return <p>{words.noShelves}</p>
  return (
    <div class="shelf-list">
      {view.shelves.map(shelf => {
        const on = shelf.books.some(({ id }) => id === book.id)
        return (
          <label key={shelf.id}>
            <input type="checkbox" checked={on}
              onChange={() => change([{ kind: 'shelfBook', at: Date.now(), shelf: shelf.id, book: book.id, on: !on }])} />
            {shelf.name}
          </label>
        )
      })}
    </div>
  )
}

export const DetailFields = ({ value }: { value: (field: DetailField) => string }) => (
  <>
    {(['title', 'author', 'series', 'seriesNumber', 'tagsCsv'] as const).map(field => (
      <Field key={field} name={field} label={words.fields[field]} maxLength={Details[field]} defaultValue={value(field)}
        {...field === 'title' && { required: true, pattern: '.*\\S.*' }} {...field === 'tagsCsv' && { hint: words.tagsHint }} />
    ))}
    <div class="field">
      <label for="description">{words.fields.description}</label>
      <textarea id="description" name="description" rows={6} maxLength={Details.description} defaultValue={value('description')} />
    </div>
  </>
)
export function typedDetails(form: HTMLFormElement): Record<DetailField, string> {
  const data = new FormData(form)
  const typed = (field: DetailField) => String(data.get(field) ?? '').replaceAll('\r\n', '\n').trim()
  return { ...Object.fromEntries((Object.keys(Details) as DetailField[]).map(field => [field, typed(field)])), tagsCsv: normalTags(typed('tagsCsv')) } as Record<DetailField, string>
}

function EditDetails({ book, onDone }: { book: Book; onDone: () => void }) {
  const { change } = useLibrary()
  function submit(event: TargetedSubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    const typed = typedDetails(event.currentTarget)
    const at = stampFor(book)
    change((Object.keys(Details) as DetailField[]).flatMap((field): Change[] => {
      const [from, to] = [detailOf(book, field), typed[field]]
      return from === to || (field === 'title' && !to) ? [] : [{ kind: 'detail', at, book: book.id, field, from, to }]
    }))
    onDone()
  }
  return (
    <form onSubmit={submit}>
      <DetailFields value={field => detailOf(book, field)} />
      <div class="actions"><button type="submit">{text.notebook.save}</button></div>
    </form>
  )
}

/** Without a [shelf], a new one. */
export function EditShelf({ shelf }: { shelf?: Shelf }) {
  const { change } = useLibrary()
  const shelfWords = text.shelves
  const send = (name: string | null, close: () => void) => {
    // Its books and a new name from elsewhere may be younger than this computer's clock says.
    change([{ kind: 'shelf', at: Math.max(Date.now(), (shelf?.changedAt ?? 0) + 1), shelf: shelf?.id ?? `shelf-${crypto.randomUUID()}`, name }])
    close()
  }
  return (
    <Opener label={shelf ? shelfWords.edit : shelfWords.add} name={shelf && shelfWords.editNamed(shelf.name)} title={shelf ? shelfWords.editTitle : shelfWords.add}>
      {close => (
        <form onSubmit={event => {
          event.preventDefault()
          send(String(new FormData(event.currentTarget).get('shelf-name')).trim(), close)
        }}>
          <Field name="shelf-name" label={shelfWords.name} required pattern=".*\S.*" maxLength={512} defaultValue={shelf?.name ?? ''} />
          <div class="actions">
            <button type="submit">{shelfWords.save}</button>
            {shelf && <button type="button" class="danger" onClick={() => send(null, close)}>{shelfWords.remove}</button>}
          </div>
          {shelf && <p class="hint">{shelfWords.removeHint}</p>}
        </form>
      )}
    </Opener>
  )
}

/** What can be done with several [books] at once. Each action asks first, with their number, and is sent as one commit. */
export function PickedBooks({ books, all, onAll, onDone }: { books: Book[]; all: number; onAll: () => void; onDone: () => void }) {
  const { view, change } = useLibrary()
  const listWords = text.bookList
  const choice = (label: string, fields: ComponentChildren, make: (book: Book, value: string) => Change[]) => (
    <Opener label={label} title={`${label}: ${text.books(books.length)}`}>
      {close => (
        <form onSubmit={event => {
          event.preventDefault()
          const value = String(new FormData(event.currentTarget).get('choice'))
          change(books.flatMap(book => make(book, value)))
          close()
          onDone()
        }}>
          {fields}
          <div class="actions"><button type="submit">{listWords.apply}</button></div>
        </form>
      )}
    </Opener>
  )
  const oneOf = (options: [string, string][]) => options.map(([value, name], index) => (
    <p key={value} class="choice"><label><input type="radio" name="choice" value={value} required defaultChecked={index === 0} /> {name}</label></p>
  ))
  const shelves = sends.has('shelfBook') && view.shelves.length > 0 && oneOf(view.shelves.map(({ id, name }) => [id, name]))
  const member = (on: boolean) => (book: Book, shelf: string): Change[] => [{ kind: 'shelfBook', at: Date.now(), shelf, book: book.id, on }]
  const tagged = (book: Book, value: string): Change[] => {
    const from = detailOf(book, 'tagsCsv')
    const to = normalTags(`${from},${value}`)
    return book.mirrored || from === to ? [] : [{ kind: 'detail', at: stampFor(book), book: book.id, field: 'tagsCsv', from, to }]
  }
  return (
    <div class="picked">
      <p role="status">{listWords.picked(books.length)}</p>
      <div class="actions">
        {books.length > 0 && (
          <>
            {shelves && choice(listWords.toShelf, shelves, member(true))}
            {shelves && choice(listWords.offShelf, shelves, member(false))}
            {sends.has('detail') && choice(listWords.addTags,
              <Field name="choice" label={words.fields.tagsCsv} hint={words.tagsHint} required maxLength={Details.tagsCsv} />, tagged)}
            {sends.has('status') && choice(listWords.setStatus, oneOf(Object.keys(Chosen).map(name => [name, text.status[name as keyof typeof Chosen]])),
              (book, value) => [{ kind: 'status', at: stampFor(book), book: book.id, hash: book.fileHash, status: Chosen[value as keyof typeof Chosen] }])}
            {sends.has('deletion') && <DeleteBooks books={books} onDone={onDone} />}
          </>
        )}
        {books.length < all && <button type="button" class="quiet" onClick={onAll}>{listWords.pickAll(all)}</button>}
        <button type="button" onClick={onDone}>{listWords.pickDone}</button>
      </div>
    </div>
  )
}

export function DeletedPage() {
  const { view, change } = useLibrary()
  const own = text.deleted
  return (
    <Page title={own.title}>
      <p><a href="#/books">{own.back}</a></p>
      <Status>{view.deleted.length === 0 && own.none}</Status>
      <ul class="rows">
        {view.deleted.map(({ book, at, until }) => (
          <li key={book.id}>
            <div class="gone">
              <Cover book={book} />
              <span class="words">
                <b>{book.title || words.untitled}</b>
                <span>{book.author}</span>
                <span class="state">{own.at(day(at))} {until > 0 && own.left(Math.ceil((until - Date.now()) / Day))}</span>
              </span>
              {sends.has('deletion') && (
                <button type="button" class="quiet" aria-label={own.restoreNamed(book.title || words.untitled)}
                  onClick={() => change([{ kind: 'deletion', at: stampFor(book), book: book.id, deleted: false }])}>{own.restore}</button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </Page>
  )
}

/**
 * Android compares the time of a title with that of the last reading, so a phone that was read on before it synced puts
 * the old one back (DESIGN.md 6.5). Shows the first change that this happened to.
 */
export function UndoneEdits({ store, repository }: { store: Store; repository: string }) {
  const { view, change } = useLibrary()
  const [undone, setUndone] = useState<Edit | null>(null)
  useEffect(() => {
    let left = false
    void store.edits().then(async edits => {
      const now = (edit: Edit) => {
        const book = view.byId.get(edit.book)
        return book && detailOf(book, edit.field)
      }
      const undoneNow = edits.find(edit => now(edit) === edit.from)
      if (!left) setUndone(undoneNow ?? null)
      // Somebody chose yet another value, or the book is gone.
      const settled = edits.filter(edit => ![edit.from, edit.to].includes(now(edit) ?? '\0'))
      if (settled.length) await store.forgetEdits(repository, settled)
    }).catch(() => undefined)
    return () => { left = true }
  }, [view])
  const book = undone && view.byId.get(undone.book)
  if (!undone || !book) return null
  const forget = async () => {
    setUndone(null)
    await store.forgetEdits(repository, [undone])
  }
  const own = text.undone
  return (
    <div class="note" role="status">
      <p>{own.title(words.fields[undone.field], book.title || words.untitled)} {undone.field !== 'description' && own.values(undone.from || own.empty, undone.to || own.empty)}</p>
      <div class="actions">
        <button type="button" onClick={() => void forget().then(() => change([{ ...undone, at: stampFor(book) }]))}>{own.again}</button>
        <button type="button" class="quiet" onClick={() => void forget()}>{own.leave}</button>
      </div>
    </div>
  )
}
