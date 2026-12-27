/** Looking up the selected word. Asks first: until then nothing leaves the browser. */
import { useEffect, useState } from 'preact/hooks'
import { sends } from '../flags.ts'
import type { Book } from '../library/books.ts'
import { allowLookup, lookUp, lookupAllowed, type Entry } from '../library/dictionary.ts'
import { cardFor, newCard } from '../library/words.ts'
import { text } from '../text.ts'
import { useLibrary } from './books.tsx'
import { NewTabLink } from './parts.tsx'

const words = text.dictionary

export function Lookup({ word, sentence, language, book }: { word: string; sentence: string; language: string | null; book: Book }) {
  const { view, change } = useLibrary()
  const [allowed, setAllowed] = useState(lookupAllowed)
  const [attempt, setAttempt] = useState(0)
  const [found, setFound] = useState<{ entry: Entry | null } | 'busy' | 'failed'>('busy')
  useEffect(() => {
    if (!allowed) return
    const stop = new AbortController()
    setFound('busy')
    lookUp(word, language, stop.signal).then(entry => setFound({ entry }), () => { if (!stop.signal.aborted) setFound('failed') })
    return () => stop.abort()
  }, [allowed, attempt])

  if (!allowed) return (
    <>
      <p>{words.ask}</p>
      <div class="actions">
        <button type="button" autofocus onClick={() => {
          allowLookup(true)
          setAllowed(true)
        }}>{words.allow}</button>
      </div>
    </>
  )
  if (found === 'busy') return <p role="status">{words.busy}</p>
  if (found === 'failed') return (
    <div role="alert">
      <p>{words.failed}</p>
      <button type="button" onClick={() => setAttempt(attempt + 1)}>{text.tryAgain}</button>
    </div>
  )
  const { entry } = found
  if (!entry) return <p role="status">{words.none(word)}</p>
  const saved = cardFor(view.cards, entry.word)
  return (
    <div role="status">
      <ol class="senses">
        {entry.senses.map(({ part, definition, examples }, index) => (
          <li key={index}>
            {part && <span class="hint">{words.parts[part]} </span>}{definition}
            {examples[0] && <p class="hint">“{examples[0]}”</p>}
          </li>
        ))}
      </ol>
      {sends.has('word') && (saved ? <p>{saved.known ? words.known : words.saved}</p> : (
        <div class="actions">
          <button type="button" onClick={() => change([newCard({
            word: entry.word, definition: entry.senses[0]!.definition, sentence, bookId: book.id, bookTitle: book.title,
          })])}>{words.save}</button>
        </div>
      ))}
      <p class="hint">{words.source} <NewTabLink href={entry.address}>{words.open}</NewTabLink></p>
    </div>
  )
}
