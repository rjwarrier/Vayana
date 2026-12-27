/** Adding books from files or by hand, changing covers, and the pages and dates of books read outside the app. */
import type { TargetedSubmitEvent } from 'preact'
import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { addFile, changeCover, newBook, readCover, readFile, type ReadFile } from '../library/add.ts'
import { stampFor, type Book } from '../library/books.ts'
import { noDetails } from '../library/details.ts'
import { fromDay, OfflineFormats, offlineFields, toDay, tracksPages, type OfflineState } from '../library/offline.ts'
import { text } from '../text.ts'
import { useLibrary } from './books.tsx'
import { DetailFields, typedDetails } from './manage.tsx'
import { Field, Page, Problem, Select, Status, Uploading, useWork } from './parts.tsx'
import { bookLink } from './router.ts'

const words = text.add

/** An upload that is given up when the user cancels or goes to another page. */
function useUpload() {
  const [fraction, setFraction] = useState<number | null>(null)
  const { problem, run } = useWork()
  const running = useRef<AbortController | null>(null)
  useEffect(() => () => running.current?.abort(), [])
  const start = (work: (onProgress: (fraction: number) => void, signal: AbortSignal) => Promise<void>) => void run(async () => {
    const { signal } = running.current = new AbortController()
    setFraction(0)
    try {
      await work(setFraction, signal)
    } catch (error) {
      if (!signal.aborted) throw error
    } finally {
      setFraction(null)
    }
  })
  return { fraction, problem, start, cancel: () => running.current?.abort() }
}

/** Back to the top once something was added or skipped: the button that was pressed is gone, and the news is up there. */
const useTop = (count: number) => useEffect(() => {
  if (!count) return
  scrollTo(0, 0)
  document.querySelector<HTMLElement>('h1')?.focus({ preventScroll: true })
}, [count])

interface Added { id: string; title: string }

export function AddPage() {
  const [files, setFiles] = useState<File[]>([])
  const [added, setAdded] = useState<Added[]>([])
  const [count, setCount] = useState(0)
  useTop(count)
  const take = (list: FileList | null | undefined) => setFiles(last => [...last, ...list ?? []])
  useEffect(() => {
    // Anywhere on the page: a file dropped beside a small box would replace the app with that file.
    const over = (event: DragEvent) => event.preventDefault()
    const drop = (event: DragEvent) => {
      event.preventDefault()
      take(event.dataTransfer?.files)
    }
    addEventListener('dragover', over)
    addEventListener('drop', drop)
    return () => {
      removeEventListener('dragover', over)
      removeEventListener('drop', drop)
    }
  }, [])
  const done = (book?: Added) => {
    if (book) setAdded(last => [...last, book])
    setFiles(([, ...rest]) => rest)
    setCount(last => last + 1)
  }
  return (
    <Page title={words.title} class="form">
      <AddedBooks books={added} />
      {files.length > 0
        ? <AddFile key={count} file={files[0]!} left={files.length - 1} onDone={done} />
        : (
          <>
            <Field name="files" type="file" label={words.files} hint={words.filesHint} multiple accept=".epub,.pdf,application/epub+zip,application/pdf"
              onInput={event => take(event.currentTarget.files)} />
            <p><a href="#/add/offline">{words.offlineLink}</a></p>
          </>
        )}
    </Page>
  )
}

const AddedBooks = ({ books }: { books: Added[] }) => (
  <div role="status">
    {books.length > 0 && <p class="note">{words.added} {books.map(({ id, title }, index) => <>{index > 0 && ', '}<a key={id} href={bookLink(id)}>{title}</a></>)}</p>}
  </div>
)

