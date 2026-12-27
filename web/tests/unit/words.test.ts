import assert from 'node:assert/strict'
import test from 'node:test'
import { cardFor, deleteCard, dueCards, markKnown, newCard, review, schedule, toCards, toCsv, wordsMarkdown, type Card } from '../../src/library/words.ts'
import { applyChanges, Draft, type Change } from '../../src/sync/draft.ts'
import type { JsonRecord, Manifest } from '../../src/sync/snapshot.ts'

const Now = 1_000_000_000
const Day = 24 * 60 * 60_000
const near = (actual: number, expected: number) => assert.ok(Math.abs(actual - expected) < 0.001, `${actual} is not ${expected}`)

// The cases of VocabularyScheduleTest.kt.

test('good answers wait longer each time', () => {
  let card = { repetitions: 0, intervalDays: 0, ease: 2.5 }
  for (const days of [1, 3, 8]) {
    const next = schedule(card, 'good', Now)
    assert.deepEqual([next.intervalDays, next.dueAt, next.known], [days, Now + days * Day, false])
    card = next
  }
})

test('a missed word starts again in ten minutes', () => {
  const next = schedule({ repetitions: 4, intervalDays: 20, ease: 2.5 }, 'again', Now)
  assert.deepEqual([next.repetitions, next.intervalDays, next.dueAt, next.known], [0, 0, Now + 10 * 60_000, false])
  near(next.ease, 2.3)
})

test('an easy word goes further, a long wait makes it known, and a damaged ease is mended', () => {
  const easy = schedule({ repetitions: 0, intervalDays: 0, ease: 2.5 }, 'easy', Now)
  assert.equal(easy.intervalDays, 4)
  near(easy.ease, 2.65)
  const known = schedule({ repetitions: 5, intervalDays: 10, ease: 2.5 }, 'good', Now)
  assert.deepEqual([known.intervalDays, known.known], [25, true])
  assert.equal(schedule({ repetitions: 2, intervalDays: 3, ease: NaN }, 'good', Now).ease, 2.5)
  assert.equal(schedule({ repetitions: 9, intervalDays: 3000, ease: 5 }, 'easy', Now).intervalDays, 3650)
})

const record = (changes: object = {}): JsonRecord => ({ syncId: 'w', word: 'quiet', definition: 'Silent.', createdAt: 1000, known: false, ...changes })
const card = (changes: object = {}): Card => toCards([record(changes)])[0]!

test('new words come first, then the longest overdue; known and later ones do not', () => {
  const cards = toCards([
    record({ syncId: 'late', dueAt: 50 }), record({ syncId: 'later', dueAt: 90 }), record({ syncId: 'new' }), record({ syncId: 'older', createdAt: 10 }),
    record({ syncId: 'known', known: true }), record({ syncId: 'tomorrow', dueAt: 200 }), record({ syncId: 'empty', definition: ' ' }), record({ syncId: 'undated', createdAt: 0 }),
  ])
  assert.deepEqual(dueCards(cards, 100).map(({ id }) => id), ['older', 'new', 'late', 'later'])
  assert.equal(cardFor(cards, 'QUIET')?.id, 'late')
  assert.equal(cardFor(cards, 'quite'), undefined)
})

function apply(cards: JsonRecord[], changes: Change[], tombstones: JsonRecord[] = []): readonly JsonRecord[] {
  const draft = new Draft({ document: {}, paths: new Map() } as unknown as Manifest, new Map<string, JsonRecord>([
    ['vocabularyCards', { vocabularyCards: cards }], ['tombstones', { tombstones }],
  ]), Now + Day)
  applyChanges(draft, changes)
  return draft.list('vocabularyCards')
}
const content = { word: 'susurrus', definition: 'A whisper.', sentence: 'The susurrus of leaves.', bookId: 'b', bookTitle: 'Book' }

