import assert from 'node:assert/strict'
import test from 'node:test'
import { mosaicRows, sampleEvenly, wallGrid } from '../../src/library/year-card.ts'

// The cases of the Kotlin tests of LibraryStatsShareModel.kt.
const numbers = (count: number) => Array.from({ length: count }, (_, index) => index + 1)

test('covers of a long year are taken evenly', () => {
  assert.deepEqual(sampleEvenly(numbers(5), 10), numbers(5))
  assert.deepEqual(sampleEvenly(numbers(100), 10), [1, 11, 21, 31, 41, 51, 61, 71, 81, 91])
})

test('a wall fits its place, without an empty row', () => {
  for (const count of numbers(20)) {
    const { columns, width, height } = wallGrid(count, 920, 1362, 20)
    const rows = Math.ceil(count / columns)
    assert.ok(columns * width + (columns - 1) * 20 <= 920.5 && rows * height + (rows - 1) * 20 <= 1362.5 && width > 0, String(count))
  }
})

test('a square has a cover everywhere', () => {
  for (const count of numbers(20)) {
    const rows = mosaicRows(count)
    assert.equal(rows.reduce((all, row) => all + row, 0), count)
    assert.ok(Math.min(...rows) >= 1 && Math.max(...rows) - Math.min(...rows) <= 1)
  }
  assert.deepEqual(mosaicRows(20), [5, 5, 5, 5])
  assert.deepEqual(mosaicRows(0), [])
})