function AddFile({ file, left, onDone }: { file: File; left: number; onDone: (added?: Added) => void }) {
  const { store, session, view, change } = useLibrary()
  const [read, setRead] = useState<ReadFile | null>(null)
  const [refused, setRefused] = useState<unknown>(null)
  const { fraction, problem, start, cancel } = useUpload()
  useEffect(() => {
    let gone = false
    readFile(file).then(result => { if (!gone) setRead(result) }, error => { if (!gone) setRefused(error) })
    return () => { gone = true }
  }, [])
  const cover = useMemo(() => read?.cover && URL.createObjectURL(new Blob([read.cover])), [read])
  useEffect(() => () => { if (cover) URL.revokeObjectURL(cover) }, [cover])
  const same = read && view.books.find(({ fileHash }) => fileHash === read.hash)
  function submit(event: TargetedSubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    const details = typedDetails(event.currentTarget)
    start(async (onProgress, signal) => {
      const added = await addFile(store, session, read!, details, onProgress, signal)
      change([added])
      if (added.kind === 'book') onDone({ id: added.book, title: details.title })
    })
  }
  const skip = <button type="button" class="quiet" onClick={() => onDone()}>{words.skip}</button>
  return (
    <>
      <p><strong class="name">{words.file(file.name, left)}</strong></p>
      <Status>{!read && !refused ? words.reading : read && !same && fraction === null && words.check}</Status>
      <Problem error={refused} />
      {same ? <p class="note">{words.have} <a href={bookLink(same.id)}>{same.title || text.book.untitled}</a></p> : read && (
        <form onSubmit={submit}>
          <fieldset disabled={fraction !== null}>
            {cover && <img class="preview" src={cover} alt="" />}
            <DetailFields value={field => read.details[field]} />
          </fieldset>
          <Problem error={problem} />
          {fraction === null
            ? <div class="actions"><button type="submit">{words.submit}</button>{skip}</div>
            : <><Uploading fraction={fraction} /><div class="actions"><button type="button" class="quiet" onClick={cancel}>{words.cancel}</button></div></>}
        </form>
      )}
      {(refused || same) && <div class="actions">{skip}</div>}
    </>
  )
}

export function ChangeCover({ book, onDone }: { book: Book; onDone: () => void }) {
  const { store, session, change } = useLibrary()
  const { fraction, problem, start } = useUpload()
  function submit(event: TargetedSubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    const image = new FormData(event.currentTarget).get('image') as File
    start(async (onProgress, signal) => {
      change([await changeCover(store, session, book.id, await readCover(image), onProgress, signal, () => stampFor(book))])
      onDone()
    })
  }
  return (
    <form onSubmit={submit}>
      <Field name="image" type="file" accept="image/*" required label={words.image} hint={words.imageHint} />
      <Problem error={problem} />
      {fraction !== null && <Uploading fraction={fraction} />}
      <div class="actions"><button type="submit" disabled={fraction !== null}>{words.save}</button></div>
    </form>
  )
}

// ---- Books read outside the app ----

const nothing: OfflineState = { pages: 0, page: null, startedAt: 0, finishedAt: 0, borrowed: false, returnAt: 0 }

function OfflineFields({ format, state }: { format: string; state: OfflineState }) {
  const [borrowed, setBorrowed] = useState(state.borrowed)
  const today = toDay(Date.now())
  const date = (name: 'startedAt' | 'finishedAt', label: string) => (
    <Field name={name} type="date" label={label} max={today} defaultValue={toDay(state[name])}
      onInput={event => (event.currentTarget.form!.elements.namedItem('finishedAt') as HTMLInputElement).setCustomValidity('')} />
  )
  return (
    <>
      {tracksPages(format) && (
        <>
          <Field name="pages" type="number" min={1} max={100_000} label={words.pages} defaultValue={state.pages ? String(state.pages) : ''} />
          <Field name="page" type="number" min={0} max={100_000} label={words.page} defaultValue={state.page === null ? '' : String(state.page)} />
        </>
      )}
      {date('startedAt', words.started)}
      {date('finishedAt', words.finished)}
      {format === 'PHYSICAL' && (
        <>
          <div class="field check">
            <label for="borrowed">{words.borrowed}</label>
            <input id="borrowed" name="borrowed" type="checkbox" checked={borrowed} onChange={() => setBorrowed(!borrowed)} />
          </div>
          {borrowed && <Field name="returnAt" type="date" label={words.returnAt} hint={words.sunday} defaultValue={toDay(state.returnAt)} />}
        </>
      )}
    </>
  )
}

