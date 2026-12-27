import type { ComponentChildren, TargetedSubmitEvent, TextareaHTMLAttributes } from 'preact'
import { useMemo, useState } from 'preact/hooks'
import { sends } from '../flags.ts'
import { canOpen, Colors, selectNotes, type Note, type NoteSelection, type NoteType } from '../library/books.ts'
import { editNote, MaxNote, MaxQuestion, toMarkdown } from '../library/notes.ts'
import { text } from '../text.ts'
import { Cover, useLibrary } from './books.tsx'
import { Chips, day, Opener, Page, Problem, saveFile, Search, Select, Sheet, Status, useWork } from './parts.tsx'
import { bookLink, notesLink, passageLink } from './router.ts'
import { quoteCard, ShareCard } from './share.tsx'
import { importClippings, parseClippings } from '../library/clippings.ts'
import { fill } from './reader-tools.tsx'

const words = text.notebook
/** A notebook can hold 100,000 notes, far more than anyone scrolls through. */
const PageSize = 100

export const NoteItem = ({ note, children }: { note: Note; children?: ComponentChildren }) => (
  <li class={`mark-${note.color in words.colors ? note.color : 'plain'}`}>
    {note.text ? <blockquote>{note.text}</blockquote> : <p class="hint">{note.type === 'BOOKMARK' && words.bookmark}</p>}
    {note.note && <p class="prose">{note.note}</p>}
    <p class="hint">
      {[
        // The colour is named as well, for those who cannot tell them apart.
        !note.popular && [text.notebook.types[note.type] ?? '', note.type !== 'BOOKMARK' && words.colors[note.color]].filter(Boolean).join(', '),
        note.chapter, !note.popular && note.createdAt > 0 && day(note.createdAt),
      ].filter(Boolean).join(' · ')}
    </p>
    {children}
  </li>
)

export const NoteText = (props: Pick<TextareaHTMLAttributes, 'required' | 'defaultValue'>) => (
  <div class="field">
    <label for="note-text">{words.noteLabel}</label>
    <textarea id="note-text" name="note" rows={4} maxLength={MaxNote} {...props} />
  </div>
)

/** Changes a colour at once, and what was written when it is saved. */
export function NoteEditor({ note, onDone }: { note: Note; onDone: () => void }) {
  const { change, remove } = useLibrary()
  function submit(event: TargetedSubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    change([editNote(note, { note: String(form.get('note')), question: String(form.get('question') ?? note.question) })])
    onDone()
  }
  return (
    <form onSubmit={submit}>
      {note.text && <blockquote class="passage">{note.text}</blockquote>}
      {note.type !== 'BOOKMARK' && (
        <fieldset class="colors">
          <legend>{words.color}</legend>
          {Colors.map(color => (
            <label key={color}>
              <input type="radio" name="color" checked={note.color === color} onChange={() => change([editNote(note, { color })])} />
              <span class={`paint-${color}`} />{words.colors[color]}
            </label>
          ))}
        </fieldset>
      )}
      <NoteText defaultValue={note.note} />
      {note.text && (
        <div class="field">
          <label for="note-question">{words.question}</label>
          <input id="note-question" name="question" maxLength={MaxQuestion} defaultValue={note.question} />
        </div>
      )}
      <div class="actions">
        <button type="submit">{words.save}</button>
        <button type="button" class="quiet" onClick={() => {
          remove(note)
          onDone()
        }}>{words.remove}</button>
      </div>
    </form>
  )
}

/** One of the user's own notes, with a way to change it. */
function EditableNote({ note }: { note: Note }) {
  const [open, setOpen] = useState(false)
  const book = useLibrary().view.byId.get(note.bookId)!
  return (
    <NoteItem note={note}>
      <p class="actions">
        {canOpen(book) && note.locator && <a class="button quiet small" href={passageLink(book.id, note.locator)}>{text.highlights.open}</a>}
        {note.text && <Opener label={text.reader.share} title={text.share.title}>{() => <ShareCard {...quoteCard(book, note.text)} />}</Opener>}
        {sends.has('annotation') && !note.popular && <button type="button" class="quiet" onClick={() => setOpen(true)}>{words.edit}</button>}
      </p>
      {sends.has('annotation') && !note.popular && (
        <>
          {open && <Sheet title={text.reader.note} onClose={() => setOpen(false)}><NoteEditor note={note} onDone={() => setOpen(false)} /></Sheet>}
        </>
      )}
    </NoteItem>
  )
}

export function Notes({ notes }: { notes: Note[] }) {
  const [shown, setShown] = useState(1)
  return (
    <>
      <ul class="notes">{notes.slice(0, shown * PageSize).map(note => <EditableNote key={note.id} note={note} />)}</ul>
      {notes.length > shown * PageSize && <button type="button" class="quiet" onClick={() => setShown(shown + 1)}>{words.more}</button>}
    </>
  )
}

