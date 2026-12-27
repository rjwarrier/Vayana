import type { ComponentChildren } from 'preact'
import { useMemo, useState } from 'preact/hooks'
import { selectNotes, type Note, type NoteSelection, type NoteType } from '../library/books.ts'
import { text } from '../text.ts'
import { useLibrary } from './books.tsx'
import { day, Page, Search, Select } from './parts.tsx'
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

export function Notes({ notes }: { notes: Note[] }) {
  const [shown, setShown] = useState(1)
  return (
    <>
      <ul class="notes">{notes.slice(0, shown * PageSize).map(note => <NoteItem key={note.id} note={note} />)}</ul>
      {notes.length > shown * PageSize && <button type="button" class="quiet" onClick={() => setShown(shown + 1)}>{words.more}</button>}
    </>
  )
}

export function NotebookPage({ state, setState }: { state: NotebookState; setState: (state: NotebookState) => void }) {
  const { view } = useLibrary()
  const { query, type, popular, shown } = state
  const found = useMemo(() => selectNotes(view, state), [view, query, type, popular])
  const total = found.reduce((sum, { notes }) => sum + notes.length, 0)
  const change = (changes: Partial<NoteSelection>) => setState({ ...state, shown: 1, ...changes })
  let left = shown * PageSize
  return (
    <Page title={words.title}>
      <Search label={words.search} value={query} onChange={to => change({ query: to })} />
      <div class="filters">
        <div>
          {!popular && (
            <Select id="kind" label={words.kind} value={type} onChange={to => change({ type: to as NoteType | '' })}
              options={Object.entries(words.kinds)} />
          )}
          <label>
            <input type="checkbox" checked={popular} onChange={() => change({ popular: !popular, type: '' })} /> {words.popular}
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
            <ul class="notes">{now.map(note => <NoteItem key={note.id} note={note} />)}</ul>
          </section>
        )
      })}
      {left < 0 && <button type="button" class="quiet" onClick={() => setState({ ...state, shown: shown + 1 })}>{words.more}</button>}
    </Page>
  )
}
