/** The rarer tools of the reader: words of the chapter, the journal, the end of a book, pronunciations, and reading aloud. */
import type { TargetedSubmitEvent } from 'preact'
import { useEffect, useState } from 'preact/hooks'
import { sends } from '../flags.ts'
import { stampFor, type Book } from '../library/books.ts'
import { MinLetters, unusualWords } from '../library/chapter.ts'
import { makeNote } from '../library/notes.ts'
import { Pitches, Rates, SleepSteps, type AloudProblem, type AloudState } from '../reader/aloud.ts'
import type { ReaderHost } from '../reader/host.ts'
import { MostLetters, saveCorrections, type Correction } from '../reader/pronounce.ts'
import type { Change } from '../sync/draft.ts'
import { language } from '../language.ts'
import { text } from '../text.ts'
import { useLibrary } from './books.tsx'
import { NewTabLink, Select } from './parts.tsx'
import type { Place } from './reader-tools.tsx'

const words = text.reader

export function ChapterWords({ host, onWord }: { host: ReaderHost; onWord: (word: string) => void }) {
  const { view } = useLibrary()
  const [counts, setCounts] = useState<Record<string, number> | null>(null)
  useEffect(() => {
    let gone = false
    void host.wordCounts(MinLetters).then(found => { if (!gone) setCounts(found) })
    return () => { gone = true }
  }, [])
  if (!counts) return <p role="status">{text.dictionary.busy}</p>
  const found = unusualWords(counts, new Set(view.cards.filter(({ known }) => known).map(({ word }) => word.toLowerCase())))
  if (!found.length) return <p>{words.chapterWords.none}</p>
  return (
    <>
      <p class="hint">{words.chapterWords.hint}</p>
      <div class="chapter-words">{found.map(word => <button key={word} type="button" class="quiet small" onClick={() => onWord(word)}>{word}</button>)}</div>
    </>
  )
}

const MaxEntry = 4_000
const journalEntry = (book: Book, place: Place, entry: string): Change => makeNote({
  bookId: book.id, type: 'NOTE', color: 'journal', locator: place.cfi!, text: '', chapter: place.tocLabel ?? '', chapterHref: place.tocHref ?? '',
  note: entry.trim(), question: '',
})

export function Journal({ book, place, onDone }: { book: Book; place: Place; onDone: () => void }) {
  const { change } = useLibrary()
  return (
    <form onSubmit={event => {
      event.preventDefault()
      const entry = String(new FormData(event.currentTarget).get('entry'))
      if (entry.trim()) change([journalEntry(book, place, entry)])
      onDone()
    }}>
      <div class="field">
        <label for="journal-entry">{words.recap.journal}</label>
        <textarea id="journal-entry" name="entry" rows={5} maxLength={MaxEntry} required autofocus placeholder={words.journalHint} />
      </div>
      <div class="actions"><button type="submit">{text.notebook.save}</button></div>
    </form>
  )
}

/** Asked once, on the last page of the story, for a book that was not finished before. */
export function Finished({ book, place, onDone }: { book: Book; place: Place | null; onDone: () => void }) {
  const { change } = useLibrary()
  const names = words.finished
  function submit(event: TargetedSubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const rating = Number(form.get('rating') ?? 0)
    const entry = String(form.get('entry') ?? '')
    const at = stampFor(book)
    change([
      { kind: 'status', at, book: book.id, hash: book.fileHash, status: 'FINISHED' },
      ...rating > 0 && rating !== book.rating ? [{ kind: 'rating', at, book: book.id, rating } as Change] : [],
      ...entry.trim() && place?.cfi ? [journalEntry(book, place, entry)] : [],
    ])
    onDone()
  }
  return (
    <form onSubmit={submit}>
      <p>{names.body}</p>
      {sends.has('rating') && (
        <fieldset class="stars">
          <legend>{names.rating}</legend>
          {[1, 2, 3, 4, 5].map(star => (
            <label key={star}><input type="radio" name="rating" value={star} defaultChecked={Math.round(book.rating) === star} /> {star} ★</label>
          ))}
        </fieldset>
      )}
      {sends.has('annotation') && place?.cfi && (
        <div class="field">
          <label for="reflection">{names.reflection}</label>
          <textarea id="reflection" name="entry" rows={4} maxLength={MaxEntry} placeholder={names.reflectionHint} aria-describedby="reflection-hint" />
          <p class="hint" id="reflection-hint">{names.saved}</p>
        </div>
      )}
      <div class="actions">
        <button type="submit">{names.confirm}</button>
        <button type="button" class="quiet" onClick={onDone}>{names.dismiss}</button>
      </div>
    </form>
  )
}