/** What the user entered, or null when the dates cannot be right: then the form says so. */
function typedState(form: HTMLFormElement, old: OfflineState): OfflineState | null {
  const data = new FormData(form)
  const get = (name: string) => String(data.get(name) ?? '')
  // Noon of today may still be to come.
  const past = (name: 'startedAt' | 'finishedAt') => Math.min(fromDay(get(name), old[name]), Date.now())
  const startedAt = past('startedAt')
  const finishedAt = past('finishedAt')
  if (get('finishedAt') && get('finishedAt') < get('startedAt')) {
    const field = form.elements.namedItem('finishedAt') as HTMLInputElement
    field.setCustomValidity(words.order)
    field.reportValidity()
    return null
  }
  return {
    pages: Number(get('pages')), page: get('page') === '' ? null : Number(get('page')),
    startedAt, finishedAt: finishedAt && Math.max(finishedAt, startedAt),
    borrowed: data.has('borrowed'), returnAt: fromDay(get('returnAt'), old.returnAt),
  }
}

export function AddOfflinePage() {
  const { change } = useLibrary()
  const [format, setFormat] = useState<string>('PHYSICAL')
  const [added, setAdded] = useState<Added[]>([])
  useTop(added.length)
  function submit(event: TargetedSubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    const state = typedState(event.currentTarget, nothing)
    if (!state) return
    const details = typedDetails(event.currentTarget)
    const at = Date.now()
    const book = newBook(details, {
      // Two printed copies of a book are two books, so there is nothing to compare.
      format, fileHash: `${format.toLowerCase()}:${crypto.randomUUID()}`, ...offlineFields({ format }, state, at),
    }, at)
    change([book])
    if (book.kind === 'book') setAdded(last => [...last, { id: book.book, title: details.title }])
  }
  return (
    <Page title={words.offlineTitle} class="form">
      <AddedBooks books={added} />
      <p><a href="#/add">{words.filesLink}</a></p>
      <form key={added.length} onSubmit={submit}>
        <Select id="format" label={words.kind} value={format} onChange={setFormat}
          options={OfflineFormats.map((one): [string, string] => [one, text.formats[one]!])} />
        <DetailFields value={field => noDetails[field]} />
        <OfflineFields format={format} state={nothing} />
        <div class="actions"><button type="submit">{words.submit}</button></div>
      </form>
    </Page>
  )
}

export function EditOffline({ book, onDone }: { book: Book; onDone: () => void }) {
  const { change } = useLibrary()
  const { pages, startedAt, finishedAt, borrowed, returnAt } = book
  const [format, setFormat] = useState(book.format)
  const [old] = useState<OfflineState>({ pages, page: pages ? Math.round(book.percent * pages) : null, startedAt, finishedAt, borrowed, returnAt })
  return (
    <form onSubmit={event => {
      event.preventDefault()
      const state = typedState(event.currentTarget, old)
      if (!state) return
      const other = format !== book.format
      if (other || JSON.stringify(state) !== JSON.stringify(old)) {
        change([{ kind: 'offline', at: stampFor(book), book: book.id, state, ...other && { format } }])
      }
      onDone()
    }}>
      <Select id="format" label={words.kind} value={format} onChange={setFormat}
        options={OfflineFormats.map((one): [string, string] => [one, text.formats[one]!])} />
      <OfflineFields format={format} state={old} />
      <div class="actions"><button type="submit">{words.save}</button></div>
    </form>
  )
}