test('a review is the later one of two, and keeps what a later version of Android added', () => {
  const answer = review(card({ futureField: 1 }), 'good', Now)
  const [reviewed] = apply([record({ futureField: 1 })], [answer])
  assert.deepEqual([reviewed!.futureField, reviewed!.lastReviewedAt, reviewed!.dueAt, reviewed!.repetitions], [1, Now, Now + Day, 1])
  assert.equal(apply([record({ lastReviewedAt: Now + 1, repetitions: 7 })], [answer])[0]!.repetitions, 7)
  // Never before the last one, even if this clock is slow.
  assert.equal(review(card({ lastReviewedAt: Now + 5 }), 'good', Now).at, Now + 6)
})

test('a new word is added once, and stays deleted', () => {
  const added = newCard(content, Now)
  assert.deepEqual(apply([], [added]).map(({ word, sentence, bookTitle }) => [word, sentence, bookTitle]), [['susurrus', 'The susurrus of leaves.', 'Book']])
  assert.equal(apply([record({ word: 'Susurrus' })], [added]).length, 1)
  assert.equal(apply([], [added], [{ syncId: added.record.syncId!, entityType: 'vocabulary_card', deletedAt: Now + 1 }]).length, 0)
  assert.equal(newCard({ ...content, sentence: 'Susurrus' }, Now).record.sentence, undefined)
})

test('a word that is reviewed before it was sent is sent with its review', () => {
  const added = newCard(content, Now)
  const answer = review(toCards([added.record])[0]!, 'easy', Now + 1000)
  const cards = apply([], [answer])
  assert.deepEqual([cards.length, cards[0]!.word, cards[0]!.intervalDays, cards[0]!.createdAt], [1, 'susurrus', 4, Now])
})

test('a known word does not come back, and its schedule stays', () => {
  const known = apply([record({ intervalDays: 3, dueAt: 5 })], [markKnown(card({ intervalDays: 3, dueAt: 5 }), Now)])[0]!
  assert.deepEqual([known.known, known.lastReviewedAt, known.intervalDays, known.dueAt], [true, Now, 3, 5])
})

test('a deleted word is gone for good, unless it was reviewed later elsewhere', () => {
  const draft = new Draft({ document: {}, paths: new Map() } as unknown as Manifest, new Map<string, JsonRecord>([['vocabularyCards', { vocabularyCards: [record()] }], ['tombstones', { tombstones: [] }]]), Now)
  applyChanges(draft, [deleteCard(card(), Now), review(card(), 'good', Now - 5)])
  assert.deepEqual(draft.list('vocabularyCards'), [])
  assert.deepEqual(draft.list('tombstones'), [{ syncId: 'w', entityType: 'vocabulary_card', deletedAt: Now }])
  assert.equal(apply([record({ lastReviewedAt: Now + 1 })], [deleteCard(card(), Now)]).length, 1)
})

// The cases of VocabularyExportTest.kt.
const saved = (word: string, definition: string, sentence = '', bookTitle = '') => card({ word, definition, sentence, bookTitle })

test('Anki gets its settings and every field in quotes', () => {
  const csv = toCsv([saved('zealous', 'full of "zeal"', 'A zealous\nfan', 'Stories')])
  assert.equal(csv, '#separator:Comma\n#html:false\n#columns:Word,Definition,Sentence,Book\n"zealous","full of ""zeal""","A zealous fan","Stories"\n')
})

test('Markdown has the words by book, those without one last', () => {
  assert.equal(wordsMarkdown([saved('wistful', 'sadly longing'), saved('austere', 'severe', 'An austere room.', 'Bleak House'), saved('ardent', 'passionate', '', 'Anna Karenina')], 'Vocabulary', 'Other words'), [
    '# Vocabulary', '', '## Anna Karenina', '', '- **ardent** — passionate', '', '## Bleak House', '', '- **austere** — severe', '  > An austere room.',
    '', '## Other words', '', '- **wistful** — sadly longing', '',
  ].join('\n'))
})
