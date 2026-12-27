/** Reading highlights again, as HighlightReviewScreen.kt does it: those that are due, or a few for today. */
import { useLayoutEffect, useRef, useState } from 'preact/hooks'
import type { Note } from '../library/books.ts'
import { dailyHighlights, dueHighlights, reviewable, saveReview, savedReviews } from '../library/highlights.ts'
import type { Grade } from '../library/words.ts'
import { text } from '../text.ts'
import { useLibrary } from './books.tsx'
import { NoteItem } from './notebook.tsx'
import { Page } from './parts.tsx'
import { bookLink } from './router.ts'

const words = text.highlights

export function HighlightsPage() {
  const { view } = useLibrary()
  const due = () => dueHighlights(view.notes, savedReviews(), Date.now())
  // Kept as it was at the start: an answer moves a highlight to another day.
  const [round, setRound] = useState(() => ({ notes: due(), practice: false }))
  const [at, setAt] = useState(0)
  const start = (notes: Note[], practice: boolean) => {
    setRound({ notes, practice })
    setAt(0)
  }
  const { notes, practice } = round
  const note = notes[at]
  if (note) return (
    <Page title={words.title}>
      <p class="hint">{text.words.progress(at + 1, notes.length)}</p>
      <Highlight key={note.id} note={note} focus={at > 0} practice={practice} onNext={grade => {
        if (grade) saveReview(note, grade, view.notes)
        setAt(at + 1)
      }} />
      <p class="hint">{words.hint}</p>
    </Page>
  )
  const more = due()
  const none = reviewable(view.notes).length === 0
  const [title, body] = notes.length ? [words.doneTitle, practice ? words.practiceDone : words.doneBody]
    : none ? [words.emptyTitle, words.emptyBody] : [words.caughtUpTitle, words.caughtUpBody]
  return (
    <Page title={words.title}>
      <div role="status"><h2>{title}</h2><p>{body}</p></div>
      {!none && !practice && (
        <div class="actions">
          {more.length > 0 ? <button type="button" onClick={() => start(more, false)}>{words.more}</button>
            : <button type="button" class="quiet" onClick={() => start(dailyHighlights(view.notes, new Date()), true)}>{words.practice}</button>}
        </div>
      )}
    </Page>
  )
}

/** [focus]: the button that was pressed is gone, so the focus goes on to the new highlight. */
function Highlight({ note, focus, practice, onNext }: { note: Note; focus: boolean; practice: boolean; onNext: (grade?: Grade) => void }) {
  const { view } = useLibrary()
  const book = view.byId.get(note.bookId)!
  const heading = useRef<HTMLHeadingElement>(null)
  useLayoutEffect(() => { if (focus) heading.current!.focus() }, [])
  return (
    <section class="panel word">
      <h2 ref={heading} tabIndex={-1} class="from">{book.title || text.book.untitled}</h2>
      {note.question && <p class="prose">{note.question}</p>}
      <ul class="notes"><NoteItem note={note} /></ul>
      <div class="actions">
        {practice ? <button type="button" onClick={() => onNext()}>{words.next}</button> : (['again', 'good', 'easy'] as const).map(grade => (
          <button key={grade} type="button" class={grade === 'good' ? undefined : 'quiet'} onClick={() => onNext(grade)}>{words.grades[grade]}</button>
        ))}
      </div>
      <p><a href={bookLink(book.id)}>{words.open}</a></p>
    </section>
  )
}
