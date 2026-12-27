import type { ComponentChildren, TargetedSubmitEvent, TextareaHTMLAttributes } from 'preact'
import { useMemo, useState } from 'preact/hooks'
import { sends } from '../flags.ts'
import { Colors, selectNotes, type Note, type NoteSelection, type NoteType } from '../library/books.ts'
import { editNote, MaxNote, MaxQuestion, toMarkdown } from '../library/notes.ts'
import { text } from '../text.ts'
import { useLibrary } from './books.tsx'
import { day, Page, Problem, Search, Select, Sheet, Status, useWork } from './parts.tsx'
import { bookLink } from './router.ts'

const words = text.notebook
/** A notebook can hold 100,000 notes, far more than anyone scrolls through. */
const PageSize = 100

/** [shown] counts pages of notes. */
export interface NotebookState extends NoteSelection { shown: number }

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
  return (
    <NoteItem note={note}>
      {sends.has('annotation') && !note.popular && (
        <>
          <p class="actions"><button type="button" class="quiet" onClick={() => setOpen(true)}>{words.edit}</button></p>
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
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([markdown()], { type: 'text/markdown' }))
    const title = found.length === 1 ? found[0]!.book.title.replace(/[^\p{L}\p{M}\p{N} _-]/gu, '').trim().slice(0, 100) : ''
    link.download = `${title || words.file}.md`
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000)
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

export function NotebookPage({ state, setState }: { state: NotebookState; setState: (state: NotebookState) => void }) {
  const { view } = useLibrary()
  const { query, type, color, book: only, popular, shown } = state
  const found = useMemo(() => selectNotes(view, state), [view, query, type, color, only, popular])
  const books = useMemo(() => [...new Set(view.notes.filter(note => note.popular === popular).map(({ bookId }) => bookId))]
    .map((id): [string, string] => [id, view.byId.get(id)!.title || text.book.untitled]).sort(([, a], [, b]) => a.localeCompare(b)), [view, popular])
  const total = found.reduce((sum, { notes }) => sum + notes.length, 0)
  const change = (changes: Partial<NoteSelection>) => setState({ ...state, shown: 1, ...changes })
  let left = shown * PageSize
  return (
    <Page title={words.title}>
      <Search label={words.search} value={query} onChange={to => change({ query: to })} />
      <div class="filters">
        <div>
          {!popular && (
            <>
              <Select id="kind" label={words.kind} value={type} onChange={to => change({ type: to as NoteType | '' })}
                options={Object.entries(words.kinds)} />
              <Select id="color" label={words.color} value={color} onChange={to => change({ color: to })}
                options={[['', words.any], ...Object.entries(words.colors)]} />
            </>
          )}
          <Select id="in-book" label={words.book} value={only} onChange={to => change({ book: to })} options={[['', words.any], ...books]} />
          <label>
            <input type="checkbox" checked={popular} onChange={() => change({ popular: !popular, type: '', color: '', book: '' })} /> {words.popular}
          </label>
        </div>
      </div>
      <p class="hint" role="status">{total ? words.notes(total) : words.none}</p>
      {found.map(({ book, notes }) => {
        const now = notes.slice(0, Math.max(left, 0))
        left -= notes.length
        return now.length > 0 && (
          <section key={book.id}>
            <h2><a href={bookLink(book.id)}>{book.title || text.book.untitled}</a></h2>
            <ul class="notes">{now.map(note => <EditableNote key={note.id} note={note} />)}</ul>
          </section>
        )
      })}
      {left < 0 && <button type="button" class="quiet" onClick={() => setState({ ...state, shown: shown + 1 })}>{words.more}</button>}
      {total > 0 && !popular && <Export found={found} />}
    </Page>
  )
}
