/** Looking up the selected word. Asks first: until then nothing leaves the browser. */
import { useEffect, useRef, useState } from 'preact/hooks'
import { sends } from '../flags.ts'
import type { Book } from '../library/books.ts'
import { allowLookup, lookUp, lookUpArticle, lookupAllowed, wordIn, type Article, type Entry } from '../library/dictionary.ts'
import { countLookup } from '../library/lookups.ts'
import { cardFor, newCard } from '../library/words.ts'
import { text } from '../text.ts'
import { useLibrary } from './books.tsx'
import { NewTabLink } from './parts.tsx'

const words = text.dictionary

interface Selected { word: string; sentence: string; language: string | null; book: Book }

/** A phrase is no word for a dictionary, but it can be a name. */
export const Lookup = (selected: Selected) => (
  <>
    {wordIn(selected.word) && <Dictionary {...selected} />}
    <Wikipedia word={selected.word} language={selected.language} />
  </>
)

/** Asked only when the user presses the button. */
function Wikipedia({ word, language }: Pick<Selected, 'word' | 'language'>) {
  const [found, setFound] = useState<{ article: Article | null } | 'idle' | 'busy' | 'failed'>('idle')
  const stop = useRef<AbortController | null>(null)
  useEffect(() => () => stop.current?.abort(), [])
  function ask() {
    const { signal } = stop.current = new AbortController()
    setFound('busy')
    lookUpArticle(word, language, signal).then(article => setFound({ article }), () => { if (!signal.aborted) setFound('failed') })
  }
  return (
    <section class="article">
      {(found === 'idle' || found === 'failed') && (
        <>
          {found === 'failed' && <p role="alert">{words.wikipediaFailed}</p>}
          <div class="actions"><button type="button" class="quiet" onClick={ask}>{words.wikipedia}</button></div>
          <p class="hint">{words.wikipediaHint(word)}</p>
        </>
      )}
      <div role="status">
        {found === 'busy' && <p>{words.busy}</p>}
        {typeof found === 'object' && (found.article ? (
          <>
            <h3>{found.article.title}</h3>
            {found.article.paragraphs.map((paragraph, index) => <p key={index} class="prose">{paragraph}</p>)}
            <p class="hint">{words.wikipediaSource} {found.article.address && <NewTabLink href={found.article.address}>{words.open}</NewTabLink>}</p>
          </>
        ) : <p>{words.noArticle(word)}</p>)}
      </div>
    </section>
  )
}

function Dictionary({ word, sentence, language, book }: Selected) {
  const { session, view, change } = useLibrary()
  const [allowed, setAllowed] = useState(lookupAllowed)
  const [attempt, setAttempt] = useState(0)
  const [found, setFound] = useState<{ entry: Entry | null } | 'busy' | 'failed'>('busy')
  useEffect(() => {
    if (!allowed) return
    const stop = new AbortController()
    setFound('busy')
    lookUp(word, language, stop.signal).then(entry => {
      setFound({ entry })
      if (entry && sends.has('lookup')) change([countLookup(view.lookups, word, session.connection.deviceName)])
    }, () => { if (!stop.signal.aborted) setFound('failed') })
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
