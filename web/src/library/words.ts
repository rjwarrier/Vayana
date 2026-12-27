/** Saved words and when they come back, with the rules of VocabularySchedule.kt and VocabularyCardDao.kt. */
import type { Change } from '../sync/draft.ts'
import { isRecord, type JsonRecord } from '../sync/snapshot.ts'

export interface Card {
  id: string
  word: string
  definition: string
  sentence: string
  bookTitle: string
  createdAt: number
  reviewedAt: number
  known: boolean
  /** 0 for a new word. */
  dueAt: number
  intervalDays: number
  ease: number
  repetitions: number
  /** As it was read, to be sent back whole. */
  record: JsonRecord
}
export type Grade = 'again' | 'good' | 'easy'
/** Android shows as many words at a time. */
export const Batch = 5

const DefaultEase = 2.5
const Day = 24 * 60 * 60_000
/** Android keeps the ease as a 32-bit number, and rounds up what it is multiplied with. */
const MinEase = Math.fround(1.3)
const MaxDays = 3650
const MasteredDays = 21

type Schedule = Pick<Card, 'repetitions' | 'intervalDays' | 'ease' | 'dueAt' | 'known'>

export function schedule(card: Pick<Card, 'repetitions' | 'intervalDays' | 'ease'>, grade: Grade, now: number): Schedule {
  const ease = Number.isFinite(card.ease) ? Math.max(Math.fround(card.ease), MinEase) : DefaultEase
  if (grade === 'again') {
    const lower = Math.max(MinEase, Math.fround(ease - Math.fround(0.2)))
    return { repetitions: 0, intervalDays: 0, ease: lower, dueAt: now + 10 * 60_000, known: false }
  }
  const repetitions = Math.max(card.repetitions, 0) + 1
  const last = Math.max(card.intervalDays, 0)
  const wanted = grade === 'good'
    ? [1, 3][repetitions - 1] ?? Math.max(last + 1, Math.ceil(last * ease))
    : repetitions === 1 ? 4 : Math.max(last + 1, Math.ceil(Math.max(last, 1) * ease * 1.3))
  const intervalDays = Math.min(wanted, MaxDays)
  return {
    repetitions, intervalDays, ease: grade === 'good' ? ease : Math.fround(ease + Math.fround(0.15)),
    dueAt: now + intervalDays * Day, known: intervalDays >= MasteredDays,
  }
}

const words = (value: unknown) => typeof value === 'string' ? value.trim() : ''
const count = (value: unknown) => typeof value === 'number' && value > 0 ? value : 0

/** The cards Android would take, with its limits for damaged numbers (parsePortableVocabularyCards). */
export const toCards = (records: readonly JsonRecord[]): Card[] => records.filter(isRecord).map(record => ({
  id: words(record.syncId), word: words(record.word), definition: words(record.definition), sentence: words(record.sentence),
  bookTitle: words(record.bookTitle), createdAt: count(record.createdAt), reviewedAt: count(record.lastReviewedAt),
  known: record.known === true, dueAt: count(record.dueAt), intervalDays: Math.min(Math.trunc(count(record.intervalDays)), 36_500),
  ease: typeof record.easeFactor === 'number' ? Math.min(Math.max(record.easeFactor, MinEase), 5) : DefaultEase,
  repetitions: Math.trunc(count(record.repetitions)), record,
})).filter(card => card.id && card.word && card.definition && card.createdAt)

/** What is due: new words first, then the longest overdue. */
export const dueCards = (cards: readonly Card[], now: number) => cards.filter(card => !card.known && card.dueAt <= now)
  .sort((a, b) => a.dueAt - b.dueAt || a.createdAt - b.createdAt)

export const cardFor = (cards: readonly Card[], word: string) => cards.find(card => card.word.toLowerCase() === word.toLowerCase())

type WordChange = Extract<Change, { kind: 'word' }>

export function review(card: Card, grade: Grade, now = Date.now()): WordChange {
  const at = Math.max(now, (card.reviewedAt || card.createdAt) + 1)
  const { ease, ...next } = schedule(card, grade, at)
  return { kind: 'word', at, record: { ...card.record, ...next, easeFactor: ease, lastReviewedAt: at } }
}

/** With the lengths Android takes: it would drop a longer word or definition, and the card with it. */
export function newCard(content: { word: string; definition: string; sentence: string; bookId: string; bookTitle: string }, now = Date.now()): WordChange {
  const record: JsonRecord = {
    syncId: `vocabulary-${crypto.randomUUID()}`, word: content.word.slice(0, 120), definition: content.definition.slice(0, 16_384),
    bookSyncId: content.bookId, createdAt: now, known: false, intervalDays: 0, easeFactor: DefaultEase, repetitions: 0,
  }
  if (content.sentence && content.sentence.toLowerCase() !== content.word.toLowerCase()) record.sentence = content.sentence.slice(0, 16_384)
  if (content.bookTitle) record.bookTitle = content.bookTitle.slice(0, 512)
  return { kind: 'word', at: now, record }
}
