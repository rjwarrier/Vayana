/** Reviewing saved words, as VocabularyReviewScreen.kt does it: a few at a time, then more if the user wants. */
import { useLayoutEffect, useRef, useState } from 'preact/hooks'
import { sends } from '../flags.ts'
import { removeLookup } from '../library/lookups.ts'
import { Batch, deleteCard, dueCards, markKnown, review, toCsv, wordsMarkdown, type Card } from '../library/words.ts'
import type { Change } from '../sync/draft.ts'
import { text } from '../text.ts'
import { useLibrary } from './books.tsx'
import { day, Opener, Page, saveFile } from './parts.tsx'

const words = text.words
const Grades = ['again', 'good', 'easy'] as const
/** Android lists as many looked-up words at most. */
const MostLookups = 500
const LookupsShown = 100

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
          <WordCard key={card.id} card={card} focus={at > 0} onAnswer={answer => {
            change([answer])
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
      {!card && view.cards.length > 0 && (
        <section>
          <h2>{words.export}</h2>
          <div class="actions">
            <button type="button" class="quiet" onClick={() => saveFile('vayana-vocabulary.csv', 'text/csv', toCsv(view.cards))}>{words.csv}</button>
            <button type="button" class="quiet" onClick={() => saveFile('vayana-vocabulary.md', 'text/markdown', wordsMarkdown(view.cards, words.file, words.others))}>{words.markdown}</button>
          </div>
        </section>
      )}
      {!card && view.lookups.length > 0 && <p><a href="#/lookups">{text.lookups.title}</a></p>}
    </Page>
  )
}

/** [focus]: the button that was pressed is gone, so the focus goes on to the new word. */
function WordCard({ card, focus, onAnswer }: { card: Card; focus: boolean; onAnswer: (answer: Change) => void }) {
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
              <button key={grade} type="button" class={grade === 'good' ? undefined : 'quiet'} onClick={() => onAnswer(review(card, grade))}>{words.grades[grade]}</button>
            ))}
          </div>
          <div class="actions">
            <button type="button" class="quiet" onClick={() => onAnswer(markKnown(card))}>{words.know}</button>
            <Opener label={words.remove} title={words.confirm(card.word)}>
              {close => (
                <>
                  <p>{words.confirmBody}</p>
                  <div class="actions">
                    <button type="button" class="quiet" autofocus onClick={close}>{text.disconnect.cancel}</button>
                    <button type="button" class="danger" onClick={() => {
                      close()
                      onAnswer(deleteCard(card))
                    }}>{words.remove}</button>
                  </div>
                </>
              )}
            </Opener>
          </div>
        </>
      ) : <div class="actions"><button type="button" onClick={() => setOpen(true)}>{words.show}</button></div>}
    </section>
  )
}

/** Every word that was looked up, on any device (LearnWordsScreen.kt). */
export function LookupsPage() {
  const { view, change } = useLibrary()
  const list = text.lookups
  const [hideKnown, setHideKnown] = useState(true)
  const [shown, setShown] = useState(LookupsShown)
  const known = new Set(view.cards.filter(card => card.known).map(({ word }) => word.toLowerCase()))
  const all = view.lookups.slice(0, MostLookups)
  const found = hideKnown ? all.filter(({ word }) => !known.has(word)) : all
  const hidden = all.filter(({ word }) => known.has(word)).length
  const heading = useRef<HTMLParagraphElement>(null)
  if (!all.length) return <Page title={list.title}><h2>{list.emptyTitle}</h2><p>{list.emptyBody}</p></Page>
  return (
    <Page title={list.title}>
      <p ref={heading} tabIndex={-1}>{list.counts(all.length, all.reduce((sum, { count }) => sum + count, 0))}</p>
      {hidden > 0 && (
        <p><label class="tick"><input type="checkbox" role="switch" checked={hideKnown} onChange={() => setHideKnown(!hideKnown)} /> {list.hideKnown(hidden)}</label></p>
      )}
      <ul class="looked-up">
        {found.slice(0, shown).map(({ word, count, at }) => (
          <li key={word}>
            <span><strong>{word}</strong><span class="hint">{list.times(count)} · {day(at)}</span></span>
            {sends.has('lookup') && (
              <button type="button" class="quiet" aria-label={list.removeNamed(word)} onClick={() => {
                change([removeLookup(view.lookups, word)])
                // The button goes with its row.
                heading.current?.focus()
              }}>{list.remove}</button>
            )}
          </li>
        ))}
      </ul>
      {found.length > shown && <div class="actions"><button type="button" class="quiet" onClick={() => setShown(shown + LookupsShown)}>{list.more}</button></div>}
    </Page>
  )
}
