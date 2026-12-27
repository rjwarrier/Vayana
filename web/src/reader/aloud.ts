/**
 * Reading aloud with the voices of the browser. The engine cuts the book into sentences, marks what is being said and
 * turns the pages (startSpeech and the functions after it in bridge.js).
 */
import type { Spoken } from './pronounce.ts'

export interface Sentence { id: string; text: string; pauseBeforeMs: number }
export interface Chunk { sentences: Sentence[]; endOfBook: boolean }
export interface SpokenBook {
  /** From [cfi], or from the top of the page. */
  start(cfi: string | null): Promise<Chunk>
  /** The next chapter, or the next page of a PDF. */
  next(): Promise<Chunk>
  mark(id: string, start: number, end: number): void
  stop(): void
}

export type AloudState = 'off' | 'playing' | 'paused'
export type AloudProblem = 'nothing' | 'failed'
export const Rates = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2]
export const Pitches = [0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 2]
/** After how many minutes it stops by itself. */
export const SleepSteps = [0, 15, 30, 60]

/** Pictures and empty pages are passed over, but not a whole book of them. */
const MaxEmpty = 10

const primary = (language: string) => language.toLowerCase().split(/[-_]/)[0]!

/** The voices for a language, first those that work on this device. Others send the text of the book to their maker. */
export const voicesFor = <V extends Pick<SpeechSynthesisVoice, 'lang' | 'localService'>>(voices: readonly V[], language: string): V[] =>
  voices.filter(({ lang }) => primary(lang) === primary(language)).sort((a, b) => Number(b.localService) - Number(a.localService))

/** The voice the user chose, else one of this device. Never one that needs the internet without having been chosen. */
export const pickVoice = <V extends Pick<SpeechSynthesisVoice, 'lang' | 'localService' | 'voiceURI'>>(voices: readonly V[], language: string, chosen: unknown): V | null => {
  const own = voicesFor(voices, language)
  return own.find(({ voiceURI }) => voiceURI === chosen) ?? own.find(({ localService }) => localService) ?? null
}

export class ReadAloud {
  state: AloudState = 'off'
  private voice: SpeechSynthesisVoice | null = null
  private rate = 1
  private pitch = 1
  /** What is said for a sentence. Counts from the next one. */
  pronounce: (text: string) => Spoken = text => ({ text, source: (start, end) => [start, end] })
  /** Another number means that an earlier reading is over. */
  private turn = 0
  private cut: (() => void) | null = null
  private goOn: (() => void) | null = null
  private readonly book: SpokenBook
  private readonly onState: (state: AloudState, problem: AloudProblem | null) => void
  private readonly onSentence: () => void

  constructor(book: SpokenBook, onState: ReadAloud['onState'], onSentence: () => void) {
    this.book = book
    this.onState = onState
    this.onSentence = onSentence
  }

  /** Counts from now on: the sentence that is being said begins again. */
  use(voice: SpeechSynthesisVoice, rate: number, pitch = 1): void {
    if (voice === this.voice && rate === this.rate && pitch === this.pitch) return
    this.voice = voice
    this.rate = rate
    this.pitch = pitch
    this.cut?.()
  }

  async start(cfi: string | null): Promise<void> {
    this.end()
    const turn = ++this.turn
    this.set('playing')
    try {
      let empty = 0
      for (let chunk = await this.book.start(cfi); turn === this.turn; chunk = await this.book.next()) {
        empty = chunk.sentences.length ? 0 : empty + 1
        if (chunk.endOfBook || empty > MaxEmpty) return this.stop(empty > MaxEmpty ? 'nothing' : null)
        for (let at = 0; at < chunk.sentences.length;) {
          const said = await this.say(chunk.sentences[at]!)
          if (turn !== this.turn) return
          if (said) at++
          if (this.state === 'paused') await new Promise<void>(resolve => { this.goOn = resolve })
          if (turn !== this.turn) return
        }
      }
    } catch {
      if (turn === this.turn) this.stop('failed')
    }
  }

  /** Not with the browser's own pause, which some phones do not have. The sentence begins again afterwards. */
  pause(): void {
    if (this.state !== 'playing') return
    this.set('paused')
    this.cut?.()
  }

  resume(): void {
    if (this.state !== 'paused') return
    this.set('playing')
    this.goOn?.()
    this.goOn = null
  }

  stop(problem: AloudProblem | null = null): void {
    if (this.state === 'off') return
    this.end()
    this.book.stop()
    this.set('off', problem)
  }

  private end(): void {
    this.turn++
    this.cut?.()
    this.goOn?.()
    this.goOn = null
  }

  private set(state: AloudState, problem: AloudProblem | null = null): void {
    this.state = state
    this.onState(state, problem)
  }

  /** Whether the sentence was said to its end. */
  private say({ id, text, pauseBeforeMs }: Sentence): Promise<boolean> {
    if (this.state !== 'playing') return Promise.resolve(false)
    return new Promise((resolve, reject) => {
      const spoken = this.pronounce(text)
      const speech = new SpeechSynthesisUtterance(spoken.text)
      if (this.voice) {
        speech.voice = this.voice
        speech.lang = this.voice.lang
      }
      speech.rate = this.rate
      speech.pitch = this.pitch
      const done = (said: boolean) => {
        clearTimeout(timer)
        this.cut = null
        resolve(said)
      }
      let over = false
      this.cut = () => {
        over = true
        done(false)
        speechSynthesis.cancel()
      }
      speech.onstart = () => {
        if (over) return
        this.onSentence()
        this.book.mark(id, 0, text.length)
      }
      speech.onboundary = ({ name, charIndex, charLength }) => {
        if (!over && name === 'word' && charLength) this.book.mark(id, ...spoken.source(charIndex, charIndex + charLength))
      }
      speech.onend = () => { if (!over) done(true) }
      speech.onerror = ({ error }) => {
        if (over) return
        reject(new Error(error)) // first: whichever comes first counts
        done(false)
      }
      const timer = setTimeout(() => speechSynthesis.speak(speech), pauseBeforeMs)
    })
  }
}