/** Takes the notes that are shown out of the app, as Markdown. */
function Export({ found }: { found: ReturnType<typeof selectNotes> }) {
  const [copied, setCopied] = useState<unknown>(null)
  const { problem, run } = useWork()
  const markdown = () => found.map(({ book, notes }) => toMarkdown(book, notes)).join('\n\n')
  function save() {
    const title = found.length === 1 ? found[0]!.book.title.replace(/[^\p{L}\p{M}\p{N} _-]/gu, '').trim().slice(0, 100) : ''
    saveFile(`${title || words.file}.md`, 'text/markdown', markdown())
  }
  return (
    <>
      <div class="actions">
        <button type="button" class="quiet" onClick={() => void run(async () => {
          await navigator.clipboard.writeText(markdown())
          setCopied(found)
        })}>{words.copy}</button>
        <button type="button" class="quiet" onClick={save}>{words.saveFile}</button>
      </div>
      <Status>{copied === found && words.copied}</Status>
      <Problem error={problem} />
    </>
  )
}

/** The file a Kindle keeps its highlights in. It is read here, and only what is new goes to the library. */
function ImportClippings() {
  const { view, change } = useLibrary()
  const [done, setDone] = useState('')
  const { busy, problem, run } = useWork()
  return (
    <section>
      <div class="field">
        <label for="clippings">{words.kindle}</label>
        <input id="clippings" type="file" accept=".txt,text/plain" disabled={busy} aria-describedby="clippings-hint" onChange={event => {
          const field = event.currentTarget
          const file = field.files?.[0]
          if (!file) return
          void run(async () => {
            const clippings = parseClippings(await file.text())
            const found = importClippings(clippings, view.books, view.notes)
            if (found.changes.length) change(found.changes)
            setDone(clippings.length ? fill(words.kindleDone, found.changes.length, found.duplicates, found.unmatched) : words.kindleNone)
            field.value = ''
          })
        }} />
        <p class="hint" id="clippings-hint">{words.kindleHint}</p>
      </div>
      <Status>{done}</Status>
      <Problem error={problem} />
    </section>
  )
}

function NoteFilters({ state, setState }: NotebookProps) {
  const { query, type, color, popular } = state
  const change = (changes: Partial<NoteSelection>) => setState({ ...state, ...changes })
  return (
    <>
      <Search label={words.search} value={query} onChange={to => change({ query: to })} />
      {!popular && <Chips label={words.kind} value={type} options={Object.entries(words.kinds)} onChange={to => change({ type: to as NoteType | '' })} />}
      <div class="filters">
        <div>
          {!popular && (
            <Select id="color" label={words.color} value={color} onChange={to => change({ color: to })}
              options={[['', words.any], ...Object.entries(words.colors)]} />
          )}
          <label>
            <input type="checkbox" role="switch" checked={popular} onChange={() => change({ popular: !popular, type: '', color: '' })} /> {words.popular}
          </label>
        </div>
      </div>
    </>
  )
}

export interface NotebookProps { state: NoteSelection; setState: (state: NoteSelection) => void }

/** The books with notes, the one with the newest first. [open]: the one whose notes stand beside it. */
export function NotebookPage({ state, setState, open }: NotebookProps & { open?: string }) {
  const { view } = useLibrary()
  const found = useMemo(() => selectNotes(view, state), [view, state])
  const total = found.reduce((sum, { notes }) => sum + notes.length, 0)
  const [shown, setShown] = useState(1)
  return (
    <Page title={words.title}>
      <NoteFilters state={state} setState={setState} />
      <p class="hint" role="status">{total ? words.notes(total) : words.none}</p>
      <ul class="rows note-books">
        {found.slice(0, shown * PageSize).map(({ book, notes, newest }) => {
          const chapters = new Set(notes.map(({ chapter }) => chapter).filter(Boolean)).size
          return (
            <li key={book.id}>
              <a class="panel" href={notesLink(book.id)} aria-current={book.id === open ? 'true' : undefined}>
                <Cover book={book} />
                <span class="words">
                  <b>{book.title || text.book.untitled}</b>
                  <span>{book.author}</span>
                  <span class="state"><span class="badge">{words.notes(notes.length)}</span></span>
                  <span class="state">{[
                    chapters === 1 ? words.oneChapter : chapters > 1 && words.chapters.replace('%1$d', String(chapters)),
                    newest > 0 && words.updated.replace('%1$s', day(newest)),
                  ].filter(Boolean).join(' · ')}</span>
                </span>
              </a>
            </li>
          )
        })}
      </ul>
      {found.length > shown * PageSize && <button type="button" class="quiet" onClick={() => setShown(shown + 1)}>{words.more}</button>}
      {total > 0 && !state.popular && <Export found={found} />}
      {sends.has('annotation') && <ImportClippings />}
    </Page>
  )
}

/** The notes of one book. [filters]: where the list of books with its filters is not beside it. */
export function BookNotesPage({ id, state, setState, filters }: NotebookProps & { id: string; filters: boolean }) {
  const { view } = useLibrary()
  const book = view.byId.get(id)
  const found = useMemo(() => selectNotes(view, { ...state, book: id }), [view, state, id])
  if (!book) return <Page title={words.title}><p>{text.book.missing}</p></Page>
  const notes = found[0]?.notes ?? []
  return (
    <Page title={book.title || text.book.untitled} apart>
      <p><a href={bookLink(book.id)}>{words.toBook}</a></p>
      {filters && <NoteFilters state={state} setState={setState} />}
      <p class="hint" role="status">{notes.length ? words.notes(notes.length) : words.none}</p>
      <Notes notes={notes} />
      {notes.length > 0 && !state.popular && <Export found={found} />}
    </Page>
  )
}
