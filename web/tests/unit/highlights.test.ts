import assert from 'node:assert/strict'
import test from 'node:test'
import type { Note } from '../../src/library/books.ts'
import { dailyHighlights, dueHighlights, type Reviews } from '../../src/library/highlights.ts'

// The cases of HighlightReviewTest.kt.
const highlight = (id: number, changes: Partial<Note> = {}) => ({ id: `sync-${id}`, text: `text ${id}`, locator: `epubcfi(/6/${id})`, createdAt: id, ...changes }) as Note
const ids = (notes: Note[]) => notes.map(({ createdAt }) => createdAt)
const review = (dueAt: number) => ({ dueAt, intervalDays: 1, ease: 2.5, repetitions: 1, known: false })
const numbered = (count: number) => Array.from({ length: count }, (_, index) => highlight(index + 1))

test('skips what has no text and popular quotes', () => {
  assert.deepEqual(ids(dailyHighlights([highlight(1), highlight(2, { text: '' }), highlight(3, { locator: 'quote:0:x' }), highlight(4, { locator: 'goodreads-quote:0:x' })], new Date(2026, 0, 1))), [1])
})

test('each highlight comes round, and the same ones show all day', () => {
  const all = numbered(12)
  const seen = new Set(Array.from({ length: 12 }, (_, day) => ids(dailyHighlights(all, new Date(2026, 0, 1 + day)))).flat())
  assert.equal(seen.size, 12)
  const morning = ids(dailyHighlights(all, new Date(2026, 0, 1, 1)))
  assert.deepEqual(ids(dailyHighlights([...all].reverse(), new Date(2026, 0, 1, 23))), morning)
  assert.equal(new Set(morning).size, 5)
})

test('the longest overdue first, then those never reviewed, ten at most', () => {
  const reviews: Reviews = { 'sync-2': review(900), 'sync-3': review(500), 'sync-4': review(2000) }
  assert.deepEqual(ids(dueHighlights(numbered(4), reviews, 1000)), [3, 2, 1])
  assert.deepEqual(ids(dueHighlights([...numbered(30), highlight(99, { locator: 'goodreads-quote:0:x' })], {}, 0)), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
  assert.deepEqual(dueHighlights(numbered(2), { 'sync-1': review(5000), 'sync-2': review(6000) }, 1000), [])
})
