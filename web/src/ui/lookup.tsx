/** Looking up the selected word: in the dictionaries on this device, or in Wiktionary, which asks first. Until then nothing leaves the browser. */
import type { ComponentChildren } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { sends } from '../flags.ts'
import type { Book } from '../library/books.ts'
import { allowLookup, lookUp, lookUpArticle, lookupAllowed, wordIn, type Article, type Entry, type Sense } from '../library/dictionary.ts'
import { isFor, offerOf } from '../library/dictionaries.ts'
import { countLookup, lookupWord } from '../library/lookups.ts'
import { lookUpOffline, type About, type Explained } from '../library/pack.ts'
import { cardFor, newCard } from '../library/words.ts'
import { text } from '../text.ts'
import { useLibrary } from './books.tsx'
import { OfferedDictionaries, titleOf, useDictionaries } from './dictionary.tsx'
import { NewTabLink } from './parts.tsx'

const words = text.dictionary

interface Selected { word: string; sentence: string; language: string | null; book: Book }

export const Lookup = (selected: Selected) => (
  <>
    <Dictionary {...selected} />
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

/**
 * The dictionaries on this device that can have the word all explain it. Then Wiktionary is only asked when the user presses its button.
 * It is not asked for a phrase.
 */
function Dictionary(selected: Selected) {
  const { word, language } = selected
  const { store } = useLibrary()
  const installed = useDictionaries(store)
  const [allowed, setAllowed] = useState(lookupAllowed)
  const [asked, setAsked] = useState(false)
  const english = (language ?? 'en') === 'en'
  const single = wordIn(word) !== null
  if (installed === undefined) return <p role="status">{words.busy}</p>
  const here = installed.filter(one => isFor(one, language ?? 'en'))
  const online = (
    <Answer key="online" {...selected} find={signal => lookUp(word, language, signal)}>
      <p role="status">{words.none(word)}</p>
    </Answer>
  )
  if (here.length) return (
    <>
      <Offline key={here.map(({ name }) => name).join('\n')} {...selected} dictionaries={here} onAsk={single && !asked ? () => setAsked(true) : null} />
      {asked && <section><h3>{words.wiktionary}</h3>{online}</section>}
    </>
  )
  if (!single) return null
  if (allowed) return online
  return (
    <>
      {english && (
        <section>
          <h3>{words.offline.title}</h3>
          <p class="hint">{words.offline.about}</p>
          <OfferedDictionaries store={store} installed={installed} only="en" />
          <p><a href="#/settings/dictionary">{words.offline.all}</a></p>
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

/** Counts the word as looked up, once it is explained. */
function useCount(word: string): () => void {
  const { session, view, change } = useLibrary()
  return () => { if (sends.has('lookup')) change([countLookup(view.lookups, word, session.connection.deviceName)]) }
}

/** What each dictionary on this device says, in the user's order. [onAsk] is offered while none explains the word in English. */
function Offline({ dictionaries, onAsk, ...selected }: Selected & { dictionaries: readonly About[]; onAsk: (() => void) | null }) {
  const { word } = selected
  const { store } = useLibrary()
  const count = useCount(word)
  const [attempt, setAttempt] = useState(0)
  const [found, setFound] = useState<(Explained | null | 'failed')[] | null>(null)
  useEffect(() => {
    let gone = false
    setFound(null)
    void Promise.all(dictionaries.map(({ name, from }) =>
      lookUpOffline(word, one => store.dictionaryPart(name, one), from === null || from === 'en').catch(() => 'failed' as const))).then(all => {
      if (gone) return
      setFound(all)
      if (all.some(one => one && one !== 'failed')) count()
    })
    return () => { gone = true }
  }, [attempt])
  if (!found) return <p role="status">{words.busy}</p>
  const failed = dictionaries.filter((_, index) => found[index] === 'failed')
  const entries = dictionaries.flatMap((about, index) => {
    const one = found[index]
    return one && one !== 'failed' ? [{ about, one }] : []
  })
  const first = entries[0]
  return (
    <>
      <div role="status">
        {entries.map(({ about, one }) => {
          const offer = offerOf(about.name)
          const inside = (
            <>
              <Meanings word={word} entry={one} language={about.to} />
              <Source site={offer?.site ?? about.site}>{words.offline.from(offer?.credit ?? about.name)}</Source>
            </>
          )
          return dictionaries.length > 1 ? <section key={about.name} class="explained"><h3>{titleOf(about.name)}</h3>{inside}</section> : <div key={about.name}>{inside}</div>
        })}
        {!first && !failed.length && <p>{words.offline.none(word)}</p>}
      </div>
      {first && <Save {...selected} entry={first.one} short={first.about.to === 'en'} />}
      {failed.length > 0 && (
        <div role="alert">
          {failed.map(({ name }) => <p key={name}>{words.offline.broken(titleOf(name))}</p>)}
          <button type="button" class="quiet" onClick={() => setAttempt(attempt + 1)}>{text.tryAgain}</button>
        </div>
      )}
      {onAsk && !entries.some(({ about }) => about.to === 'en') && (
        <>
          <div class="actions"><button type="button" class="quiet" onClick={onAsk}>{words.askOnce}</button></div>
          <p class="hint">{words.askOnceHint(word)}</p>
        </>
      )}
    </>
  )
}

/** What Wiktionary says. The [children] are for when it does not have the word. */
function Answer({ find, children, ...selected }: Selected & { find: (signal: AbortSignal) => Promise<Entry | null>; children: ComponentChildren }) {
  const { word } = selected
  const count = useCount(word)
  const [attempt, setAttempt] = useState(0)
  const [found, setFound] = useState<{ entry: Entry | null } | 'busy' | 'failed'>('busy')
  useEffect(() => {
    const stop = new AbortController()
    setFound('busy')
    find(stop.signal).then(entry => {
      if (stop.signal.aborted) return
      setFound({ entry })
      if (entry) count()
    }, () => { if (!stop.signal.aborted) setFound('failed') })
    return () => stop.abort()
  }, [attempt])

  if (found === 'busy') return <p role="status">{words.busy}</p>
  if (found === 'failed') return (
    <div role="alert">
      <p>{words.failed}</p>
      <button type="button" onClick={() => setAttempt(attempt + 1)}>{text.tryAgain}</button>
    </div>
  )
  const { entry } = found
  if (!entry) return <>{children}</>
  return (
    <div role="status">
      <Meanings word={word} entry={entry} language="en" />
      <Save {...selected} entry={entry} short />
      <Source site={entry.address}>{words.source}</Source>
    </div>
  )
}

const Source = ({ site, children }: { site: string; children: ComponentChildren }) =>
  <p class="hint">{children} {site && <NewTabLink href={site}>{words.open}</NewTabLink>}</p>

/** So many meanings of each part of speech at first. The usual ones come first. */
const FirstMeanings = 3
/** Meanings that are mostly a word or two, as in a dictionary to another language, are easier to read after each other. */
const ShortLetters = 30

/** One line for each meaning, or one for all those of a part of speech when they are [short]. */
function linesOf(senses: readonly Sense[], short: boolean): Sense[] {
  if (!short) return [...senses]
  return [...Map.groupBy(senses, ({ part }) => part)].flatMap(([part, same]) =>
    same.reduce((sum, { definition }) => sum + definition.length, 0) > ShortLetters * same.length ? same
      : [{ part, definition: same.map(({ definition }) => definition).join('; '), examples: [] }])
}

/** [language]: that of the meanings, for the right letters and direction. */
function Meanings({ word, entry, language }: { word: string; entry: Explained; language: string | null }) {
  const [all, setAll] = useState(false)
  const lines = linesOf(entry.senses, language !== 'en')
  const shown = all ? lines : lines.filter(({ part }, index) => lines.slice(0, index).filter(line => line.part === part).length < FirstMeanings)
  return (
    <>
      {entry.word.toLowerCase() !== lookupWord(word).replaceAll('’', "'") && <p><b>{entry.word}</b></p>}
      <ol class="senses">
        {shown.map(({ part, definition, examples }, index) => (
          <li key={index}>
            {part && <span class="hint">{words.parts[part]} </span>}<span lang={language ?? undefined} dir="auto">{definition}</span>
            {examples[0] && <p class="hint">“{examples[0]}”</p>}
          </li>
        ))}
      </ol>
      {shown.length < lines.length && <div class="actions"><button type="button" class="quiet small" onClick={() => setAll(true)}>{words.more(lines.length)}</button></div>}
    </>
  )
}

/** The first meanings that fit on a card for review. */
function shortly(senses: readonly Sense[]): string {
  let definition = senses[0]!.definition
  for (const sense of senses.slice(1, 8)) {
    if (sense.part !== senses[0]!.part || definition.length + sense.definition.length > 120) break
    definition += `; ${sense.definition}`
  }
  return definition
}

/** [short]: its first meaning says enough. Otherwise it is often a single word, and the first few tell more. */
function Save({ entry, sentence, book, short }: Selected & { entry: Explained; short: boolean }) {
  const { view, change } = useLibrary()
  if (!sends.has('word')) return null
  const saved = cardFor(view.cards, entry.word)
  if (saved) return <p>{saved.known ? words.known : words.saved}</p>
  return (
    <div class="actions">
      <button type="button" onClick={() => change([newCard({
        word: entry.word, definition: short ? entry.senses[0]!.definition : shortly(entry.senses), sentence, bookId: book.id, bookTitle: book.title,
      })])}>{words.save}</button>
    </div>
  )
}