export function Pronunciations({ book, rules, onChange }: { book: Book; rules: Correction[]; onChange: (rules: Correction[]) => void }) {
  const names = text.aloud.pronounce
  const [chosen, setChosen] = useState<Correction>({ original: '', spoken: '' })
  const others = rules.filter(({ original }) => original.toLowerCase() !== chosen.original.trim().toLowerCase())
  function keep(next: Correction[]) {
    saveCorrections(book.id, next)
    onChange(next)
    setChosen({ original: '', spoken: '' })
  }
  const field = (name: keyof Correction, label: string) => (
    <div class="field">
      <label for={`say-${name}`}>{label}</label>
      <input id={`say-${name}`} required maxLength={MostLetters[name]} value={chosen[name]} onInput={event => setChosen({ ...chosen, [name]: event.currentTarget.value })} />
    </div>
  )
  return (
    <form onSubmit={event => {
      event.preventDefault()
      const rule = { original: chosen.original.trim(), spoken: chosen.spoken.trim() }
      if (rule.original && rule.spoken) keep([rule, ...others])
    }}>
      <p class="hint">{names.hint}</p>
      <ul class="corrections">
        {rules.map(rule => (
          <li key={rule.original}>
            <button type="button" class="quiet" onClick={() => setChosen(rule)}>{rule.original} → {rule.spoken}</button>
            <button type="button" class="quiet small" aria-label={`${names.remove}: ${rule.original}`} onClick={() => keep(rules.filter(one => one !== rule))}>{names.remove}</button>
          </li>
        ))}
      </ul>
      {field('original', names.original)}
      {field('spoken', names.spoken)}
      <div class="actions"><button type="submit">{names.save}</button></div>
    </form>
  )
}

const MostTranslated = 5_000

/** Android hands the passage to another app. Here that is a page, which is only opened by the user. */
export function Translate({ passage }: { passage: string }) {
  const address = `https://translate.google.com/?sl=auto&tl=${language()}&op=translate&text=${encodeURIComponent(passage.slice(0, MostTranslated))}`
  return (
    <>
      <blockquote class="passage">{passage}</blockquote>
      <p>{words.translate.hint}</p>
      <NewTabLink href={address}>{words.translate.open}</NewTabLink>
    </>
  )
}

export function AloudBar({ speech, voices, voice, rate, pitch, sleep, onPlay, onPause, onStop, onVoice, onRate, onPitch, onSleep, onPronounce }: {
  speech: { state: AloudState; problem: AloudProblem | null }; voices: SpeechSynthesisVoice[]; voice: SpeechSynthesisVoice | null
  rate: number; pitch: number; sleep: number
  onPlay: () => void; onPause: () => void; onStop: () => void; onVoice: (voiceURI: string) => void
  onRate: (rate: number) => void; onPitch: (pitch: number) => void; onSleep: (minutes: number) => void; onPronounce: () => void
}) {
  const names = text.aloud
  const playing = speech.state === 'playing'
  const options = voices.map(({ voiceURI, name, localService }): [string, string] => [voiceURI, localService ? name : names.online(name)])
  const times = (all: readonly number[]) => all.map((one): [string, string] => [String(one), `${one}×`])
  return (
    <div class="offer aloud" role="group" aria-label={names.title}>
      <div role="status">
        {speech.problem ? <p>{names.problems[speech.problem]}</p>
          : voices.length === 0 ? <p><b>{names.noVoice}.</b> {names.noVoiceBody}</p> : !voice && <p>{names.onlyOnline}</p>}
      </div>
      <button type="button" disabled={!voice} onClick={playing ? onPause : onPlay}>{playing ? names.pause : names.play}</button>
      <button type="button" class="quiet" onClick={onStop}>{speech.state === 'off' ? words.close : names.stop}</button>
      {voices.length > 0 && <Select id="voice" label={names.voice} value={voice?.voiceURI ?? ''}
        options={voice ? options : [['', names.choose], ...options]} onChange={onVoice} />}
      <Select id="speed" label={names.speed} value={String(rate)} options={times(Rates)} onChange={value => onRate(Number(value))} />
      <details>
        <summary>{names.more}</summary>
        <div>
          <Select id="pitch" label={names.pitch} value={String(pitch)} options={times(Pitches)} onChange={value => onPitch(Number(value))} />
          <Select id="sleep" label={names.sleep} value={String(sleep)} onChange={value => onSleep(Number(value))}
            options={SleepSteps.map((one): [string, string] => [String(one), one ? names.sleepMinutes.replace('%1$d', String(one)) : text.appearance.hyphenation.OFF])} />
          <button type="button" class="quiet" onClick={onPronounce}>{names.pronounce.title}</button>
        </div>
      </details>
    </div>
  )
}
