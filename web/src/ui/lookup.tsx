/** Looking up the selected word: on this device, or in Wiktionary, which asks first. Until then nothing leaves the browser. */
import type { ComponentChildren } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { sends } from '../flags.ts'
import type { Book } from '../library/books.ts'
import { allowLookup, lookUp, lookUpArticle, lookupAllowed, wordIn, type Article, type Entry } from '../library/dictionary.ts'
import { countLookup, lookupWord } from '../library/lookups.ts'
import { cardFor, newCard } from '../library/words.ts'
import { lookUpOffline } from '../library/wordnet.ts'
import { text } from '../text.ts'
import { useLibrary } from './books.tsx'
import { GetDictionary, useOfflineDictionary } from './dictionary.tsx'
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

/** English words are explained by the dictionary on this device, if it is here. Then Wiktionary is only asked when the user presses its button. */
function Dictionary(selected: Selected) {
  const { word, language } = selected
  const { store } = useLibrary()
  const installed = useOfflineDictionary(store)
  const [allowed, setAllowed] = useState(lookupAllowed)
  const [asked, setAsked] = useState(false)
  const english = (language ?? 'en') === 'en'
  if (installed === undefined) return <p role="status">{words.busy}</p>
  if (english && installed !== null && !asked) return (
    <Answer key="offline" {...selected} find={() => lookUpOffline(word, one => store.dictionaryPart(one))} source={words.offline.source} failed={words.offline.broken}>
      <p role="status">{words.offline.none(word)}</p>
      <div class="actions"><button type="button" class="quiet" onClick={() => setAsked(true)}>{words.askOnce}</button></div>
      <p class="hint">{words.askOnceHint(word)}</p>
    </Answer>
  )
  if (asked || allowed) return (
    <Answer key="online" {...selected} find={signal => lookUp(word, language, signal)} source={words.source} failed={words.failed}>
      <p role="status">{words.none(word)}</p>
    </Answer>
  )
  return (
    <>
      {english && (
        <section>
          <h3>{words.offline.title}</h3>
          <GetDictionary store={store} />
        </section>
      )}
      <section>
        <h3>{words.wiktionary}</h3>
        <p>{words.ask}</p>
        <div class="actions">
          <button type="button" class={english ? 'quiet' : ''} autofocus={!english} onClick={() => {
            allowLookup(true)
            setAllowed(true)
          }}>{words.allow}</button>
        </div>
      </section>
    </>
  )
}

/** So many meanings of each part of speech at first. The usual ones come first in both dictionaries. */
const FirstMeanings = 3

interface AnswerProps extends Selected {
  find: (signal: AbortSignal) => Promise<Entry | null>; source: string; failed: string; /** When the word is not found. */ children: ComponentChildren
}
function Answer({ word, sentence, book, find, source, failed, children }: AnswerProps) {
  const { session, view, change } = useLibrary()
  const [attempt, setAttempt] = useState(0)
  const [all, setAll] = useState(false)
  const [found, setFound] = useState<{ entry: Entry | null } | 'busy' | 'failed'>('busy')
  useEffect(() => {
    const stop = new AbortController()
    setFound('busy')
    find(stop.signal).then(entry => {
      if (stop.signal.aborted) return
      setFound({ entry })
      if (entry && sends.has('lookup')) change([countLookup(view.lookups, word, session.connection.deviceName)])
    }, () => { if (!stop.signal.aborted) setFound('failed') })
    return () => stop.abort()
  }, [attempt])

  if (found === 'busy') return <p role="status">{words.busy}</p>
  if (found === 'failed') return (
    <div role="alert">
      <p>{failed}</p>
      <button type="button" onClick={() => setAttempt(attempt + 1)}>{text.tryAgain}</button>
    </div>
  )
  const { entry } = found
  if (!entry) return <>{children}</>
  const saved = cardFor(view.cards, entry.word)
  const shown = all ? entry.senses : entry.senses.filter(({ part }, index) => entry.senses.slice(0, index).filter(sense => sense.part === part).length < FirstMeanings)
  return (
    <div role="status">
      {entry.word.toLowerCase() !== lookupWord(word).replaceAll('’', "'") && <p><b>{entry.word}</b></p>}
      <ol class="senses">
        {shown.map(({ part, definition, examples }, index) => (
          <li key={index}>
            {part && <span class="hint">{words.parts[part]} </span>}{definition}
            {examples[0] && <p class="hint">“{examples[0]}”</p>}
          </li>
        ))}
      </ol>
      {shown.length < entry.senses.length && <div class="actions"><button type="button" class="quiet small" onClick={() => setAll(true)}>{words.more(entry.senses.length)}</button></div>}
      {sends.has('word') && (saved ? <p>{saved.known ? words.known : words.saved}</p> : (
        <div class="actions">
          <button type="button" onClick={() => change([newCard({
            word: entry.word, definition: entry.senses[0]!.definition, sentence, bookId: book.id, bookTitle: book.title,
          })])}>{words.save}</button>
        </div>
      ))}
      <p class="hint">{source} <NewTabLink href={entry.address}>{words.open}</NewTabLink></p>
    </div>
  )
}
