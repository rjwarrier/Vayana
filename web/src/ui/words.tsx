/** Reviewing saved words, as VocabularyReviewScreen.kt does it: a few at a time, then more if the user wants. */
import { useLayoutEffect, useRef, useState } from 'preact/hooks'
import { Batch, dueCards, review, type Card, type Grade } from '../library/words.ts'
import { text } from '../text.ts'
import { useLibrary } from './books.tsx'
import { Page } from './parts.tsx'

const words = text.words
const Grades: Grade[] = ['again', 'good', 'easy']

export function WordsPage() {
  const { view, change } = useLibrary()
  const next = () => dueCards(view.cards, Date.now()).slice(0, Batch)
  // Kept as they were at the start: an answer moves a card to another day.
  const [batch, setBatch] = useState(next)
  const [at, setAt] = useState(0)
  const card = batch[at]
  const more = card ? [] : next()
  return (
    <Page title={words.title}>
      {card ? (
        <>
          <p class="hint">{words.progress(at + 1, batch.length)}</p>
          <WordCard key={card.id} card={card} focus={at > 0} onGrade={grade => {
            change([review(card, grade)])
            setAt(at + 1)
          }} />
        </>
      ) : (
        <div role="status">
          <h2>{batch.length ? words.doneTitle : words.emptyTitle}</h2>
          <p>{batch.length ? words.doneBody : words.emptyBody}</p>
        </div>
      )}
      {more.length > 0 && (
        <div class="actions">
          <button type="button" onClick={() => {
            setBatch(more)
            setAt(0)
          }}>{words.more}</button>
        </div>
      )}
    </Page>
  )
}

/** [focus]: the button that was pressed is gone, so the focus goes on to the new word. */
function WordCard({ card, focus, onGrade }: { card: Card; focus: boolean; onGrade: (grade: Grade) => void }) {
  const [open, setOpen] = useState(false)
  const word = useRef<HTMLHeadingElement>(null)
  const meaning = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => { if (focus) word.current!.focus() }, [])
  useLayoutEffect(() => { if (open) meaning.current!.focus() }, [open])
  return (
    <section class="panel word">
      <h2 ref={word} tabIndex={-1}>{card.word}</h2>
      {card.sentence && <p class="prose">“{card.sentence}”</p>}
      {open ? (
        <>
          <div ref={meaning} tabIndex={-1}>
            <p class="prose">{card.definition}</p>
            {card.bookTitle && <p class="hint">{card.bookTitle}</p>}
          </div>
          <div class="actions">
            {Grades.map(grade => (
              <button key={grade} type="button" class={grade === 'good' ? undefined : 'quiet'} onClick={() => onGrade(grade)}>{words.grades[grade]}</button>
            ))}
          </div>
        </>
      ) : <div class="actions"><button type="button" onClick={() => setOpen(true)}>{words.show}</button></div>}
    </section>
  )
}
